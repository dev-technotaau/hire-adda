import type { CommunityImport, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { getSkillsDictionary } from '../../ingest/pipeline/skills';
import { listPublishers } from '../publishers';
import { getSettings, type CommunitySettings } from '../settings';
import type { Tx } from '../store';
import type { Progress } from './batch-state';
import { rememberColumns } from './columns';
import { pictureKey, type Draft, type DraftContext } from './drafts';
import { checkItem, itemRow, Repeats } from './items';
import { draftsFrom, readSource, type Source } from './setup';
import { IMPORT_LIMITS } from './sources';

/**
 * Making a Bulk Post batch's posts, for staff to check (PLAN.md 6.7). It
 * runs in the background. If it's stopped halfway, it starts again from the
 * beginning, and nothing here makes a real post.
 */

/** How many are saved at a time. Progress is shown as often. */
const SAVE_EVERY = 10;

/** Let everything else on this server have a turn. */
const pause = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A batch's pictures by name, with or without what comes after the dot */
export function picturesByName(sources: readonly Source[]): Map<string, string> {
  const all = sources.flatMap((s) => (s.kind === 'PICTURES' ? s.data.pictures : []));
  const byName = new Map<string, string>();
  const short = new Map<string, string | null>();
  for (const { id, name } of all) {
    const key = pictureKey(name);
    if (!byName.has(key)) byName.set(key, id);
    const bare = key.replace(/\.[a-z0-9]{2,5}$/, '');
    // "poster" could be poster.jpg or poster.png, so it's neither
    short.set(bare, short.has(bare) ? null : id);
  }
  for (const [bare, id] of short) if (id && !byName.has(bare)) byName.set(bare, id);
  return byName;
}

async function contextFor(
  sources: readonly Source[],
  settings: CommunitySettings,
  now: Date
): Promise<DraftContext> {
  const [skills, publishers] = await Promise.all([getSkillsDictionary(), listPublishers()]);
  return {
    now,
    skills,
    labels: settings.posting.labels,
    publisher: settings.publisher.name,
    publishers: new Map(
      publishers.map((p) => [
        p.name.toLowerCase(),
        { name: p.name, line: p.line ?? '', kind: p.kind },
      ])
    ),
    pictures: picturesByName(sources),
  };
}

/**
 * Save something, if the batch is still being read from this same start. It
 * isn't once staff cancel it, or go back, change something and start again.
 */
const whileReading = (
  { id, startedAt }: Pick<CommunityImport, 'id' | 'startedAt'>,
  data: Prisma.CommunityImportUpdateManyMutationInput,
  more?: (tx: Tx) => Promise<unknown>
): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    const { count } = await tx.communityImport.updateMany({
      where: { id, status: 'READING', startedAt },
      data,
    });
    if (count > 0) await more?.(tx);
    return count > 0;
  });

const progress = (now: Partial<Progress>): Prisma.InputJsonObject => ({ ...now });

/** It has failed each time it was tried: back to adding files. */
export const giveUpReading = (id: string) =>
  prisma.communityImport.updateMany({
    where: { id, status: 'READING' },
    data: {
      status: 'ADDING',
      error: 'The posts couldn’t be made because of a problem on our side. Please try again.',
    },
  });

export const tooManyPosts = (posts: number): string =>
  `That’s ${posts.toLocaleString('en-IN')} posts, and a batch can have up to ${IMPORT_LIMITS.posts}. Take some out, and add them to another batch.`;

export const NO_POSTS =
  'There are no posts in what you’ve added yet. Check how each file or text is set up.';

export async function readImport(importId: string): Promise<{ posts: number }> {
  const batch = await prisma.communityImport.findUnique({
    where: { id: importId },
    include: { sources: { orderBy: { position: 'asc' } } },
  });
  if (batch?.status !== 'READING') return { posts: 0 };
  const sendBack = async (error: string) => {
    await whileReading(batch, { status: 'ADDING', error });
    return { posts: 0 };
  };

  const now = new Date();
  const settings = await getSettings();
  const sources = batch.sources.flatMap((row) => readSource(row) ?? []);
  const ctx = await contextFor(sources, settings, now);

  // Pictures last: one that a row names isn't a post of its own too
  const named = new Set<string>();
  const found: Array<{ draft: Draft; source: string }> = [];
  const ordered = [
    ...sources.filter((s) => s.kind !== 'PICTURES'),
    ...sources.filter((s) => s.kind === 'PICTURES'),
  ];
  for (const source of ordered) {
    for (const drafts of draftsFrom(source, ctx)) {
      for (const draft of drafts) {
        const pictures = draft.content.media.map((m) => m.id);
        if (source.kind !== 'PICTURES') pictures.forEach((id) => named.add(id));
        else if (named.has(pictures[0])) continue;
        found.push({ draft, source: source.name });
      }
      await pause();
    }
    // It may be more than was counted: a requirement with over 20 roles is several posts
    if (found.length > IMPORT_LIMITS.posts) return sendBack(tooManyPosts(found.length));
  }
  if (found.length === 0) return sendBack(NO_POSTS);

  const total = found.length;
  const started = await whileReading(batch, { result: progress({ total }) }, (tx) =>
    tx.communityImportItem.deleteMany({ where: { importId } })
  );
  if (!started) return { posts: 0 };

  const repeats = new Repeats();
  const waiting: Prisma.CommunityImportItemCreateManyInput[] = [];
  for (const [i, { draft, source }] of found.entries()) {
    const position = i + 1;
    const checked = await checkItem(draft.content, { settings, now });
    waiting.push(
      itemRow(draft, checked, repeats.add(position, draft.content), { importId, position, source })
    );
    if (waiting.length === SAVE_EVERY || position === total) {
      const data = waiting.splice(0);
      const going = await whileReading(
        batch,
        { result: progress({ total, done: position }) },
        (tx) => tx.communityImportItem.createMany({ data })
      );
      if (!going) return { posts: 0 };
    }
    await pause();
  }

  const unused = sources.flatMap((s) =>
    s.kind === 'PICTURES' && s.setup.use === 'MATCH'
      ? s.data.pictures.filter((p) => !named.has(p.id)).map((p) => p.name)
      : []
  );
  await whileReading(batch, {
    status: 'REVIEW',
    error: null,
    result: progress({ total, done: total, unused }),
  });
  await rememberMatches(sources);
  return { posts: total };
}

/** Remember how staff matched each sheet's headings, for the next one like it. */
async function rememberMatches(sources: readonly Source[]): Promise<void> {
  try {
    for (const source of sources) {
      if (source.kind !== 'TABLE' || source.setup.header < 0) continue;
      const headings = source.data.rows[source.setup.header] ?? [];
      await rememberColumns(headings, source.setup.columns);
    }
  } catch (err) {
    // The posts are ready: next time, staff only match the columns again
    logger.warn('Community feed: a sheet’s columns weren’t remembered', {
      err: err instanceof Error ? err.message : err,
    });
  }
}
