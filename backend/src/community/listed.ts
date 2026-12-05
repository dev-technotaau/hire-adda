import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { readContent } from './content';
import { hashtagsOf, headlineOf } from './derive';
import { videoLink, type VideoLink } from './links';
import { vimeoThumbnail } from '../utils/vimeo-thumbnail';
import { mediaView } from './media';
import { publicPost, VIEW_COLUMNS, viewContext } from './public-view';
import { getSettings, type CommunitySettings } from './settings';
import { designOf, shareImageUrls } from './share-images';
import { shareWords } from './share-text';
import { shorten, textOf } from './text';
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

/**
 * A video on a post's page, as a video sitemap lists it (4 Dec 2026): only one
 * with a picture, which Google needs. An upload with a cover, and a YouTube
 * link (YouTube's own picture). The words are the post's, masked.
 */
export interface ListedVideo {
  title: string;
  description: string;
  thumbnail: string;
  /** The file itself (an upload) */
  content: string | null;
  /** A player for it (a YouTube link) */
  player: string | null;
  /** Seconds, when known */
  duration: number | null;
  publishedAt: string | null;
}

export interface ListedPost {
  slug: string;
  updatedAt: string | null;
  /** Its photos, as its page shows them */
  images: string[];
  /** Its videos with a picture */
  videos: ListedVideo[];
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
 * A saved post's photos and videos, in order, with each video's cover. There
 * can be thousands of posts, so this doesn't check the rest of each one. It
 * only reads what's live: its list of uploads also has the ones in unsaved
 * edits.
 */
function sliderItems(content: Prisma.JsonValue): Array<{ id: string; coverId: string | null }> {
  const media = (content as { media?: unknown } | null)?.media;
  if (!Array.isArray(media)) return [];
  return media.flatMap((item: { id?: unknown; coverId?: unknown } | null) =>
    typeof item?.id === 'string'
      ? [{ id: item.id, coverId: typeof item.coverId === 'string' ? item.coverId : null }]
      : []
  );
}

/** Its YouTube or Vimeo link, as saved */
const videoUrlOf = (content: Prisma.JsonValue): string =>
  ((content as { video?: unknown } | null)?.video as string | undefined) ?? '';

/** Google's limits for a video's words in a sitemap */
const VIDEO_TITLE = 100;
const VIDEO_DESCRIPTION = 2000;

const LISTED_COLUMNS = {
  id: true,
  slug: true,
  content: true,
  publishedAt: true,
  editedAt: true,
} as const;

type ListedRow = Prisma.CommunityPostGetPayload<{ select: typeof LISTED_COLUMNS }>;

/** Where the next page starts: the last id, when the page is full */
const cursorOf = (rows: ListedRow[], limit: number): string | null =>
  rows.length === limit ? (rows.at(-1)?.id ?? null) : null;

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
      select: LISTED_COLUMNS,
      orderBy: { id: 'asc' },
      take: limit,
    }),
  ]);
  return { items: await listedItems(rows), cursor: cursorOf(rows, limit), pagination: { total } };
}

/**
 * A page of one sitemap file's posts (4 Dec 2026): the file is a fixed range
 * of post ids (utils/sitemap-buckets.ts), as each of the jobs' files is, so
 * there can be 16 or 256 of them as the posts grow, and a post is in exactly
 * one file of a level whenever each renders. No count: the sitemap reads the
 * total once, from listedPosts, to know how many files there are.
 */
export async function listedPostsInBucket(
  {
    range,
    after,
    limit,
  }: { range: { gte?: string; lt?: string }; after: string | null; limit: number },
  now: Date = new Date()
): Promise<{ items: ListedPost[]; cursor: string | null }> {
  const where = listedWhere(await getSettings(), now);
  if (!where) return { items: [], cursor: null };
  const rows = await prisma.communityPost.findMany({
    where: { AND: [where, { id: { ...range, ...(after ? { gt: after } : {}) } }] },
    select: LISTED_COLUMNS,
    orderBy: { id: 'asc' },
    take: limit,
  });
  return { items: await listedItems(rows), cursor: cursorOf(rows, limit) };
}

/** Rows as the sitemap lists them, each with the photos and videos its page shows */
async function listedItems(rows: ListedRow[]): Promise<ListedPost[]> {
  const items = new Map(rows.map((row) => [row.id, sliderItems(row.content)]));
  const all = [
    ...new Set([...items.values()].flat().flatMap((i) => (i.coverId ? [i.id, i.coverId] : [i.id]))),
  ];
  // Photos, videos, and videos' covers (PICTURE)
  const media =
    all.length > 0
      ? await prisma.communityMedia.findMany({
          where: {
            id: { in: all },
            kind: { in: ['IMAGE', 'PICTURE', 'VIDEO'] },
            status: 'READY',
            deleteAfter: null,
          },
        })
      : [];
  const rowsById = new Map(media.map((m) => [m.id, m]));
  /** A picture's largest copy */
  const pictureUrl = (id: string | null, kind: 'IMAGE' | 'PICTURE'): string | null => {
    const row = id ? rowsById.get(id) : undefined;
    if (row?.kind !== kind) return null;
    const { url, sizes } = mediaView(row);
    return sizes.at(-1)?.url ?? url;
  };
  const listed = await Promise.all(
    rows.map(async (row) => {
      if (!row.slug) return null;
      const uploads = (items.get(row.id) ?? []).flatMap((i) => {
        const file = rowsById.get(i.id);
        const thumbnail = pictureUrl(i.coverId, 'PICTURE');
        return file?.kind === 'VIDEO' && thumbnail ? [{ id: i.id, file, thumbnail }] : [];
      });
      return {
        slug: row.slug,
        updatedAt: changedAt(row)?.toISOString() ?? null,
        images: (items.get(row.id) ?? [])
          .flatMap((i) => pictureUrl(i.id, 'IMAGE') ?? [])
          .slice(0, MAX_PHOTOS),
        videos: await listedVideos(row, uploads),
      };
    })
  );
  return listed.filter((post): post is ListedPost => post !== null);
}

/**
 * A post's videos with a picture, for the video sitemap (4 Dec 2026): its
 * uploads with a cover (`uploads`), then its YouTube or Vimeo link (Vimeo's
 * picture asked of Vimeo: utils/vimeo-thumbnail.ts). Its words are read only
 * for a post that has one, from its content with contact details masked
 * (maskContent), as everything machines read is: its caption, else its
 * headline; and the start of its text.
 */
async function listedVideos(
  row: ListedRow,
  uploads: Array<{
    id: string;
    file: Parameters<typeof mediaView>[0];
    thumbnail: string;
  }>
): Promise<ListedVideo[]> {
  const link = videoLink(videoUrlOf(row.content));
  const linked = link ? await linkedVideo(link) : null;
  if (uploads.length === 0 && !linked) return [];
  const safe = maskContent(readContent(row.content));
  const title = headlineOf(safe);
  const description = shorten(textOf(safe.body), VIDEO_DESCRIPTION) || title;
  const publishedAt = row.publishedAt?.toISOString() ?? null;
  const words = new Map(safe.media.map((m) => [m.id, m.caption || m.alt]));
  return [
    ...uploads.flatMap(({ id, file, thumbnail }) => {
      const { url, durationMs } = mediaView(file);
      if (!url) return [];
      return [
        {
          title: shorten(words.get(id) || title, VIDEO_TITLE),
          description,
          thumbnail,
          content: url,
          player: null,
          duration: durationMs ? Math.max(1, Math.round(durationMs / 1000)) : null,
          publishedAt,
        },
      ];
    }),
    ...(linked
      ? [
          {
            title: shorten(title, VIDEO_TITLE),
            description,
            thumbnail: linked.thumbnail,
            content: null,
            player: linked.player,
            duration: null,
            publishedAt,
          },
        ]
      : []),
  ];
}

/**
 * A YouTube or Vimeo link's picture and player, as the post's page embeds
 * it, or null without a picture (a Vimeo video Vimeo has none for).
 */
async function linkedVideo(link: VideoLink): Promise<{ thumbnail: string; player: string } | null> {
  if (link.kind === 'youtube') {
    return {
      thumbnail: `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg`,
      player: `https://www.youtube-nocookie.com/embed/${link.id}`,
    };
  }
  const thumbnail = await vimeoThumbnail(link.id, link.hash);
  return thumbnail
    ? {
        thumbnail,
        player: `https://player.vimeo.com/video/${link.id}${link.hash ? `?h=${link.hash}` : ''}`,
      }
    : null;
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
