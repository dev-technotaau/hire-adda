import { env } from '../config/env';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { bumpTags, COMMUNITY_TAG, communityPostTag, tagVersions } from '../services/cache-tags';
import { getSettings, type CommunitySettings } from './settings';

/**
 * Keeping the public pages up to date (PLAN.md 5.9, 7.5, 9).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * After any change visitors can see, `afterVisibleChange()`:
 *   - makes every saved list, and the post's own page, stale at once, in the
 *     API and on the website (services/cache-tags.ts). That includes the
 *     short list of the newest posts, which an open page checks every 20
 *     seconds without touching the database;
 *   - tells IndexNow about a page search engines may list (or may no longer),
 *     in its usual batch. Nothing is sent while the feed is switched off.
 *
 * Call it once the change is committed. It never throws: the change is saved
 * whatever happens here, and every saved copy also expires on its own.
 */

const FRONTEND = (env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in').replace(/\/+$/, '');
const NEWEST_KEY = 'community:newest';
const NEWEST_SECONDS = 600;
/** More new posts than this while a page is open shows as "50+" */
export const NEWEST_LIMIT = 50;

export const communityPostUrl = (slug: string): string => `${FRONTEND}/community/${slug}`;

/** What's needed to know whether a post's page may be listed by search engines */
export interface ListedFields {
  slug: string | null;
  type: string;
  status: string;
  wordCount: number;
  closedAt: Date | null;
  endsAt: Date | null;
  hiddenByReportsAt: Date | null;
}

/** Closed by staff or by its end date (which counts before the hourly job marks it). */
export const isClosed = (
  post: { closedAt: Date | null; endsAt: Date | null },
  now: Date = new Date()
): boolean => post.closedAt !== null || (post.endsAt !== null && post.endsAt <= now);

/** Whether search engines may list a post's page (D8): open, and not near-empty. */
export function listedBySearch(
  post: ListedFields,
  settings: CommunitySettings,
  now: Date = new Date()
): boolean {
  if (!post.slug || post.status !== 'PUBLISHED' || post.hiddenByReportsAt) return false;
  if (isClosed(post, now)) return false;
  if (settings.seo.list === 'EVERYTHING') return true;
  if (settings.seo.list === 'NONE') return false;
  return post.type === 'REQUIREMENT' || post.wordCount >= settings.seo.minWords;
}

export interface VisibleChange {
  slug: string | null;
  /** Whether its page was, and is, one search engines may list */
  listedBefore?: boolean;
  listedAfter?: boolean;
}

export async function afterVisibleChange(changes: VisibleChange[]): Promise<void> {
  if (changes.length === 0) return;
  try {
    const slugs = changes.map((c) => c.slug).filter((s): s is string => Boolean(s));
    await bumpTags([COMMUNITY_TAG, ...slugs.map(communityPostTag)]);

    const settings = await getSettings();
    if (!settings.page.on) return;
    // A page that stops being listed is told as well: it now says noindex, or is gone
    const told = changes.filter((c) => c.slug && (c.listedBefore || c.listedAfter));
    if (told.length > 0) {
      const { queueIndexNow } = await import('../ingest/seo/ramp');
      await queueIndexNow(told.map((c) => communityPostUrl(c.slug as string)));
    }
  } catch (err) {
    logger.warn('Community feed: the pages were not refreshed', {
      posts: changes.length,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * The feed was switched on: search engines hear about the pages published
 * while it was off, and the feed page itself.
 */
export async function afterSwitchedOn(): Promise<void> {
  try {
    const settings = await getSettings();
    if (!settings.page.on) return;
    const posts = await prisma.communityPost.findMany({
      where: { status: 'PUBLISHED', slug: { not: null }, closedAt: null },
      select: {
        slug: true,
        type: true,
        status: true,
        wordCount: true,
        closedAt: true,
        endsAt: true,
        hiddenByReportsAt: true,
      },
      orderBy: { feedAt: 'desc' },
      take: 5_000,
    });
    const listed = posts.filter((p) => listedBySearch(p, settings));
    const { queueIndexNow } = await import('../ingest/seo/ramp');
    await queueIndexNow([
      `${FRONTEND}/community`,
      ...listed.map((p) => communityPostUrl(p.slug as string)),
    ]);
  } catch (err) {
    logger.warn('Community feed: search engines were not told it is on', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** Every saved list (the settings changed). */
export const refreshLists = (): Promise<void> => bumpTags([COMMUNITY_TAG]);

export interface NewestPost {
  id: string;
  /** When it took its place in the feed, in milliseconds */
  at: number;
}

async function readNewest(): Promise<NewestPost[]> {
  const now = new Date();
  const rows = await prisma.communityPost.findMany({
    where: {
      status: 'PUBLISHED',
      slug: { not: null },
      feedAt: { not: null },
      closedAt: null,
      hiddenByReportsAt: null,
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    },
    select: { id: true, feedAt: true },
    orderBy: [{ feedAt: 'desc' }, { id: 'desc' }],
    take: NEWEST_LIMIT + 1,
  });
  return rows.map((r) => ({ id: r.id, at: (r.feedAt as Date).getTime() }));
}

/**
 * The newest open posts, kept in Redis under the lists' tag version: after a
 * change the old list is never read again, even if a slow server saves it late.
 */
export async function newestPosts(): Promise<NewestPost[]> {
  const version = await tagVersions([COMMUNITY_TAG]);
  const key = version ? `${NEWEST_KEY}:${version}` : null;
  if (key) {
    const copy = await redis.get(key).catch(() => null);
    if (copy) return JSON.parse(copy) as NewestPost[];
  }
  const rows = await readNewest();
  if (key) {
    await redis.set(key, JSON.stringify(rows), 'EX', NEWEST_SECONDS).catch(() => null);
  }
  return rows;
}
