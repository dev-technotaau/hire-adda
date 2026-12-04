import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { readContent } from './content';
import { hashtagsOf } from './derive';
import { mediaView } from './media';
import { publicPost, VIEW_COLUMNS, viewContext } from './public-view';
import { getSettings, type CommunitySettings } from './settings';
import { designOf, shareImageUrls } from './share-images';
import { shareWords } from './share-text';
import { maskContent } from './texts';
import { visibleWhere } from './visible';

/**
 * What the sitemap, and the RSS, Atom and JSON feeds, list (PLAN.md 9).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Both are read and kept by machines, so they never have a contact detail,
 * whatever Settings says. While the feed is off, they have nothing at all.
 */

/** Not closed, by staff or by its end date (`isClosed` in fresh.ts) */
const openWhere = (now: Date): Prisma.CommunityPostWhereInput => ({
  closedAt: null,
  OR: [{ endsAt: null }, { endsAt: { gt: now } }],
});

/**
 * The posts search engines may list: `listedBySearch` in fresh.ts, for the
 * database (a test checks they say the same). Null: none of them.
 */
export function listedWhere(
  settings: CommunitySettings,
  now: Date
): Prisma.CommunityPostWhereInput | null {
  const { list, minWords } = settings.seo;
  if (!settings.page.on || list === 'NONE') return null;
  return {
    AND: [
      visibleWhere,
      openWhere(now),
      ...(list === 'EVERYTHING'
        ? []
        : [
            {
              OR: [{ type: 'REQUIREMENT' as const }, { wordCount: { gte: minWords } }],
            },
          ]),
    ],
  };
}

/** When what's on a post's page last changed */
const changedAt = (post: { publishedAt: Date | null; editedAt: Date | null }): Date | null =>
  post.editedAt ?? post.publishedAt;

// ── The sitemap ───────────────────────────────────────────────────────

export interface ListedPost {
  slug: string;
  updatedAt: string | null;
  /** Its photos, as its page shows them */
  images: string[];
}

export interface ListedPage {
  items: ListedPost[];
  /** Where the next page starts; null: this was the last one */
  cursor: string | null;
  pagination: { total: number };
}

export const LISTED_PAGE = 500;
const MAX_PHOTOS = 5;

/**
 * A saved post's photos and videos, in order. There can be thousands of
 * posts, so this doesn't check the rest of each one. It only reads what's
 * live: its list of uploads also has the ones in unsaved edits.
 */
function sliderIds(content: Prisma.JsonValue): string[] {
  const media = (content as { media?: unknown } | null)?.media;
  if (!Array.isArray(media)) return [];
  return media.flatMap((item: { id?: unknown } | null) =>
    typeof item?.id === 'string' ? [item.id] : []
  );
}

/** Posts search engines may list, a page at a time, in the order of their ids. */
export async function listedPosts(
  { after, limit }: { after: string | null; limit: number },
  now: Date = new Date()
): Promise<ListedPage> {
  const where = listedWhere(await getSettings(), now);
  if (!where) return { items: [], cursor: null, pagination: { total: 0 } };
  const [total, rows] = await Promise.all([
    prisma.communityPost.count({ where }),
    prisma.communityPost.findMany({
      where: after ? { AND: [where, { id: { gt: after } }] } : where,
      select: { id: true, slug: true, content: true, publishedAt: true, editedAt: true },
      orderBy: { id: 'asc' },
      take: limit,
    }),
  ]);

  const ids = new Map(rows.map((row) => [row.id, sliderIds(row.content)]));
  const all = [...new Set([...ids.values()].flat())];
  const photos =
    all.length > 0
      ? await prisma.communityMedia.findMany({
          where: { id: { in: all }, kind: 'IMAGE', status: 'READY', deleteAfter: null },
        })
      : [];
  const urls = new Map(
    photos.map((photo) => {
      const { url, sizes } = mediaView(photo);
      return [photo.id, sizes.at(-1)?.url ?? url];
    })
  );
  return {
    items: rows.flatMap((row) =>
      row.slug
        ? [
            {
              slug: row.slug,
              updatedAt: changedAt(row)?.toISOString() ?? null,
              images: (ids.get(row.id) ?? [])
                .flatMap((id) => urls.get(id) ?? [])
                .slice(0, MAX_PHOTOS),
            },
          ]
        : []
    ),
    cursor: rows.length === limit ? (rows.at(-1)?.id ?? null) : null,
    pagination: { total },
  };
}

/** When any of them last changed, for the sitemap's index */
export async function listedChangedAt(now: Date = new Date()): Promise<Date | null> {
  const where = listedWhere(await getSettings(), now);
  if (!where) return null;
  const { _max } = await prisma.communityPost.aggregate({
    where,
    _max: { publishedAt: true, editedAt: true },
  });
  const { publishedAt, editedAt } = _max;
  return publishedAt && editedAt && editedAt < publishedAt
    ? publishedAt
    : (editedAt ?? publishedAt);
}

// ── RSS, Atom and JSON ────────────────────────────────────────────────

export interface FeedEntry {
  slug: string;
  title: string;
  /** Its main facts, then the start of its text */
  text: string;
  publisher: string;
  hashtags: string[];
  picture: string | null;
  publishedAt: string;
  updatedAt: string;
}

const ENTRIES = 50;

/** The newest open posts. The page's own rules for showing contact details don't apply here. */
export async function latestEntries(now: Date = new Date()): Promise<FeedEntry[]> {
  const settings = await getSettings();
  if (!settings.page.on) return [];
  const rows = await prisma.communityPost.findMany({
    where: { AND: [visibleWhere, openWhere(now)] },
    select: { ...VIEW_COLUMNS, shareImages: true },
    orderBy: [{ feedAt: 'desc' }, { id: 'desc' }],
    take: ENTRIES,
  });
  const ctx = await viewContext(rows, settings, now);
  return rows.flatMap((row) => {
    const at = row.publishedAt;
    if (!row.slug || !at) return [];
    const safe = maskContent(readContent(row.content));
    const post = publicPost(safe, row, ctx);
    const { title, company, facts } = designOf(post);
    const excerpt = shareWords(post.excerpt);
    const photo = post.media.find((m) => m.kind === 'IMAGE');
    return [
      {
        slug: row.slug,
        title,
        text: [
          [company, ...facts.map((fact) => fact.text)].filter(Boolean).join(' · '),
          excerpt === title ? '' : excerpt,
        ]
          .filter(Boolean)
          .join('. '),
        publisher: post.publisher.name,
        hashtags: hashtagsOf(safe),
        picture:
          (photo && (photo.sizes.at(-1)?.url ?? photo.url)) ??
          shareImageUrls(row.shareImages)?.wide ??
          null,
        publishedAt: at.toISOString(),
        updatedAt: (changedAt(row) ?? at).toISOString(),
      },
    ];
  });
}
