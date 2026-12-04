import type { CommunityImportItem, CommunityPostStatus, Prisma } from '@prisma/client';
import { CommunityImportItemStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import type { Issue } from '../check';
import { maskText } from '../contact-text';
import { contentSchema, type CommunityContent } from '../content';
import type { MediaView } from '../media';
import { publicPost, viewContext, type PublicPost } from '../public-view';
import { getSettings } from '../settings';
import { mediaOf } from '../staff-post';
import { movedOn, noBatch, withBatch } from './batch-state';
import { columnOf, type ColumnKey } from './columns';
import type { Cells } from './drafts';
import { checkItem, itemState, readDuplicates, readIssues, Repeats, startsTicked } from './items';

/**
 * A Bulk Post batch's posts, while staff check them and afterwards
 * (PLAN.md 6.7). They can be changed and ticked only while they're being
 * checked, and never once they've been posted.
 */

/** The ones that can't be ticked: not allowed, left out, or already posted */
const FIXED: readonly CommunityImportItemStatus[] = ['BLOCKED', 'SKIPPED', 'CREATED'];

/** A saved post. Null: its details have been cleared. */
export const contentOf = (item: Pick<CommunityImportItem, 'content'>): CommunityContent | null =>
  contentSchema.safeParse(item.content).data ?? null;

/** What a post was read from. None: it has been cleared. */
export function originalOf(item: Pick<CommunityImportItem, 'rawText'>): Cells[] {
  if (!item.rawText) return [];
  try {
    const rows: unknown = JSON.parse(item.rawText);
    return Array.isArray(rows) ? (rows as Cells[]) : [];
  } catch {
    return [];
  }
}

// ── The list ──────────────────────────────────────────────────────────

export const itemsQuery = z.object({
  status: z.nativeEnum(CommunityImportItemStatus).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type ItemsQuery = z.infer<typeof itemsQuery>;

export interface ItemRow {
  id: string;
  position: number;
  /** The file or text it came from, and where in it */
  source: string;
  ref: string | null;
  status: CommunityImportItemStatus;
  selected: boolean;
  /** Null once its details have been cleared */
  post: PublicPost | null;
  errors: Issue[];
  warnings: Issue[];
  notes: string[];
  edited: boolean;
  /** Posts it may repeat, and earlier ones in this batch, by position */
  repeats: Array<{ id: string; number: number; headline: string; status: CommunityPostStatus }>;
  repeatsInBatch: number[];
  /** Why it couldn't be posted */
  error: string | null;
  /** The post it became, unless that has been deleted for good */
  made: { id: string; number: number; status: CommunityPostStatus } | null;
  updatedAt: string;
}

async function rowsOf(items: CommunityImportItem[]): Promise<ItemRow[]> {
  const settings = await getSettings();
  const now = new Date();
  const repeats = items.map((item) => readDuplicates(item.duplicateOf));
  const ids = [...items.map((item) => item.postId), ...repeats.flatMap((r) => r.posts)];
  const [posts, ctx] = await Promise.all([
    prisma.communityPost.findMany({
      where: { id: { in: [...new Set(ids.filter((id): id is string => Boolean(id)))] } },
      select: { id: true, number: true, headline: true, status: true },
    }),
    viewContext(
      items.map((item) => ({ id: null, mediaIds: item.mediaIds })),
      settings,
      now
    ),
  ]);
  // Someone who only uses Bulk Post may not be able to see these
  const byId = new Map(
    posts.map((post) => [post.id, { ...post, headline: maskText(post.headline) }])
  );

  return items.map((item, i): ItemRow => {
    const content = contentOf(item);
    const { errors, warnings, notes, edited } = readIssues(item.issues);
    const made = item.postId ? byId.get(item.postId) : undefined;
    return {
      id: item.id,
      position: item.position,
      source: item.source,
      ref: item.sourceRef,
      status: item.status,
      selected: item.selected,
      // As it would look: open, whenever it's due to end
      post: content
        ? publicPost(
            content,
            {
              id: item.id,
              number: null,
              slug: null,
              publishedAt: now,
              feedAt: now,
              repostedAt: null,
              editedAt: null,
              endsAt: null,
              closedAt: null,
              pinnedAt: null,
            },
            ctx
          )
        : null,
      errors,
      warnings,
      notes,
      edited,
      repeats: repeats[i].posts.flatMap((id) => byId.get(id) ?? []),
      repeatsInBatch: repeats[i].items,
      error: item.error,
      made: made ? { id: made.id, number: made.number, status: made.status } : null,
      updatedAt: item.updatedAt.toISOString(),
    };
  });
}

export interface ItemList {
  rows: ItemRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** One page of a batch's posts. Past the last page, the last one. */
export async function listItems(importId: string, query: ItemsQuery): Promise<ItemList> {
  if ((await prisma.communityImport.count({ where: { id: importId } })) === 0) throw noBatch();
  const where: Prisma.CommunityImportItemWhereInput = {
    importId,
    ...(query.status ? { status: query.status } : {}),
  };
  const total = await prisma.communityImportItem.count({ where });
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const items = await prisma.communityImportItem.findMany({
    where,
    orderBy: { position: 'asc' },
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
  });
  return { rows: await rowsOf(items), total, page, pageSize: query.pageSize };
}

// ── One post ──────────────────────────────────────────────────────────

const noItem = () =>
  new AppError('This post isn’t in the batch any more.', 404, 'COMMUNITY_BATCH_ITEM_NOT_FOUND');

export interface ItemDetail extends ItemRow {
  content: CommunityContent | null;
  media: Record<string, MediaView>;
  /** What it was read from: each row's cells by name, or a whole text */
  original: Array<Array<{ name: string; value: string }>>;
}

async function detail(item: CommunityImportItem): Promise<ItemDetail> {
  const content = contentOf(item);
  const [[row], media] = await Promise.all([rowsOf([item]), mediaOf([content])]);
  return {
    ...row,
    content,
    media,
    original: originalOf(item).map((cells) =>
      (Object.entries(cells) as Array<[ColumnKey, string]>).flatMap(([key, value]) =>
        // A column this version doesn't know, during a deploy
        columnOf(key) ? [{ name: columnOf(key).name, value }] : []
      )
    ),
  };
}

export async function itemDetail(importId: string, itemId: string): Promise<ItemDetail> {
  const item = await prisma.communityImportItem.findFirst({ where: { id: itemId, importId } });
  if (!item) throw noItem();
  return detail(item);
}

const changedSince = () =>
  new AppError(
    'Someone else has changed this post since you opened it. Open it again to see their changes.',
    409,
    'COMMUNITY_BATCH_ITEM_STALE'
  );

/**
 * Save staff's changes to a post, and check it again. What was wrong when it
 * was read no longer counts, and it's only compared with what it is now.
 */
export async function saveItem(
  importId: string,
  itemId: string,
  input: { content: CommunityContent; updatedAt: string }
): Promise<ItemDetail> {
  const now = new Date();
  const settings = await getSettings();
  const before = await prisma.communityImportItem.findFirst({ where: { id: itemId, importId } });
  if (!before) throw noItem();
  // Checked before it's locked, as it's several queries
  const [checked, earlier] = await Promise.all([
    checkItem(input.content, { settings, now }),
    prisma.communityImportItem.findMany({
      where: { importId, position: { lt: before.position } },
      select: { position: true, content: true },
      orderBy: { position: 'asc' },
    }),
  ]);
  const repeats = new Repeats();
  for (const item of earlier) {
    const content = contentOf(item);
    if (content) repeats.add(item.position, content);
  }
  const state = itemState(
    input.content,
    { errors: checked.errors, warnings: checked.warnings, notes: [], edited: true },
    { posts: checked.posts, items: repeats.add(before.position, input.content) }
  );

  const saved = await withBatch(importId, ['REVIEW'], async (tx) => {
    const item = await tx.communityImportItem.findFirst({ where: { id: itemId, importId } });
    if (!item) throw noItem();
    if (item.postId || item.status === 'CREATED' || item.status === 'SKIPPED') throw movedOn();
    if (item.updatedAt.toISOString() !== input.updatedAt) throw changedSince();
    // Staff fix one that couldn't be posted in order to post it
    const fixed = item.status === 'BLOCKED' || item.status === 'FAILED';
    return tx.communityImportItem.update({
      where: { id: itemId },
      data: {
        ...state,
        error: null,
        selected:
          state.status !== 'BLOCKED' && (fixed ? startsTicked(state.status) : item.selected),
      },
    });
  });
  return detail(saved);
}

// ── Ticking ───────────────────────────────────────────────────────────

export const selectInput = z.object({
  selected: z.boolean(),
  /** These, or every one with this status, or every one that can be ticked */
  ids: z.array(z.string().uuid()).min(1).max(100).nullable().default(null),
  status: z.nativeEnum(CommunityImportItemStatus).nullable().default(null),
});

/** Tick or untick posts, and say how many changed. */
export async function selectItems(
  importId: string,
  input: z.infer<typeof selectInput>
): Promise<{ changed: number }> {
  return withBatch(importId, ['REVIEW'], async (tx) => {
    const { count } = await tx.communityImportItem.updateMany({
      where: {
        importId,
        postId: null,
        selected: !input.selected,
        AND: [
          { status: { notIn: [...FIXED] } },
          input.status ? { status: input.status } : {},
          input.ids ? { id: { in: input.ids } } : {},
        ],
      },
      data: { selected: input.selected },
    });
    return { changed: count };
  });
}
