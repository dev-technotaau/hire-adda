import { Prisma, type CommunityPost } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { isUniqueViolation } from '../utils/prisma-errors';
import { assertMay, assertMayEdit, assertMaySee, assertMayUpdate } from './access';
import { communityAudit, postLabel, type Actor } from './audit';
import { contactsToOffer, type OfferedContact } from './blocked';
import { checkPost, type CheckResult, type Issue } from './check';
import { maskText } from './contact-text';
import { readContent, type CommunityContent } from './content';
import { derive } from './derive';
import { afterVisibleChange, listedBySearch, type VisibleChange } from './fresh';
import { claimMedia, copyMedia, withMedia, withOwnMedia } from './media';
import { assertMove } from './moves';
import { queueShareImages } from './queue';
import { notePublisherUse } from './publishers';
import { getSettings, type CommunitySettings } from './settings';
import {
  assertVersion,
  checksFailed,
  endsAtFor,
  newSlug,
  NO_OVERRIDE,
  NO_PENDING,
  NO_SCHEDULE,
  NOT_CLOSED,
  notFound,
  ownLastDay,
  pendingOf,
  pinIfRoom,
  stale,
  wasLive,
  withPost,
  writeContent,
  type Override,
  type Tx,
} from './store';
import { addVersion, changedParts, visiblyChanged } from './versions';

/**
 * Writing, publishing and scheduling posts (PLAN.md 6.2, 6.6, 7.3).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * There is one way to publish, `publishPost()`: the Post button, Drafts,
 * Scheduled, Bulk Post and the schedule itself all use it, with the same
 * checks. It locks the post, so a double click, a restart or two servers at
 * once publish it once.
 *
 * A live or scheduled post's edits are kept apart (`pending`) until "Update
 * post": visitors never see them half done, and the schedule never sends
 * them out.
 */

/** A post can be scheduled from this soon to a year ahead */
export const MIN_LEAD_MS = 5 * 60_000;
const MAX_LEAD_MS = 366 * 24 * 60 * 60_000;

const asJson = (content: CommunityContent) => content as unknown as Prisma.InputJsonValue;

/**
 * How a change looks from outside, for the pages and search engines. When
 * the post has a new address, its old page changes too.
 */
export function visibleChanges(
  before: CommunityPost,
  after: CommunityPost,
  settings: CommunitySettings
): VisibleChange[] {
  const change = {
    slug: after.slug,
    listedBefore: listedBySearch(before, settings),
    listedAfter: listedBySearch(after, settings),
  };
  return before.slug && before.slug !== after.slug
    ? [change, { slug: before.slug, listedBefore: true }]
    : [change];
}

// ── Writing ───────────────────────────────────────────────────────────

/**
 * Start a draft. Its id comes from the editor, so a repeated request (a
 * double click, a retry) returns the same draft instead of a second one.
 */
export async function createPost(
  input: { id: string; content: CommunityContent; importId?: string | null },
  actor: Actor
): Promise<CommunityPost> {
  const now = new Date();
  const content = await withOwnMedia(input.content, input.id, actor.id);
  try {
    const post = await prisma.$transaction(async (tx) => {
      const { columns } = derive(content);
      const created = await tx.communityPost.create({
        data: {
          ...columns,
          id: input.id,
          type: content.type,
          content: asJson(content),
          importId: input.importId ?? null,
          createdById: actor.id,
          updatedById: actor.id,
          ...(content.contactConsent
            ? { contactConsentAt: now, contactConsentById: actor.id }
            : {}),
        },
      });
      await claimMedia(tx, created.id, [content], now);
      await addVersion(tx, {
        postId: created.id,
        content,
        action: 'CREATED',
        actorId: actor.id,
        now,
      });
      return created;
    });
    await communityAudit('COMMUNITY_POST_CREATED', {
      actor,
      entityId: post.id,
      details: {
        ...postLabel(post),
        ...(post.importId ? { batch: post.importId } : {}),
      },
    });
    return post;
  } catch (err) {
    if (!isUniqueViolation(err, 'id')) throw err;
    const post = await prisma.communityPost.findUnique({ where: { id: input.id } });
    if (post && post.createdById === actor.id) return post;
    throw new AppError(
      'This draft couldn’t be started. Open Create Post again.',
      409,
      'COMMUNITY_POST_ID_TAKEN'
    );
  }
}

export interface SaveInput {
  content: CommunityContent;
  /** The version the editor started from */
  version: number;
  /** When the unsaved edits it started from were saved (null: there were none) */
  pendingAt?: string | null;
}

/**
 * What the editor saves while someone types. A draft is saved as it is;
 * anything else keeps the edits apart until "Update post". Neither adds to
 * the history, nor changes what visitors see.
 */
export async function autosavePost(
  id: string,
  input: SaveInput,
  actor: Actor
): Promise<CommunityPost> {
  return withPost(id, 'edit', async (tx, post) => {
    assertMayEdit(actor, post);
    assertVersion(post, input.version);
    const now = new Date();
    if (post.status === 'DRAFT') {
      return writeContent(tx, post, input.content, { live: false, actorId: actor.id, now });
    }
    assertSameType(post, input.content);
    const seen = input.pendingAt ?? null;
    if ((post.pendingAt?.toISOString() ?? null) !== seen) throw stale(post);
    await claimMedia(tx, post.id, [readContent(post.content), input.content], now);
    return tx.communityPost.update({
      where: { id },
      data: { pending: asJson(input.content), pendingAt: now, pendingById: actor.id },
    });
  });
}

/** Save a draft by hand (Save draft): saved, and added to its history. */
export async function saveDraft(
  id: string,
  input: SaveInput,
  actor: Actor
): Promise<CommunityPost> {
  const saved = await withPost(id, 'edit', async (tx, post) => {
    assertMayEdit(actor, post);
    if (post.status !== 'DRAFT') {
      throw new AppError(
        'This post isn’t a draft any more. Use Update post to save your changes.',
        409,
        'COMMUNITY_MOVE_REFUSED'
      );
    }
    assertVersion(post, input.version);
    const now = new Date();
    const next = await writeContent(tx, post, input.content, {
      live: false,
      actorId: actor.id,
      now,
    });
    await addVersion(tx, {
      postId: id,
      content: input.content,
      action: 'SAVED',
      actorId: actor.id,
      now,
    });
    return next;
  });
  await communityAudit('COMMUNITY_POST_SAVED', {
    actor,
    entityId: id,
    details: postLabel(saved),
  });
  return saved;
}

/**
 * "Update post": make a live, scheduled or archived post's edits its own.
 * They're checked first, as publishing is. That includes an archived post
 * that was live, which Unarchive would put straight back in the feed.
 */
export async function updatePost(
  id: string,
  input: SaveInput & { overrideReason?: string },
  actor: Actor
): Promise<CommunityPost> {
  const settings = await getSettings();
  const start = await prisma.communityPost.findUnique({ where: { id } });
  if (!start) throw notFound();
  assertMove('edit', start.status);
  assertMayUpdate(actor, start);
  assertVersion(start, input.version);
  assertSameType(start, input.content);

  const now = new Date();
  const onceLive = wasLive(start);
  const checked = onceLive || start.status === 'SCHEDULED';
  const override = checked
    ? await assertReady(input.content, {
        settings,
        postId: id,
        now: checkedAt(start, now),
        saved: onceLive ? readContent(start.content) : null,
        actor,
        reason: input.overrideReason,
        kept: start,
      })
    : NO_OVERRIDE;

  const { before, after, parts } = await withPost(id, 'edit', async (tx, post) => {
    if (post.version !== start.version || post.status !== start.status) throw stale(post);
    const previous = readContent(post.content);
    const changed = changedParts(previous, input.content);
    const saved = await writeContent(tx, post, input.content, {
      live: onceLive,
      actorId: actor.id,
      now,
      data: {
        ...NO_PENDING,
        ...override,
        ...(onceLive && visiblyChanged(changed) ? { editedAt: now } : {}),
        ...(onceLive ? newEnd(post, previous, input.content, settings, now) : {}),
      },
    });
    await addVersion(tx, {
      postId: id,
      content: input.content,
      action: 'UPDATED',
      actorId: actor.id,
      now,
    });
    return { before: post, after: saved, parts: changed };
  });

  await communityAudit('COMMUNITY_POST_UPDATED', {
    actor,
    entityId: id,
    details: {
      ...postLabel(after),
      status: after.status,
      changed: parts,
      ...(before.slug && before.slug !== after.slug ? { newAddress: true } : {}),
    },
  });
  await noteOverride(after, override, actor, start);
  if (after.status === 'PUBLISHED') {
    await afterVisibleChange(visibleChanges(before, after, settings));
    if (visiblyChanged(parts)) queueShareImages(id);
  }
  return after;
}

/**
 * A live post's new end date, when its last day or last date to apply
 * changed (`ownLastDay()`). Taking them off goes back to the usual time open,
 * counted from today if that has already passed. A date still to come
 * reopens a post its old one closed.
 */
function newEnd(
  post: CommunityPost,
  before: CommunityContent,
  after: CommunityContent,
  settings: CommunitySettings,
  now: Date
): Prisma.CommunityPostUncheckedUpdateInput {
  if (ownLastDay(before) === ownLastDay(after)) return {};
  const usual = endsAtFor(after, settings, post.publishedAt ?? now);
  const passed = ownLastDay(after) === null && usual !== null && usual <= now;
  const endsAt = passed ? endsAtFor(after, settings, now) : usual;
  const open = endsAt === null || endsAt > now;
  return {
    endsAt,
    ...(open && post.closedReason === 'ENDED' ? NOT_CLOSED : {}),
  };
}

/** Drop a post's unsaved edits. */
export async function discardPending(id: string, actor: Actor): Promise<CommunityPost> {
  const { post, discarded } = await withPost(id, 'edit', async (tx, current) => {
    assertMayEdit(actor, current);
    if (!current.pending) return { post: current, discarded: false };
    await claimMedia(tx, id, [readContent(current.content)], new Date());
    const saved = await tx.communityPost.update({ where: { id }, data: NO_PENDING });
    return { post: saved, discarded: true };
  });
  if (discarded) {
    await communityAudit('COMMUNITY_POST_EDITS_DISCARDED', {
      actor,
      entityId: id,
      details: postLabel(post),
    });
  }
  return post;
}

/** A post that has been live, or is scheduled, keeps its type: its page and filters rely on it. */
function assertSameType(post: CommunityPost, content: CommunityContent): void {
  if (post.status === 'DRAFT' || post.type === content.type) return;
  throw new AppError(
    'Only a draft can change between a social post and a requirement. Copy this post as a new draft instead.',
    409,
    'COMMUNITY_TYPE_FIXED'
  );
}

// ── Checks ────────────────────────────────────────────────────────────

/**
 * The checks on dates, which can be right when a post goes out and have
 * passed since, and the field each is about
 */
const DATED_VALUE: Record<string, (c: CommunityContent) => unknown> = {
  ENDED: (c) => c.endsOn,
  POLL_ENDED: (c) => c.poll?.closesAt,
  WALKIN_PAST: (c) => [c.requirement?.walkIn.from, c.requirement?.walkIn.to],
  APPLY_BY: (c) => c.requirement?.applyBy,
};

/**
 * A post that has been live is judged as it stands: a date that has only
 * passed since then doesn't stop a fix to something else.
 */
function withoutPassedDates(
  errors: Issue[],
  content: CommunityContent,
  saved: CommunityContent | null
): Issue[] {
  if (!saved) return errors;
  return errors.filter(({ code }) => {
    const value = DATED_VALUE[code];
    return (
      !value || JSON.stringify(value(saved) ?? null) !== JSON.stringify(value(content) ?? null)
    );
  });
}

/** What a problem is about. One that can be published past is about each sentence it's in. */
const partsOf = (issue: Issue): string[] =>
  (issue.about ?? [issue.message]).map((about) => `${issue.code}|${about}`);

/** When a post must pass its checks: the day it goes out, if it's scheduled. */
const checkedAt = (post: Pick<CommunityPost, 'status' | 'scheduledAt'> | null, now: Date): Date =>
  post?.status === 'SCHEDULED' && post.scheduledAt && post.scheduledAt > now
    ? post.scheduledAt
    : now;

/**
 * Stop unless the post passes its checks. The money and ID checks can be
 * passed by a super admin with a reason, or with the reason one already gave
 * for this same post: a scheduled post goes out with it, and a fix to a live
 * one doesn't need it again.
 */
async function assertReady(
  content: CommunityContent,
  opts: {
    settings: CommunitySettings;
    postId: string;
    now: Date;
    /**
     * For a post that has been live, what's saved. Its passed dates are only
     * refused when they're changed, and it keeps what Settings no longer allows.
     */
    saved?: CommunityContent | null;
    actor: Actor | null;
    reason?: string;
    kept: Pick<CommunityPost, 'content'> & Override;
  }
): Promise<Override> {
  const { errors } = await checkPost(content, {
    settings: opts.settings,
    postId: opts.postId,
    now: opts.now,
    duplicates: false,
    had: opts.saved,
  });
  const real = withoutPassedDates(errors, content, opts.saved ?? null);

  const overridable = real.filter((e) => e.overridable);
  const rest = real.filter((e) => !e.overridable);
  if (rest.length > 0) throw checksFailed([...rest, ...overridable]);
  if (overridable.length === 0) return NO_OVERRIDE;

  const reason = opts.reason?.trim() ?? '';
  if (reason) {
    if (opts.actor?.role !== 'SUPER_ADMIN') throw checksFailed(overridable);
    if (reason.length < 10) {
      throw new AppError(
        'Say why this post can be published anyway (at least 10 characters).',
        400,
        'COMMUNITY_OVERRIDE_REASON'
      );
    }
    return {
      overrideReason: maskText(reason).slice(0, 500),
      overriddenById: opts.actor.id,
      overriddenAt: new Date(),
    };
  }
  // A reason already given covers what's saved (any other save takes it
  // off, store.ts), so it covers the same problems here and no new ones
  const { overrideReason, overriddenById, overriddenAt } = opts.kept;
  if (overrideReason) {
    const before = await checkPost(readContent(opts.kept.content), {
      settings: opts.settings,
      postId: opts.postId,
      now: opts.now,
      duplicates: false,
    });
    const covered = new Set(before.errors.filter((e) => e.overridable).flatMap(partsOf));
    if (overridable.flatMap(partsOf).every((part) => covered.has(part))) {
      return { overrideReason, overriddenById, overriddenAt };
    }
  }
  throw checksFailed(overridable);
}

/** Never put back in front of visitors, whatever else has changed since it was live */
const UNSAFE = new Set(['ASKS_FOR_MONEY', 'ASKS_FOR_ID', 'BLOCKED_CONTACT']);

/**
 * Stop a post that was live from going back (Unarchive, Restore, Reopen)
 * with something it couldn't be published with now: details someone has
 * since asked us not to post again, say. Only the checks that protect
 * people count here, so Undo isn't refused over a setting changed since.
 */
export async function assertSafe(post: CommunityPost, settings: CommunitySettings): Promise<void> {
  const { errors } = await checkPost(readContent(post.content), {
    settings,
    postId: post.id,
    duplicates: false,
  });
  const unsafe = errors.filter(
    (e) => UNSAFE.has(e.code) && !(e.overridable && post.overrideReason)
  );
  if (unsafe.length > 0) throw checksFailed(unsafe);
}

/**
 * Stop a quick change (its labels or publisher) from adding something
 * unsafe, or contact details nobody has confirmed, to a post that's live or
 * on its way there. What the post already had is left as it is. A draft is
 * checked when it's published, unless a super admin's reason would cover it.
 */
export async function assertNothingUnsafeAdded(
  post: CommunityPost,
  next: CommunityContent,
  settings: CommunitySettings
): Promise<void> {
  if (!wasLive(post) && post.status !== 'SCHEDULED' && !post.overrideReason) return;
  const opts = { settings, postId: post.id, duplicates: false };
  const before = await checkPost(readContent(post.content), opts);
  const after = await checkPost(next, opts);
  const known = new Set(before.errors.flatMap(partsOf));
  const added = after.errors.filter(
    (e) =>
      (UNSAFE.has(e.code) || e.code === 'CONSENT') && !partsOf(e).every((part) => known.has(part))
  );
  if (added.length > 0) throw checksFailed(added);
}

/** A super admin published past a check just now: its own entry in the audit log. */
async function noteOverride(
  post: CommunityPost,
  override: Override,
  actor: Actor | null,
  kept: Override
): Promise<void> {
  if (!actor || !override.overrideReason) return;
  if (override.overriddenAt?.getTime() === kept.overriddenAt?.getTime()) return;
  await communityAudit('COMMUNITY_POST_CHECK_OVERRIDDEN', {
    actor,
    entityId: post.id,
    details: postLabel(post),
    reason: override.overrideReason,
  });
}

// ── Publishing ────────────────────────────────────────────────────────

export interface PublishInput {
  /** What's in the editor; left out, the post goes out as it's saved */
  content?: CommunityContent;
  /** The version the editor started from */
  version?: number;
  /** A super admin's reason for publishing past the money or ID check */
  overrideReason?: string;
}

export interface Published {
  post: CommunityPost;
  /** It was to be pinned, but three posts already are */
  pinFull: boolean;
}

/**
 * Put a post in the feed. `actor` is null when the schedule does it; then
 * the post must still be due, so a change of time made meanwhile wins.
 */
export async function publishPost(
  id: string,
  actor: Actor | null,
  input: PublishInput = {},
  opts: { now?: Date; dueBy?: Date } = {}
): Promise<Published> {
  const settings = await getSettings();
  const now = opts.now ?? new Date();
  const start = await prisma.communityPost.findUnique({ where: { id } });
  if (!start) throw notFound();
  if (actor) {
    assertMay(actor, 'community.posts.publish');
    if (input.content) assertMayEdit(actor, start);
  }
  assertMove('publish', start.status);
  assertVersion(start, input.version);
  if (input.content) assertSameType(start, input.content);
  const content = input.content ?? readContent(start.content);
  const override = await assertReady(content, {
    settings,
    postId: id,
    now,
    actor,
    reason: input.overrideReason,
    kept: start,
  });

  const result = await withPost(id, 'publish', async (tx, post) => {
    if (post.version !== start.version || post.status !== start.status) throw stale(post);
    if (opts.dueBy && (!post.scheduledAt || post.scheduledAt > opts.dueBy)) throw stale(post);
    return goLive(tx, post, content, {
      settings,
      actorId: actor?.id ?? null,
      now,
      override,
      // Published from a list or by the schedule: edits nobody has saved yet
      // stay as they are, for whoever is making them to finish
      keepPending: !input.content,
    });
  });

  if (actor) {
    await communityAudit('COMMUNITY_POST_PUBLISHED', {
      actor,
      entityId: id,
      details: {
        ...postLabel(result.post),
        from: start.status,
        ...(start.importId ? { batch: start.importId } : {}),
      },
    });
    await noteOverride(result.post, override, actor, start);
  }
  await afterVisibleChange(visibleChanges(start, result.post, settings));
  queueShareImages(id);
  if (content.publisher) await notePublisherUse(content.publisher.name, now);
  return result;
}

async function goLive(
  tx: Tx,
  post: CommunityPost,
  content: CommunityContent,
  opts: {
    settings: CommunitySettings;
    actorId: string | null;
    now: Date;
    override: Override;
    keepPending: boolean;
  }
): Promise<Published> {
  const { now } = opts;
  const { columns } = derive(content);
  const publishedAt = post.publishedAt ?? now;
  let saved = await writeContent(tx, post, content, {
    live: true,
    actorId: opts.actorId,
    now,
    keepPending: opts.keepPending,
    data: {
      status: 'PUBLISHED',
      slug: post.slug ?? (await newSlug(tx, columns.headline, content.type)),
      publishedAt,
      publishedById: post.publishedById ?? opts.actorId ?? post.scheduledById,
      feedAt: post.feedAt ?? now,
      endsAt: endsAtFor(content, opts.settings, now),
      ...NOT_CLOSED,
      ...NO_SCHEDULE,
      ...(opts.keepPending ? {} : NO_PENDING),
      ...opts.override,
    },
  });
  await addVersion(tx, {
    postId: post.id,
    content,
    action: 'PUBLISHED',
    actorId: opts.actorId ?? post.scheduledById,
    now,
  });
  let pinFull = false;
  if (content.pin) {
    pinFull = !(await pinIfRoom(tx, post.id, now));
    saved = await tx.communityPost.findUniqueOrThrow({ where: { id: post.id } });
  }
  return { post: saved, pinFull };
}

// ── Scheduling ────────────────────────────────────────────────────────

export function assertScheduleTime(at: Date, now: Date): void {
  if (Number.isNaN(at.getTime())) {
    throw new AppError('Choose a date and time.', 400, 'COMMUNITY_TIME');
  }
  if (at.getTime() < now.getTime() + MIN_LEAD_MS - 1_000) {
    throw new AppError('Choose a time at least 5 minutes from now.', 400, 'COMMUNITY_TIME');
  }
  if (at.getTime() > now.getTime() + MAX_LEAD_MS) {
    throw new AppError('Choose a time within the next year.', 400, 'COMMUNITY_TIME');
  }
}

/** Schedule a draft. It's checked now as it will be then, so a date that will have passed is caught. */
export async function schedulePost(
  id: string,
  actor: Actor,
  input: PublishInput & { at: Date }
): Promise<CommunityPost> {
  const settings = await getSettings();
  const now = new Date();
  assertScheduleTime(input.at, now);
  const start = await prisma.communityPost.findUnique({ where: { id } });
  if (!start) throw notFound();
  assertMay(actor, 'community.posts.publish');
  if (input.content) assertMayEdit(actor, start);
  assertMove('schedule', start.status);
  assertVersion(start, input.version);
  const content = input.content ?? readContent(start.content);
  const override = await assertReady(content, {
    settings,
    postId: id,
    now: input.at,
    actor,
    reason: input.overrideReason,
    kept: start,
  });

  const saved = await withPost(id, 'schedule', async (tx, post) => {
    if (post.version !== start.version) throw stale(post);
    const next = await writeContent(tx, post, content, {
      live: false,
      actorId: actor.id,
      now,
      data: {
        status: 'SCHEDULED',
        ...NO_SCHEDULE,
        scheduledAt: input.at,
        scheduledById: actor.id,
        ...override,
      },
    });
    await addVersion(tx, {
      postId: id,
      content,
      action: 'SCHEDULED',
      actorId: actor.id,
      now,
    });
    return next;
  });
  await communityAudit('COMMUNITY_POST_SCHEDULED', {
    actor,
    entityId: id,
    details: { ...postLabel(saved), at: input.at.toISOString() },
  });
  await noteOverride(saved, override, actor, start);
  return saved;
}

/** Change a scheduled post's time. This also clears a failed or missed mark. */
export async function reschedulePost(id: string, at: Date, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  assertScheduleTime(at, now);
  const settings = await getSettings();
  const start = await prisma.communityPost.findUnique({ where: { id } });
  if (!start) throw notFound();
  assertMove('reschedule', start.status);
  await assertReady(readContent(start.content), {
    settings,
    postId: id,
    now: at,
    actor,
    kept: start,
  });
  const { before, after } = await withPost(id, 'reschedule', async (tx, post) => {
    if (post.version !== start.version) throw stale(post);
    const saved = await tx.communityPost.update({
      where: { id },
      data: {
        scheduledAt: at,
        scheduledById: actor.id,
        scheduleProblem: null,
        scheduleNote: null,
        updatedById: actor.id,
      },
    });
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_RESCHEDULED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), at: at.toISOString() },
    changes: {
      scheduledAt: {
        before: before.scheduledAt?.toISOString() ?? null,
        after: at.toISOString(),
      },
    },
  });
  return after;
}

/** Back to Drafts, with its unsaved edits as the draft if it has any. The post must be locked. */
export async function toDraft(
  tx: Tx,
  post: CommunityPost,
  actorId: string,
  now: Date,
  data: Prisma.CommunityPostUncheckedUpdateInput
): Promise<CommunityPost> {
  const edits = pendingOf(post);
  return writeContent(tx, post, edits ?? readContent(post.content), {
    live: false,
    actorId,
    now,
    keepOverride: edits === null,
    data: { ...data, ...NO_PENDING, status: 'DRAFT' },
  });
}

/** Take a post off the schedule, back to Drafts. */
export async function unschedulePost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const saved = await withPost(id, 'unschedule', async (tx, post) => {
    return toDraft(tx, post, actor.id, now, NO_SCHEDULE);
  });
  await communityAudit('COMMUNITY_POST_UNSCHEDULED', {
    actor,
    entityId: id,
    details: postLabel(saved),
  });
  return saved;
}

// ── Copying, and earlier versions ─────────────────────────────────────

/**
 * Copy a post as a new draft, with copies of its uploads. Its end date, pin
 * and contact confirmation aren't copied: each belongs to the post it was
 * given for.
 */
export async function copyPost(id: string, newId: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.create');
  const post = await prisma.communityPost.findUnique({ where: { id } });
  if (!post) throw notFound();
  // The copy has everything, private notes and contact details included
  assertMaySee(actor, post);
  assertMove('copy', post.status);
  const source = readContent(post.content);
  const copies = await copyMedia(source, actor.id);
  const content: CommunityContent = {
    ...withMedia(source, copies),
    endsOn: null,
    pin: false,
    contactConsent: false,
  };
  const draft = await createPost({ id: newId, content }, actor);
  await communityAudit('COMMUNITY_POST_COPIED', {
    actor,
    entityId: draft.id,
    details: { ...postLabel(draft), from: `CF-${post.number}` },
  });
  return draft;
}

/**
 * Bring back an earlier version. A draft becomes it; anything else gets it
 * as unsaved edits, to look over and update as usual. Contact details
 * removed since at someone's request aren't in any version (versions.ts).
 */
export async function restoreVersion(
  id: string,
  number: number,
  input: { version: number },
  actor: Actor
): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.edit');
  const now = new Date();
  const saved = await withPost(id, 'edit', async (tx, post) => {
    assertVersion(post, input.version);
    const row = await tx.communityPostVersion.findUnique({
      where: { postId_number: { postId: id, number } },
    });
    if (!row) {
      throw new AppError('That version isn’t kept any more.', 404, 'COMMUNITY_VERSION_NOT_FOUND');
    }
    // Uploads deleted since then go; the rest of the version comes back
    const wanted = readContent(row.content);
    const there = await tx.communityMedia.findMany({
      where: { postId: id, deleteAfter: null },
      select: { id: true },
    });
    const content = withMedia(wanted, new Map(there.map((m) => [m.id, m.id])));

    if (post.status === 'DRAFT') {
      const next = await writeContent(tx, post, content, {
        live: false,
        actorId: actor.id,
        now,
      });
      await addVersion(tx, { postId: id, content, action: 'RESTORED', actorId: actor.id, now });
      return next;
    }
    assertSameType(post, content);
    await claimMedia(tx, id, [readContent(post.content), content], now);
    return tx.communityPost.update({
      where: { id },
      data: { pending: asJson(content), pendingAt: now, pendingById: actor.id },
    });
  });
  await communityAudit('COMMUNITY_POST_VERSION_RESTORED', {
    actor,
    entityId: id,
    details: {
      ...postLabel(saved),
      version: number,
      as: saved.status === 'DRAFT' ? 'draft' : 'edits',
    },
  });
  return saved;
}

/** A post's checks for the editor: what stops it, what to look at, and likely repeats. */
export async function checkForEditor(
  content: CommunityContent,
  opts: { postId: string | null; at?: Date | null }
): Promise<CheckResult & { offered: OfferedContact[] }> {
  const settings = await getSettings();
  const post = opts.postId
    ? await prisma.communityPost.findUnique({
        where: { id: opts.postId },
        select: { content: true, status: true, scheduledAt: true, publishedAt: true },
      })
    : null;
  // Just what Update post would refuse
  const saved = post && wasLive(post) ? readContent(post.content) : null;
  const checks = await checkPost(content, {
    settings,
    postId: opts.postId,
    now: opts.at ?? checkedAt(post, new Date()),
    had: saved,
  });
  return {
    ...checks,
    errors: withoutPassedDates(checks.errors, content, saved),
    offered: contactsToOffer(content),
  };
}
