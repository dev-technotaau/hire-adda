import { prisma } from '../config/prisma';
import { redis } from '../config/redis';

/**
 * Cache tags: making cached responses stale by meaning, not by key
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A cached entry puts the current version of each tag it depends on into its
 * key: the search cache depends on `search:jobs`, a job's detail on
 * `job:{id}` or `job-slug:{slug}`, a company page on `company-slug:{slug}`.
 * Bumping a tag is a single INCR; every entry keyed on the old version is
 * then never read again and ages out on its own TTL. Nothing walks Redis —
 * the search cache used to SCAN `es:search:jobs:*` after every applied batch,
 * which would not have kept up with external-job volume (task 0.2, master
 * §6.8).
 *
 * The live search sync (search-sync.ts) bumps the tags of every row it
 * applies, so a change to a job — closing it above all — reaches its cached
 * search results, detail and company pages within seconds (task 0.4).
 *
 * The frontend reads the same versions: its shared Next.js data cache
 * (frontend/cache-handler.cjs) drops a fetch tagged with one of these tags
 * when the version moves, so one bump clears both caches.
 *
 * Tag versions expire a day after their last bump. A version that lapses
 * reads as 0, and its next bump starts from the current time rather than 1,
 * so it can never come back to a version an older entry was stored with (the
 * frontend keeps entries a day).
 */

const TAG_PREFIX = 'cache:tag:';
const TAG_TTL_SECONDS = 24 * 60 * 60;

/** Tags the search caches use, one per searchable kind. */
export const SEARCH_TAGS = {
  jobs: 'search:jobs',
  candidates: 'search:candidates',
  employers: 'search:employers',
} as const;

export const jobTag = (id: string) => `job:${id}`;
export const jobSlugTag = (slug: string) => `job-slug:${slug}`;
export const companySlugTag = (slug: string) => `company-slug:${slug}`;
/** The public plan catalogue and plan pages */
export const PLANS_TAG = 'plans';
/** Curated listings: the mega-menu, the footer and the landing pages they feed */
export const CURATED_TAG = 'curated';
/**
 * The suggestion lists (services/suggestions): every suggest endpoint's
 * answer, bumped by the live sync once an entry's change reaches the index
 * (an admin's approval, rejection, merge or edit; a recount).
 */
export const SUGGESTIONS_TAG = 'suggestions';
/**
 * The community feed (src/community/fresh.ts): every list of its posts, and
 * each post's page. Bumped by every change visitors can see.
 */
export const COMMUNITY_TAG = 'community';
export const communityPostTag = (slug: string) => `community-post:${slug}`;
/** The community feed's settings (src/community/settings.ts) */
export const COMMUNITY_SETTINGS_TAG = 'community-settings';

/**
 * The current versions of `tags`, as one key fragment ("v3.0.12"), or null
 * when Redis can't answer — callers then skip the cache rather than risk
 * serving an entry they can't version.
 */
export async function tagVersions(tags: string[]): Promise<string | null> {
  if (tags.length === 0) return 'v';
  if (redis.status !== 'ready') return null;
  try {
    const values = await redis.mget(...tags.map((t) => TAG_PREFIX + t));
    return `v${values.map((v) => v ?? '0').join('.')}`;
  } catch {
    return null;
  }
}

/** Make every cached entry that depends on any of these tags stale. */
export async function bumpTags(tags: Iterable<string>): Promise<void> {
  const unique = [...new Set(tags)];
  if (unique.length === 0 || redis.status !== 'ready') return;
  const pipeline = redis.pipeline();
  for (const tag of unique) {
    // A lapsed version restarts from now, never from 1 (see above)
    pipeline.set(TAG_PREFIX + tag, String(Date.now()), 'EX', TAG_TTL_SECONDS, 'NX');
    pipeline.incr(TAG_PREFIX + tag);
    pipeline.expire(TAG_PREFIX + tag, TAG_TTL_SECONDS);
  }
  await pipeline.exec().catch(() => {});
}

/** Bump the company pages of these companies (by id), e.g. after their reviews changed. */
export async function bumpCompanyTags(companyIds: Iterable<string>): Promise<void> {
  const ids = [...new Set(companyIds)];
  if (ids.length === 0) return;
  const rows = await prisma.companyProfile
    .findMany({ where: { id: { in: ids } }, select: { slug: true } })
    .catch(() => []);
  await bumpTags(rows.flatMap((r) => (r.slug ? [companySlugTag(r.slug)] : [])));
}
