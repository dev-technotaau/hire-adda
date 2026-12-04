import { Prisma, type CommunityPost } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { kebabize } from '../lib/slugs';
import { assertMay, assertMayUpdate, type Actor } from './access';
import { communityAudit, postLabel } from './audit';
import { blockContacts, contactHash, contactValuesOf, type ContactValue } from './blocked';
import { plainHtml } from './chat-text';
import { HIDDEN_TEXT, maskText } from './contact-text';
import {
  CONTENT_LIMITS,
  contentSchema,
  mediaIdsOf,
  readContent,
  typedText,
  type CommunityContent,
} from './content';
import { headlineOf } from './derive';
import { afterVisibleChange } from './fresh';
import { deleteNow, mediaView, withMedia, type MediaView } from './media';
import { checkForEditor, visibleChanges } from './posts';
import { queueShareImages } from './queue';
import { plainText } from './plain-text';
import { getSettings } from './settings';
import { storedImages } from './share-images';
import { lockPost, newSlug, NO_PENDING, notFound, pendingOf, wasLive, writeContent } from './store';
import { searchable, textOf, wordsPattern } from './text';
import { editTexts } from './texts';
import { addVersion, withoutContacts } from './versions';

/**
 * Removing someone's details from a post (PLAN.md 6.9, 8).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * In one step, they go from the live post, its unsaved edits, every earlier
 * version, its search text, its contacts, its address if it names them, and
 * what Bulk Post read for it. They also go from what's written about it: a
 * super admin's reason, why it wasn't published, and reports that have been
 * handled. Restoring a version can't bring them back.
 *
 * Staff choose the numbers and emails, can add names or other words, and
 * can choose photos and files. Those are deleted straight away: the nightly
 * clean-up may not be switched on. Staff can also block a number or email
 * from being posted again, and only a scrambled code of it is kept. The
 * audit log says what kind of things were removed, never what they were.
 */

const REMOVED = '(removed)';

// ── What there is to remove ───────────────────────────────────────────

export interface FoundDetail {
  /** Its scrambled code, to choose it by */
  id: string;
  kind: ContactValue['kind'];
  value: string;
  /** In the post as it is now, its unsaved edits, or only earlier versions */
  where: Array<'post' | 'edits' | 'versions'>;
  blocked: boolean;
}

export interface Removable {
  details: FoundDetail[];
  /** Every photo, video and file in the post or its earlier versions */
  media: MediaView[];
  /** Other posts with any of the details */
  others: Array<{
    id: string;
    number: number;
    headline: string;
    status: CommunityPost['status'];
    /** Which of them, by code */
    has: string[];
  }>;
}

/** What the staff search text has for a detail, however it was typed */
const searchFor = (v: ContactValue): string =>
  v.kind === 'EMAIL' ? searchable(v.value) : v.value.replace(/\D/g, '').slice(-10);

const MOST_OTHERS = 50;

/** Everything that can be removed from a post, and where else its details are. */
export async function removable(postId: string, actor: Actor): Promise<Removable> {
  assertMay(actor, 'community.reports.resolve');
  assertMay(actor, 'community.posts.edit');
  const post = await prisma.communityPost.findUnique({ where: { id: postId } });
  if (!post) throw notFound();
  const versions = await prisma.communityPostVersion.findMany({
    where: { postId },
    select: { content: true, mediaIds: true },
  });
  const edits = pendingOf(post);

  const found = new Map<string, FoundDetail>();
  const note = (content: CommunityContent | null, where: FoundDetail['where'][number]) => {
    for (const value of content ? contactValuesOf(content) : []) {
      const id = contactHash(value);
      const known = found.get(id) ?? { id, ...value, where: [], blocked: false };
      if (!known.where.includes(where)) known.where.push(where);
      found.set(id, known);
    }
  };
  note(readContent(post.content), 'post');
  note(edits, 'edits');
  for (const version of versions) note(readable(version.content), 'versions');

  const details = [...found.values()];
  const mediaIds = [
    ...new Set([...post.mediaIds, ...versions.flatMap((version) => version.mediaIds)]),
  ];
  const [blocked, media, others] = await Promise.all([
    prisma.communityBlockedContact.findMany({
      where: { hash: { in: details.map((d) => d.id) } },
      select: { hash: true },
    }),
    prisma.communityMedia.findMany({
      where: { id: { in: mediaIds }, deleteAfter: null },
      orderBy: { createdAt: 'asc' },
    }),
    details.length > 0
      ? prisma.communityPost.findMany({
          where: {
            id: { not: postId },
            OR: details.map((d) => ({ staffSearchText: { contains: searchFor(d) } })),
          },
          select: { id: true, number: true, headline: true, status: true, staffSearchText: true },
          orderBy: { number: 'desc' },
          take: MOST_OTHERS,
        })
      : [],
  ]);
  const onList = new Set(blocked.map((b) => b.hash));
  return {
    details: details.map((d) => ({ ...d, blocked: onList.has(d.id) })),
    media: media.map(mediaView),
    others: others.map(({ staffSearchText, ...other }) => ({
      ...other,
      has: details.filter((d) => staffSearchText.includes(searchFor(d))).map((d) => d.id),
    })),
  };
}

/** A saved version that can still be read */
function readable(content: Prisma.JsonValue): CommunityContent | null {
  try {
    return readContent(content);
  } catch {
    return null;
  }
}

// ── Taking them out ───────────────────────────────────────────────────

const letters = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

/**
 * A post without some names or other words. In formatted text, they're
 * taken out between the tags. If the formatting splits one ("Ravi
 * <b>Kumar</b>"), that field loses its formatting instead of keeping it.
 */
export function withoutWords(content: CommunityContent, words: string[]): CommunityContent {
  const pattern = wordsPattern(words);
  if (!pattern) return content;
  const has = (text: string) => text.search(pattern) !== -1;
  const plain = (text: string) => text.replace(pattern, REMOVED);
  // Short words are in too many addresses to say whose they are
  const inLinks = words.map(letters).filter((word) => word.length >= 5);

  const cleaned = editTexts(
    {
      ...content,
      publisher:
        content.publisher && has(`${content.publisher.name} ${content.publisher.line}`)
          ? null
          : content.publisher,
    },
    {
      plain,
      html: (html) => {
        const edited = html
          .split(/(<[^>]*>)/)
          .map((part, i) => (i % 2 === 1 ? part : plain(part)))
          .join('');
        const text = textOf(edited);
        return has(text) ? plainHtml(plain(text), CONTENT_LIMITS.bodyHtml) : edited;
      },
      link: (url) => {
        const address = letters(url);
        return inLinks.some((word) => address.includes(word)) ? '' : url;
      },
    }
  );
  return contentSchema.parse({
    ...cleaned,
    contacts: content.contacts.map((c) => ({
      ...c,
      name: has(c.name) ? '' : c.name,
      title: plain(c.title),
      bestTime: plain(c.bestTime),
    })),
  });
}

/** A post without some of its uploads */
const withoutUploads = (content: CommunityContent, gone: ReadonlySet<string>): CommunityContent =>
  withMedia(
    content,
    new Map(
      mediaIdsOf(content)
        .filter((id) => !gone.has(id))
        .map((id) => [id, id])
    )
  );

export const removalInput = z
  .object({
    /** The numbers and emails to remove, by code. Null: every one. */
    details: z.array(z.string().min(1).max(100)).max(100).nullable(),
    /** Names or other words */
    words: z
      .array(typedText.pipe(z.string().min(3).max(80)))
      .max(5)
      .default([]),
    mediaIds: z.array(z.string().uuid()).max(100).default([]),
    /** Don't let the chosen numbers and emails be posted again */
    block: z.boolean().default(false),
    reason: typedText.pipe(z.string().min(3, 'Say why, in a few words').max(500)),
    /** The request this answers */
    reportId: z.string().uuid().nullable().default(null),
  })
  .refine((r) => r.details === null || r.details.length + r.words.length + r.mediaIds.length > 0, {
    message: 'Choose what to remove.',
    path: ['details'],
  });

export type RemovalInput = z.infer<typeof removalInput>;

export interface Removal {
  /** What's wrong with the post now: it may have no way to apply, say */
  problems: string[];
  blocked: number;
  /** Files storage wouldn't delete just now: they're marked for the nightly clean-up */
  filesLeft: number;
}

/** Text that has any of these details or words in it */
function mentions(text: string, values: ContactValue[], pattern: RegExp | null): boolean {
  if (pattern && text.search(pattern) !== -1) return true;
  const plain = plainText(text);
  const digits = plain.replace(/\D/g, '');
  const lower = plain.toLowerCase();
  return values.some((v) =>
    v.kind === 'EMAIL' ? lower.includes(v.value) : digits.includes(searchFor(v))
  );
}

export async function removeDetails(
  postId: string,
  input: RemovalInput,
  actor: Actor
): Promise<Removal> {
  assertMay(actor, 'community.reports.resolve');
  assertMay(actor, 'community.posts.edit');
  const now = new Date();
  const settings = await getSettings();
  const takesContacts = input.details === null || input.details.length > 0;
  const only = input.details === null ? null : new Set(input.details);
  const goneMedia = new Set(input.mediaIds);
  const pattern = wordsPattern(input.words);

  const clean = (content: CommunityContent): CommunityContent => {
    let next = content;
    if (takesContacts) next = withoutContacts(next, only);
    if (input.words.length > 0) next = withoutWords(next, input.words);
    if (goneMedia.size > 0) next = withoutUploads(next, goneMedia);
    return next;
  };
  /** What's written about the post. As in its texts, every number and email goes. */
  const said = (text: string): string => {
    const shown = takesContacts ? maskText(text).split(HIDDEN_TEXT).join(REMOVED) : text;
    return pattern ? shown.replace(pattern, REMOVED) : shown;
  };

  const done = await prisma.$transaction(
    async (tx) => {
      const post = await lockPost(tx, postId);
      assertMayUpdate(actor, post);
      const before = readContent(post.content);
      const edits = pendingOf(post);
      const versions = await tx.communityPostVersion.findMany({ where: { postId } });

      // What's being removed, to look for it elsewhere and to block it
      const all = new Map<string, ContactValue>();
      for (const content of [before, edits, ...versions.map((v) => readable(v.content))]) {
        for (const value of content ? contactValuesOf(content) : []) {
          all.set(contactHash(value), value);
        }
      }
      const values = takesContacts
        ? [...all].filter(([id]) => !only || only.has(id)).map(([, value]) => value)
        : [];

      const content = clean(before);
      // People's votes stay: only its words change, so its saved poll gets
      // the same ones first
      if (content.poll) {
        const poll = await tx.communityPoll.findUnique({ where: { postId } });
        if (poll) {
          await tx.communityPoll.update({
            where: { id: poll.id },
            data: { question: content.poll.question },
          });
          for (const option of content.poll.options) {
            await tx.communityPollOption.updateMany({
              where: { pollId: poll.id, key: option.key },
              data: { text: option.text },
            });
          }
        }
      }

      const address = post.slug ?? '';
      const named = input.words.some((word) => {
        const part = kebabize(word);
        return part.length >= 3 && `-${address}-`.includes(`-${part}-`);
      });
      const slug =
        post.slug && named ? await newSlug(tx, headlineOf(content), content.type) : post.slug;
      const pictures = storedImages(post.shareImages);

      const saved = await writeContent(tx, post, content, {
        live: wasLive(post),
        actorId: actor.id,
        now,
        keepOverride: true,
        data: {
          slug,
          ...(post.overrideReason ? { overrideReason: said(post.overrideReason) } : {}),
          ...(post.scheduleNote ? { scheduleNote: said(post.scheduleNote) } : {}),
          // The old ones may show a name; new ones are made below
          shareImages: Prisma.DbNull,
          ...(wasLive(post) ? { editedAt: now } : {}),
          // Edits that can't be read can't be cleaned
          ...(edits ? {} : NO_PENDING),
        },
      });
      // Its edits are cleaned too, and whoever is making them is told it changed
      const cleanEdits = edits && clean(edits);
      if (cleanEdits) {
        await tx.communityPost.update({
          where: { id: postId },
          data: {
            pending: cleanEdits as unknown as Prisma.InputJsonValue,
            pendingAt: now,
            mediaIds: [...new Set([content, cleanEdits].flatMap(mediaIdsOf))],
          },
        });
      }

      // The new version first, so the history says what happened
      await addVersion(tx, {
        postId,
        content,
        action: 'DETAILS_REMOVED',
        actorId: actor.id,
        now,
      });
      for (const version of versions) {
        const old = readable(version.content);
        if (!old) {
          await tx.communityPostVersion.deleteMany({ where: { id: version.id } });
          continue;
        }
        const next = clean(old);
        await tx.communityPostVersion.updateMany({
          where: { id: version.id },
          data: {
            content: next as unknown as Prisma.InputJsonValue,
            mediaIds: mediaIdsOf(next),
          },
        });
      }

      // What Bulk Post read: this post's, and any other of the batch's with them
      if (post.importId) {
        const items = await tx.communityImportItem.findMany({
          where: { importId: post.importId },
          select: { id: true, postId: true, rawText: true, content: true },
        });
        const theirs = items.filter(
          (item) =>
            item.postId === postId ||
            mentions(`${item.rawText ?? ''} ${JSON.stringify(item.content)}`, values, pattern)
        );
        if (theirs.length > 0) {
          await tx.communityImportItem.updateMany({
            where: { id: { in: theirs.map((item) => item.id) } },
            data: { rawText: null, content: {}, issues: [], mediaIds: [], error: null },
          });
          // One that hasn't been posted yet can't be any more
          await tx.communityImportItem.updateMany({
            where: {
              id: { in: theirs.map((item) => item.id) },
              postId: null,
              status: { not: 'CREATED' },
            },
            data: { status: 'SKIPPED', selected: false },
          });
        }
        // Once its posts are made, nothing needs what was read for it
        await tx.communityImportSource.deleteMany({ where: { importId: post.importId } });
      }

      // Reports keep the post's headline, and what people wrote. Staff still
      // need to read the open ones, so they're cleaned once they're handled.
      await tx.communityReport.updateMany({
        where: { postId },
        data: { postHeadline: saved.headline },
      });
      const handled = await tx.communityReport.findMany({
        where: { postId, status: { not: 'OPEN' } },
        select: { id: true, details: true, note: true },
      });
      for (const report of handled) {
        const details = report.details && said(report.details);
        const note = report.note && said(report.note);
        if (details === report.details && note === report.note) continue;
        await tx.communityReport.updateMany({ where: { id: report.id }, data: { details, note } });
      }

      const gone =
        goneMedia.size > 0
          ? await tx.communityMedia.findMany({
              where: { id: { in: [...goneMedia] }, postId },
              select: { id: true, files: true },
            })
          : [];
      if (gone.length > 0) {
        await tx.communityMedia.updateMany({
          where: { id: { in: gone.map((m) => m.id) } },
          data: { postId: null, deleteAfter: now },
        });
      }
      const blocked = input.block
        ? await blockContacts(tx, values, { actorId: actor.id, reportId: input.reportId })
        : 0;
      return {
        post,
        saved,
        content,
        blocked,
        removed: { details: values.length, files: gone.length, versions: versions.length },
        gone,
        pictures: pictures ? [pictures.wide, pictures.square] : [],
      };
    },
    { timeout: 30_000, maxWait: 10_000 }
  );

  const { post, saved, content, blocked, removed } = done;
  await communityAudit('COMMUNITY_DETAILS_REMOVED', {
    actor,
    entityId: postId,
    details: {
      ...postLabel(saved),
      ...removed,
      words: input.words.length,
      blocked,
      newAddress: post.slug !== saved.slug,
      ...(input.reportId ? { report: input.reportId } : {}),
    },
    reason: said(input.reason),
  });
  await afterVisibleChange(visibleChanges(post, saved, settings));
  const filesLeft = await deleteNow(done.gone, done.pictures);
  if (filesLeft > 0) {
    logger.error('Community feed: some removed files are still in storage', {
      post: postId,
      files: filesLeft,
    });
  }
  if (saved.status === 'PUBLISHED') queueShareImages(postId);

  // It may have no way to apply now, or nothing left to show
  const checks =
    saved.status === 'PUBLISHED' || saved.status === 'SCHEDULED'
      ? await checkForEditor(content, { postId })
      : null;
  return { problems: checks?.errors.map((e) => e.message) ?? [], blocked, filesLeft };
}

// ── The blocked list ──────────────────────────────────────────────────

export interface BlockedDetail {
  id: string;
  kind: ContactValue['kind'];
  /** "ends 4821", "r…@gmail.com": the detail itself isn't kept */
  hint: string;
  createdById: string | null;
  createdAt: string;
}

export async function listBlocked(
  page: number,
  pageSize: number
): Promise<{ rows: BlockedDetail[]; total: number }> {
  const [total, rows] = await Promise.all([
    prisma.communityBlockedContact.count(),
    prisma.communityBlockedContact.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, kind: true, hint: true, createdById: true, createdAt: true },
    }),
  ]);
  return { total, rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
}

/** Let a number or email be posted again. */
export async function unblock(id: string, reason: string, actor: Actor): Promise<void> {
  assertMay(actor, 'community.reports.resolve');
  const { count } = await prisma.communityBlockedContact.deleteMany({ where: { id } });
  if (count === 0) {
    throw new AppError('It isn’t blocked any more.', 404, 'COMMUNITY_NOT_BLOCKED');
  }
  await communityAudit('COMMUNITY_CONTACT_UNBLOCKED', {
    actor,
    entity: 'CommunityBlockedContact',
    entityId: id,
    reason,
  });
}

/** What someone wrote in a request, once it's been handled */
export const withoutTheirDetails = (text: string | null): string | null =>
  text === null ? null : maskText(text);
