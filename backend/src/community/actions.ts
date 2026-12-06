import type { CommunityPost, CommunityPostStatus, Prisma } from '@prisma/client';
import { AppError } from '../middleware/error';
import { assertMay, assertMayUpdate } from './access';
import { communityAudit, postLabel, type Actor } from './audit';
import { maskText } from './contact-text';
import { CONTENT_LIMITS, isDay, readContent, type CommunityContent } from './content';
import { afterVisibleChange, isClosed } from './fresh';
import { indiaDay } from './india-time';
import { markForDeletion } from './media';
import { assertNothingUnsafeAdded, assertSafe, toDraft, visibleChanges } from './posts';
import { imitatesUs } from './publisher';
import { getSettings, type CommunitySettings } from './settings';
import {
  closing,
  endsAtFor,
  MAX_PINNED,
  NO_SCHEDULE,
  NOT_CLOSED,
  pendingOf,
  pinIfRoom,
  wasLive,
  withLastDay,
  withPost,
  writeContent,
  type Tx,
} from './store';
import { addVersion, type VersionAction } from './versions';

/**
 * What staff can do to a post besides writing it (PLAN.md 6.5, 7.3):
 * archive, delete, close, pin, and so on. A bulk action runs the same
 * function for each post as its own button does, so they can't differ.
 */

const refused = (message: string) => new AppError(message, 409, 'COMMUNITY_MOVE_REFUSED');

const DAY_MS = 24 * 60 * 60_000;

/**
 * How a post comes back from Archive or Trash to the feed. One that has
 * ended, or that staff closed, comes back closed, with its time before
 * Archive starting again: at least a day, so it can't go straight back.
 */
function backToFeed(
  post: CommunityPost,
  settings: CommunitySettings,
  now: Date
): Prisma.CommunityPostUncheckedUpdateInput {
  if (!isClosed(post, now)) return NOT_CLOSED;
  const days = Math.max(1, settings.endDates.archiveDays);
  return {
    closedAt: post.closedAt ?? now,
    closedReason: post.closedReason ?? 'ENDED',
    archiveDueAt: new Date(now.getTime() + days * DAY_MS),
  };
}

// ── Archive ───────────────────────────────────────────────────────────

export async function archivePost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'archive', async (tx, post) => ({
    before: post,
    after: await tx.communityPost.update({
      where: { id },
      data: { ...archived(post.status, now), updatedById: actor.id },
    }),
  }));
  await communityAudit('COMMUNITY_POST_ARCHIVED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), from: before.status },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/** What archiving changes, wherever it comes from (a button, or a closed post's time). */
export const archived = (from: CommunityPostStatus, now: Date) => ({
  status: 'ARCHIVED' as const,
  archivedAt: now,
  archivedFrom: from,
  archiveDueAt: null,
  pinnedAt: null,
  ...NO_SCHEDULE,
});

/** Put a post back where it was: the feed (in its original place) or Drafts. */
export async function unarchivePost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'unarchive', async (tx, post) => {
    const back = { archivedAt: null, archivedFrom: null };
    if (!wasLive(post)) {
      return { before: post, after: await toDraft(tx, post, actor.id, now, back) };
    }
    await assertSafe(post, settings);
    const saved = await tx.communityPost.update({
      where: { id },
      data: {
        ...back,
        ...backToFeed(post, settings, now),
        status: 'PUBLISHED',
        updatedById: actor.id,
      },
    });
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_UNARCHIVED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), to: after.status },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

// ── Trash ─────────────────────────────────────────────────────────────

export async function trashPost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.delete');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'trash', async (tx, post) => ({
    before: post,
    after: await tx.communityPost.update({
      where: { id },
      // The schedule stays, so Restore can put a scheduled post back on it
      data: {
        status: 'TRASHED',
        trashedAt: now,
        trashedFrom: post.status,
        pinnedAt: null,
        updatedById: actor.id,
      },
    }),
  }));
  await communityAudit('COMMUNITY_POST_TRASHED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), from: before.status },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/**
 * Put a post back on the page it was deleted from. A scheduled one whose
 * time has passed goes to Drafts.
 */
export async function restorePost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.delete');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'restore', async (tx, post) => {
    const back = { trashedAt: null, trashedFrom: null };
    const to = post.trashedFrom ?? (wasLive(post) ? 'ARCHIVED' : 'DRAFT');
    const late = to === 'SCHEDULED' && (!post.scheduledAt || post.scheduledAt <= now);
    if (to === 'DRAFT' || late) {
      return {
        before: post,
        after: await toDraft(tx, post, actor.id, now, { ...back, ...NO_SCHEDULE }),
      };
    }
    if (to === 'PUBLISHED') await assertSafe(post, settings);
    const saved = await tx.communityPost.update({
      where: { id },
      data: {
        ...back,
        ...(to === 'PUBLISHED' ? backToFeed(post, settings, now) : {}),
        status: to,
        updatedById: actor.id,
      },
    });
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_RESTORED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), to: after.status },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/**
 * Delete a post for good, with its uploads, history, counts and votes.
 * Reports about it stay, with its number and headline. Its files are
 * marked, and the nightly clean-up deletes them (clean-up.ts).
 */
export async function deletePost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.delete');
  const deleted = await withPost(id, 'delete', async (tx, post) => {
    await deleteForGood(tx, post, new Date());
    return post;
  });
  await communityAudit('COMMUNITY_POST_DELETED', {
    actor,
    entityId: id,
    details: postLabel(deleted),
  });
  return deleted;
}

export async function deleteForGood(tx: Tx, post: CommunityPost, now: Date): Promise<void> {
  await markForDeletion(tx, post, now);
  await tx.communityPost.delete({ where: { id: post.id } });
}

// ── Closed and open ───────────────────────────────────────────────────

/** Close a post: it's marked Closed, loses its contact buttons and leaves the normal list. */
export async function closePost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'close', async (tx, post) => {
    if (!wasLive(post)) throw refused('Only a post that has been published can be closed.');
    if (isClosed(post, now)) throw refused('This post is already closed.');
    const saved = await tx.communityPost.update({
      where: { id },
      data: {
        ...closing('STAFF', settings, now),
        ...(post.status === 'ARCHIVED' ? { archiveDueAt: null } : {}),
        updatedById: actor.id,
      },
    });
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_CLOSED', {
    actor,
    entityId: id,
    details: postLabel(after),
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/**
 * Open a closed post again. One whose end date has passed needs a new one,
 * and a last date to apply before it moves to it (`withLastDay()`).
 */
export async function reopenPost(
  id: string,
  endsOn: string | null,
  actor: Actor
): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const settings = await getSettings();
  if (endsOn !== null && (!isDay(endsOn) || endsOn < indiaDay(now))) {
    throw new AppError('Choose an end date from today on.', 400, 'COMMUNITY_END_DATE');
  }
  const { before, after } = await withPost(id, 'reopen', async (tx, post) => {
    if (!wasLive(post)) throw refused('Only a post that has been published can be reopened.');
    if (!isClosed(post, now)) throw refused('This post is already open.');
    const ended = post.endsAt !== null && post.endsAt <= now;
    if (ended && endsOn === null) {
      throw new AppError(
        'This post’s end date has passed. Choose a new one to reopen it.',
        409,
        'COMMUNITY_END_DATE_NEEDED'
      );
    }
    await assertSafe(post, settings);
    if (endsOn === null) {
      const saved = await tx.communityPost.update({
        where: { id },
        data: { ...NOT_CLOSED, updatedById: actor.id },
      });
      return { before: post, after: saved };
    }
    // The end date is part of the post, so the new one is saved in it
    const content = withLastDay(readContent(post.content), endsOn);
    const saved = await changeContent(
      tx,
      post,
      content,
      'REOPENED',
      actor,
      now,
      (edits) => withLastDay(edits, endsOn),
      { ...NOT_CLOSED, endsAt: endsAtFor(content, settings, now) }
    );
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_REOPENED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), ...(endsOn ? { endsOn } : {}) },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

// ── Pinning and Move to top ───────────────────────────────────────────

export async function pinPost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'pin', async (tx, post) => {
    if (post.pinnedAt) throw refused('This post is already pinned.');
    if (isClosed(post, now)) throw refused('A closed post can’t be pinned. Reopen it first.');
    if (!(await pinIfRoom(tx, id, now))) {
      throw new AppError(
        `${MAX_PINNED} posts are already pinned. Unpin one first.`,
        409,
        'COMMUNITY_PINS_FULL'
      );
    }
    return { before: post, after: await tx.communityPost.findUniqueOrThrow({ where: { id } }) };
  });
  await communityAudit('COMMUNITY_POST_PINNED', {
    actor,
    entityId: id,
    details: postLabel(after),
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

export async function unpinPost(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'unpin', async (tx, post) => {
    if (!post.pinnedAt) throw refused('This post isn’t pinned.');
    const saved = await tx.communityPost.update({ where: { id }, data: { pinnedAt: null } });
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_UNPINNED', {
    actor,
    entityId: id,
    details: postLabel(after),
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/** Show a post at the top again, marked Reposted: once a day (in India) for each post. */
export async function moveToTop(id: string, actor: Actor): Promise<CommunityPost> {
  assertMay(actor, 'community.posts.publish');
  const now = new Date();
  const settings = await getSettings();
  const { before, after } = await withPost(id, 'moveToTop', async (tx, post) => {
    if (isClosed(post, now))
      throw refused('A closed post can’t be moved to the top. Reopen it first.');
    if (post.repostedAt && indiaDay(post.repostedAt) === indiaDay(now)) {
      throw refused('This post was already moved to the top today. You can do it again tomorrow.');
    }
    const saved = await tx.communityPost.update({
      where: { id },
      data: { feedAt: now, repostedAt: now, updatedById: actor.id },
    });
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_MOVED_TO_TOP', {
    actor,
    entityId: id,
    details: postLabel(after),
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

// ── The publisher and labels, on one post or many ─────────────────────

type Publisher = CommunityContent['publisher'];

/** Change who a post is from (null: the default publisher), in its unsaved edits too. */
export async function changePublisher(
  id: string,
  publisher: Publisher,
  actor: Actor
): Promise<CommunityPost> {
  const now = new Date();
  const settings = await getSettings();
  if (publisher && imitatesUs(publisher.name, settings.publisher.name)) {
    throw new AppError(
      `“${publisher.name}” could be mistaken for ${settings.publisher.name}. Use the default publisher, or another name.`,
      400,
      'COMMUNITY_PUBLISHER_NAME'
    );
  }
  const { before, after } = await withPost(id, 'edit', async (tx, post) => {
    assertMayUpdate(actor, post);
    // Read again, so it's cleaned just as the editor's is
    const content = readContent({ ...readContent(post.content), publisher });
    await assertNothingUnsafeAdded(post, content, settings);
    const saved = await changeContent(
      tx,
      post,
      content,
      'PUBLISHER_CHANGED',
      actor,
      now,
      (edits) => ({ ...edits, publisher: content.publisher }),
      wasLive(post) ? { editedAt: now } : {}
    );
    return { before: post, after: saved };
  });
  await communityAudit('COMMUNITY_POST_PUBLISHER_CHANGED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), publisher: after.publisherName ? 'another' : 'default' },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/** Add and remove labels, in a post's unsaved edits too. */
export async function changeLabels(
  id: string,
  change: { add: string[]; remove: string[] },
  actor: Actor
): Promise<CommunityPost> {
  const now = new Date();
  const settings = await getSettings();
  const removed = new Set(change.remove.map((l) => l.toLowerCase()));
  // The lists show a label with a contact detail in it with that part hidden
  const goes = (label: string) =>
    removed.has(label.toLowerCase()) || removed.has(maskText(label).toLowerCase());
  const relabel = (labels: string[]): string[] => {
    const kept = labels.filter((l) => !goes(l));
    const has = new Set(kept.map((l) => l.toLowerCase()));
    return [...kept, ...change.add.filter((l) => !has.has(l.toLowerCase()))];
  };
  const { before, after, added, gone } = await withPost(id, 'edit', async (tx, post) => {
    assertMayUpdate(actor, post);
    const content = readContent(post.content);
    const labels = relabel(content.labels);
    if (labels.length > CONTENT_LIMITS.labels) {
      throw refused(
        `A post can have up to ${CONTENT_LIMITS.labels} labels, and this one would have ${labels.length}.`
      );
    }
    // Read again, so they're cleaned just as the editor's are
    const next = readContent({ ...content, labels });
    if (JSON.stringify(next.labels) === JSON.stringify(content.labels)) {
      throw refused('This post’s labels already match.');
    }
    await assertNothingUnsafeAdded(post, next, settings);
    const saved = await changeContent(
      tx,
      post,
      next,
      'LABELS_CHANGED',
      actor,
      now,
      (edits) => ({ ...edits, labels: relabel(edits.labels).slice(0, CONTENT_LIMITS.labels) }),
      wasLive(post) ? { editedAt: now } : {}
    );
    return {
      before: post,
      after: saved,
      added: next.labels.filter((label) => !content.labels.includes(label)).length,
      gone: content.labels.filter((label) => !next.labels.includes(label)).length,
    };
  });
  await communityAudit('COMMUNITY_POST_LABELS_CHANGED', {
    actor,
    entityId: id,
    details: { ...postLabel(after), added, removed: gone },
  });
  await afterVisibleChange(visible(before, after, settings));
  return after;
}

/**
 * Change one part of a post outside the editor. Its unsaved edits get the
 * same change, so updating them later doesn't undo it, and anyone editing
 * them is told the post changed.
 */
async function changeContent(
  tx: Tx,
  post: CommunityPost,
  content: CommunityContent,
  action: VersionAction,
  actor: Actor,
  now: Date,
  inEdits: (edits: CommunityContent) => CommunityContent,
  data: Prisma.CommunityPostUncheckedUpdateInput
): Promise<CommunityPost> {
  const edits = pendingOf(post);
  const saved = await writeContent(tx, post, content, {
    live: wasLive(post),
    actorId: actor.id,
    now,
    keepPending: true,
    keepOverride: true,
    data: {
      ...data,
      ...(edits
        ? { pending: inEdits(edits) as unknown as Prisma.InputJsonValue, pendingAt: now }
        : {}),
    },
  });
  await addVersion(tx, { postId: post.id, content, action, actorId: actor.id, now });
  return saved;
}

// ── Polls ─────────────────────────────────────────────────────────────

/** End a live post's poll now, or open one ended early again. */
export async function setPollEnded(
  id: string,
  ended: boolean,
  actor: Actor
): Promise<CommunityPost> {
  const now = new Date();
  const settings = await getSettings();
  const post = await withPost(id, 'edit', async (tx, current) => {
    assertMayUpdate(actor, current);
    await tx.$queryRaw`SELECT "id" FROM "CommunityPoll" WHERE "postId" = ${id} FOR UPDATE`;
    const poll = await tx.communityPoll.findUnique({ where: { postId: id } });
    if (!poll || !wasLive(current)) throw refused('This post doesn’t have a live poll.');
    const over = poll.closedAt !== null || (poll.closesAt !== null && poll.closesAt <= now);
    if (ended && over) throw refused('This poll has already ended.');
    if (!ended && !over) throw refused('This poll is already open.');
    if (!ended && poll.closesAt && poll.closesAt <= now) {
      throw refused('This poll’s end has passed. Edit the post to give it a later one.');
    }
    await tx.communityPoll.update({
      where: { id: poll.id },
      data: { closedAt: ended ? now : null },
    });
    return current;
  });
  if (ended) {
    await communityAudit('COMMUNITY_POLL_ENDED', { actor, entityId: id, details: postLabel(post) });
  } else {
    await communityAudit('COMMUNITY_POLL_REOPENED', {
      actor,
      entityId: id,
      details: postLabel(post),
    });
  }
  await afterVisibleChange(visible(post, post, settings));
  return post;
}

/** What visitors' pages need refreshing for: nothing, unless the post is or was in the feed. */
function visible(before: CommunityPost, after: CommunityPost, settings: CommunitySettings) {
  return before.status === 'PUBLISHED' || after.status === 'PUBLISHED'
    ? visibleChanges(before, after, settings)
    : [];
}
