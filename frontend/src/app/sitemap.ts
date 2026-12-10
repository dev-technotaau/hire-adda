import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { MetadataRoute } from 'next';
import { PHASE_PRODUCTION_BUILD } from 'next/constants';
import { unstable_rethrow } from 'next/navigation';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in';

/**
 * The release's date: the deployed commit's (lib/sitemap-shards.ts
 * getDeployStamp, NEXT_PUBLIC_SITE_LAST_MODIFIED from cd.yml). Used as the
 * fallback when no git or filesystem history is available for a page, which is
 * every page in the production image (no `.git`, no `src/`). It was this
 * process's start until 10 Dec 2026, so each pod dated the static file's 41
 * pages by its own start and every restart moved them; now every pod of a
 * release gives them the same date, and the file's content only changes when
 * it does (lib/sitemap-file-dates.ts).
 */
const LAST_BUILD = new Date(getDeployStamp());

/**
 * Per-page lastModified resolution order:
 *   1. Git commit timestamp — `git log -1 --format=%cI <file>` gives real
 *      content-change history. Works during CI builds that check out the
 *      full repo; may fail in stripped Docker images (no `.git`).
 *   2. Filesystem mtime — `statSync(file).mtime`. Useful in dev; not
 *      reliable under Docker COPY which resets mtimes at build time.
 *   3. Build timestamp — `LAST_BUILD`. Last-resort fallback when neither
 *      of the above is available.
 *
 * Results are memoised — each page file is probed once per process.
 */
const lastModCache = new Map<string, Date>();

function getPageLastModified(pageFile: string): Date {
  const cached = lastModCache.get(pageFile);
  if (cached) return cached;

  const absPath = path.join(process.cwd(), pageFile);

  // Try git first — real content-change history.
  try {
    const iso = execSync(`git log -1 --format=%cI -- "${absPath}"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (iso) {
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        lastModCache.set(pageFile, d);
        return d;
      }
    }
  } catch {
    // git not available (stripped Docker image, non-git checkout) — fall through.
  }

  // Fallback: filesystem mtime.
  try {
    const stat = statSync(absPath);
    lastModCache.set(pageFile, stat.mtime);
    return stat.mtime;
  } catch {
    // File not found (shouldn't happen for declared entries) — fall through.
  }

  lastModCache.set(pageFile, LAST_BUILD);
  return LAST_BUILD;
}

/**
 * Supported languages for hreflang alternates.
 *
 * Currently single-language (en-IN) — no content is translated yet. The
 * `x-default` entry is the fallback Google uses when no locale matches,
 * and is pointed at the canonical English URL.
 *
 * When additional locales ship (e.g. hi-IN, ta-IN), add them here and
 * they'll automatically appear as `<xhtml:link rel="alternate">` on every
 * sitemap entry.
 */
const LANGUAGES: Record<string, string> = {
  'en-IN': BASE_URL,
  'x-default': BASE_URL,
};

type ChangeFreq = NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;

interface SitemapEntry {
  path: string;
  /** Source file used to derive content-specific lastModified (relative to cwd). */
  source: string;
  changeFrequency: ChangeFreq;
  priority: number;
  /** Image URL(s) for image sitemaps — surfaces page imagery in Google Images. */
  images?: string[];
  /** Explicit override — skips the git/fs lookup entirely. */
  lastModified?: Date;
}

/**
 * All pages registered here are public, indexable, and contain non-transient
 * content. Authenticated pages, transient endpoints (share target, offline
 * fallback), and planned-but-not-yet-launched pages (public jobs, public
 * companies) are intentionally excluded to preserve crawl trust — a sitemap
 * pointing to 404s erodes it.
 *
 * `source` points at the Next.js page file so `lastModified` reflects when
 * the content (not the deploy) was last changed. Edit `src/app/privacy/page.tsx`
 * and only that entry's timestamp bumps; other pages keep their old dates.
 */
const STATIC_ENTRIES: SitemapEntry[] = [
  // Core marketing pages
  {
    path: '/',
    source: 'src/app/page.tsx',
    changeFrequency: 'daily',
    priority: 1.0,
    images: ['/images/og-home.jpg', '/icons/logo.png'],
  },
  // Public job board + company directory — top-level listing pages.
  // These are SEPARATE from the dynamic /sitemap/2..K shards (which
  // hold individual /jobs/{slug} + /companies/{slug} URLs). The
  // listing-page index is high priority because it's the primary
  // entry surface for "jobs in india" / "companies hiring" queries.
  {
    path: '/jobs',
    source: 'src/app/jobs/page.tsx',
    changeFrequency: 'daily',
    priority: 0.9,
    images: ['/images/og-home.jpg'],
  },
  {
    path: '/companies',
    source: 'src/app/companies/page.tsx',
    changeFrequency: 'daily',
    priority: 0.9,
    images: ['/images/og-home.jpg'],
  },
  // Standalone review-write entry — open form, no company prefill.
  {
    path: '/reviews/write',
    source: 'src/app/reviews/write/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },
  { path: '/about', source: 'src/app/about/page.tsx', changeFrequency: 'monthly', priority: 0.8 },
  {
    path: '/contact',
    source: 'src/app/contact/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.7,
  },
  {
    path: '/hiring-enquiry',
    source: 'src/app/hiring-enquiry/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.6,
  },
  { path: '/help', source: 'src/app/help/page.tsx', changeFrequency: 'weekly', priority: 0.7 },

  // Employer-facing pages: sending jobs as a feed or through the push API,
  // and how HireAddaBot reads careers pages (with its opt-out).
  {
    path: '/employers/feeds',
    source: 'src/app/employers/feeds/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },
  { path: '/bot', source: 'src/app/bot/page.tsx', changeFrequency: 'monthly', priority: 0.4 },
  // For developers: webhooks and the integrations API (11 Nov 2026)
  {
    path: '/developers',
    source: 'src/app/developers/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.4,
  },
  {
    path: '/developers/webhooks',
    source: 'src/app/developers/webhooks/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },
  {
    path: '/developers/api',
    source: 'src/app/developers/api/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },
  // Search, Markdown and MCP for AI agents (8 Dec 2026; MCP 9 Dec)
  {
    path: '/developers/agents',
    source: 'src/app/developers/agents/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },

  // No sign-in or register pages: they tell search engines not to index them,
  // and a sitemap shouldn't list a page it asks to have skipped.

  // Human-readable site map page. URL is `/site-map` (dashed) — undashed
  // would collide with the `sitemap.xml` metadata file.
  {
    path: '/site-map',
    source: 'src/app/site-map/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },

  // Pricing pages — high priority, business-critical landing surfaces.
  // The audience-split pages (/pricing/employer, /pricing/candidate) are
  // ranked alongside the catch-all so each gets full SEO coverage.
  {
    path: '/pricing',
    source: 'src/app/pricing/page.tsx',
    changeFrequency: 'weekly',
    priority: 0.8,
  },
  {
    path: '/pricing/employer',
    source: 'src/app/pricing/employer/page.tsx',
    changeFrequency: 'weekly',
    priority: 0.8,
  },
  {
    path: '/pricing/candidate',
    source: 'src/app/pricing/candidate/page.tsx',
    changeFrequency: 'weekly',
    priority: 0.8,
  },

  // Per-plan detail pages (/pricing/{slug}) come from the plan catalogue:
  // see planEntries() below.

  // Enterprise "Contact Sales" quote form — public lead-capture surface
  // sits under /billing/* (which is otherwise crawler-disallowed). The
  // explicit `Allow: /billing/quote` exception in robots.txt opens just
  // this single URL while keeping the rest of the billing dashboard
  // private. Priority matched to /contact since both are conversion
  // surfaces for high-intent enterprise visitors.
  {
    path: '/billing/quote',
    source: 'src/app/billing/quote/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.7,
  },
  // The Assisted Hiring quote (27 Nov 2026): priced per employer, so its
  // form is the way in (the same robots exception covers it)
  {
    path: '/billing/quote/assisted-hiring',
    source: 'src/app/billing/quote/assisted-hiring/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.7,
  },

  // Public vendor directory — lists employers who hold the VENDOR_CONNECT
  // plan (vendor is an employer capability, not a separate role). The index
  // page lives here; individual /vendors/[slug] profile pages are emitted
  // by the dynamic vendors shard below.
  {
    path: '/vendors',
    // The directory's content (page.tsx only wraps it with its JSON-LD)
    source: 'src/app/vendors/VendorsDirectory.tsx',
    changeFrequency: 'weekly',
    priority: 0.7,
  },

  // How to spot a fake job, report a post, get details removed, and the
  // rules for reviews (the community feed itself: communityEntries below)
  {
    path: '/community-guidelines',
    source: 'src/app/community-guidelines/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.4,
  },

  // Legal & Docs: the hub that lists every policy and docs page below
  {
    path: '/legal',
    source: 'src/app/legal/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.5,
  },
  // Legal / policy pages — required for compliance + app store approval
  {
    path: '/privacy',
    source: 'src/app/privacy/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  { path: '/terms', source: 'src/app/terms/page.tsx', changeFrequency: 'yearly', priority: 0.3 },
  {
    path: '/cookie-policy',
    source: 'src/app/cookie-policy/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  {
    path: '/refund-policy',
    source: 'src/app/refund-policy/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  {
    path: '/accessibility',
    source: 'src/app/accessibility/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  {
    path: '/disclaimer',
    source: 'src/app/disclaimer/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  // Security and the vulnerability disclosure policy (security.txt's Policy)
  {
    path: '/security',
    source: 'src/app/security/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  // How the site is hosted and what it does to use less energy (carbon.txt's disclosure)
  {
    path: '/sustainability',
    source: 'src/app/sustainability/page.tsx',
    changeFrequency: 'yearly',
    priority: 0.3,
  },
];

/**
 * Sitemap shards.
 *
 * Next.js's `generateSitemaps` returns a list of shard identifiers, and the
 * default `sitemap()` function is invoked once per shard. For each shard a
 * separate `/sitemap/{id}.xml` is generated, and Next.js auto-creates the
 * top-level `/sitemap.xml` index that references them.
 *
 * Today we have one shard (`static`) for the 13 marketing/legal/auth pages.
 * When dynamic content ships, add further shards:
 *
 *   - `jobs-0`, `jobs-1`, … (50k URLs per shard — the sitemap spec limit)
 *   - `companies-0`, `companies-1`, …
 *
 * Each dynamic shard pulls its IDs + updatedAt from the backend, honouring
 * the per-entry `lastModified` for granular freshness signals (instead of
 * a blanket build-time stamp).
 *
 * @see https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap#generating-multiple-sitemaps
 * @see https://www.sitemaps.org/protocol.html
 */
/**
 * Sitemap-shard map.
 *
 *   0       = static (marketing/legal/auth/pricing/site-map)
 *   1       = curated landings (cities, categories, departments,
 *             qualifications, collections — both job-side and company-side),
 *             the job city pages for every city open jobs are in, and the
 *             company city and industry pages, in one file while there are
 *             up to 10,000 (4 Dec 2026; so are 6, 7 and 8)
 *   2       = jobs, in one file while there are up to 10,000
 *   3       = companies, the same
 *   4       = combinations, the same: the landing catalogue's roles, roles ×
 *             places, roles × experience, experience and companies
 *             (lib/job-landings.ts)
 *   6       = popular searches: every page people searched (SearchHistory),
 *             each once (4 Dec 2026; the top 5,000 searches before)
 *   7       = company-reviews (each listed company's reviews and write-a-review pages)
 *   8       = vendors (per-vendor public profile pages)
 *   9       = help-articles (per-article URLs under /help/{slug})
 *   10      = news-articles (Google News sitemap candidate)
 *   11      = community posts search engines may list, in one file while
 *             there are up to 10,000, and none while there are none
 *   1000+n … 8000+n = jobs, companies, combinations, community posts,
 *             curated pages and places, popular searches, company reviews,
 *             vendors (1000, 2000 … 8000) in 16 files
 *   1100+n … 8100+n = the same in 256 files
 *   10000+n … 80000+n = the same in 4,096 files, past 2,304,000
 *             (4 Dec 2026)
 *
 * Past 10,000 a list is split by key, not by position (6 Nov 2026): a job, a
 * company or a community post (4 Dec 2026) by its id, a landing page by a hash
 * of its address, so a page is in exactly one file however the list changes
 * between the files' renders.
 * Each file is read a page at a time after the last page's key. The files
 * that aren't split keep the spec's cap (SITEMAP_MAX_URLS).
 *
 * Constants, shard counters, and ID arithmetic live in
 * `@/lib/sitemap-shards` so this file and `app/sitemap-index.xml/route.ts`
 * share a single source of truth — adding a new shard there propagates
 * to both consumers without code-level drift.
 */
import {
  COMBINATION_KINDS,
  HELP_FILE_ID,
  NEWS_ARTICLES_FILE_ID,
  PLACE_KINDS,
  SITEMAP_MAX_URLS,
  STATIC_FILE_ID,
  fileOf,
  getDeployStamp,
  getServableIds,
  noteSitemapFile,
  type SplitFile,
  type SplitLevel,
} from '@/lib/sitemap-shards';
import { COMMUNITY_SETTINGS_TAG, COMMUNITY_TAG } from '@/lib/cache-tags';
import { parseJobSearchSlug, presetFromSlug } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { nameToAddress } from '@/lib/company-landing-names';
// A curated listing's page, as this sitemap lists it: shared with the search
// for AI agents (lib/agent/search), so it offers the same addresses
import { curatedSlugToPath } from '@/lib/site-pages';
// A vendor place page's address (shared with /site-map and the vendor pages' links)
import { vendorPlaceSlug } from '@/lib/site-lists';
import { fetchOnceMore } from '@/lib/fetch-once-more';
import { fetchLandingFeed, fetchLandingFile, type JobLanding } from '@/lib/job-landings';
import { serverRenderHeaders } from '@/lib/server-api';
import { fetchCuratedCounts } from '@/services/curated.service';

/** Landing presets per counts request (the API's JSON bodies are small). */
const LANDING_COUNT_BATCH = 40;
/** Curated company pages per counts request: the API's limit. */
const COMPANY_COUNT_BATCH = 30;
/** Rows per request to a sitemap feed: the API's limit. */
const SITEMAP_FEED_PAGE = 2_000;

/**
 * A list a sitemap file is made from couldn't be read. Thrown rather than
 * writing the file with what was read: Next.js then keeps serving the file's
 * last good copy (a failed revalidation leaves the cached one in place), where
 * an empty or partial file would replace it and tell search engines its pages
 * went. A file never rendered yet answers 500 until the list can be read, and a
 * crawler asks again later. Not exported: Next.js re-exports this file's named
 * exports from the sitemap route it generates.
 */
class SitemapFeedError extends Error {
  constructor(what: string, cause?: unknown) {
    super(`Sitemap list unreadable: ${what}`, cause === undefined ? undefined : { cause });
    this.name = 'SitemapFeedError';
  }
}

/**
 * A sitemap list's JSON body. With `missingOk`, null when it answers 404: a list
 * the backend doesn't have yet (help and news articles), which is simply empty.
 * Any other failure throws SitemapFeedError; a connection that fails before any
 * answer is tried once more first (fetchOnceMore).
 */
async function readFeed<T>(
  url: string,
  init: RequestInit,
  { missingOk = false }: { missingOk?: boolean } = {},
): Promise<T | null> {
  let res: Response;
  try {
    res = await fetchOnceMore(url, init);
  } catch (err) {
    // Next.js's own signals (a render going dynamic) aren't failures to report.
    unstable_rethrow(err);
    throw new SitemapFeedError(url, err);
  }
  if (res.status === 404 && missingOk) return null;
  if (!res.ok) throw new SitemapFeedError(`${url} answered ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch (err) {
    throw new SitemapFeedError(`${url} sent no JSON`, err);
  }
}

/**
 * The curated listing behind a company landing URL, or null for any other URL.
 * The inverse of `curatedSlugToPath`.
 */
function companyListingSlug(pathname: string): string | null {
  const category = /^\/companies\/category\/([^/]+)$/.exec(pathname);
  if (category) return `companies-${category[1]}`;
  const collection = /^\/companies\/collection\/([^/]+)$/.exec(pathname);
  return collection ? collection[1] : null;
}

/**
 * Drop the landing pages search engines are told to skip (`landingWorthIndexing`:
 * thin, or nearly everything under another name): a sitemap shouldn't list them.
 * Other URLs pass through, and so does any landing whose count couldn't be read
 * (never drop a page on an error).
 */
async function withoutThinLandings(items: ShardItem[]): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const jobLandings: Array<{ index: number; preset: Record<string, string> }> = [];
  const companyLandings: Array<{ index: number; slug: string }> = [];
  items.forEach((item, index) => {
    const pathname = item.url.replace(BASE_URL, '').split('?')[0];
    const companySlug = companyListingSlug(pathname);
    if (companySlug) {
      companyLandings.push({ index, slug: companySlug });
      return;
    }
    if (!pathname.startsWith('/jobs/')) return;
    const match = parseJobSearchSlug(pathname.slice('/jobs/'.length).split('/').filter(Boolean));
    if (match.kind === 'detail' || match.kind === 'unknown') return;
    jobLandings.push({ index, preset: presetFromSlug(match) });
  });
  if (jobLandings.length === 0 && companyLandings.length === 0) return items;

  const skipped = new Set<number>();
  for (let start = 0; start < jobLandings.length; start += LANDING_COUNT_BATCH) {
    const batch = jobLandings.slice(start, start + LANDING_COUNT_BATCH);
    try {
      const res = await fetch(`${apiBase}/public/jobs/landing-counts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...serverRenderHeaders() },
        // The empty preset first: every job, to compare each page with.
        body: JSON.stringify({ presets: [{}, ...batch.map((l) => l.preset)] }),
        // Kept as long as the file itself (a POST is cached by its body). It
        // was `no-store`, which made each file reading it render afresh on
        // every request, never cached: the curated file, the popular one, and
        // whichever the build saw on the fallback (the combinations, 21 MB in
        // about 15 s each time).
        next: { revalidate: 600 },
      });
      if (!res.ok) continue;
      const [everyJob = null, ...counts]: Array<number | null> =
        (await res.json())?.data?.counts ?? [];
      batch.forEach((landing, i) => {
        const count = counts[i] ?? null;
        if (!landingWorthIndexing(count, everyJob)) skipped.add(landing.index);
      });
    } catch (err) {
      unstable_rethrow(err);
      /* counts unavailable for this batch: keep its pages */
    }
  }
  for (let start = 0; start < companyLandings.length; start += COMPANY_COUNT_BATCH) {
    const batch = companyLandings.slice(start, start + COMPANY_COUNT_BATCH);
    const { counts, allCompanies } = await fetchCuratedCounts(batch.map((l) => l.slug));
    for (const landing of batch) {
      if (!landingWorthIndexing(counts[landing.slug] ?? null, allCompanies)) {
        skipped.add(landing.index);
      }
    }
  }
  return skipped.size === 0 ? items : items.filter((_, index) => !skipped.has(index));
}

/**
 * The sitemap files, by id. Next.js calls this per request too (its sitemap
 * route answers 404 for an id not listed), so the list is always today's.
 *
 * Empty while `next build` runs (owner decision, 5 Nov 2026): no file is
 * rendered into the image. The build can read none of the lists (no backend,
 * no server-render secret), so a file rendered there was empty (jobs,
 * companies) or the curated fallback (combinations), and a pod served that
 * copy to the first crawler after every start: Bingbot got an empty jobs file
 * 3 times in 8 over 3 days. The build's file numbers were its own, too, so a
 * shifted file was served as another one. Unlisted at build, each file is
 * rendered on its first request and then cached for 10 minutes like any page.
 */
export async function generateSitemaps() {
  if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return [];
  // Every file this pod serves, which Next.js checks a requested number
  // against: the listed ones and the split files at the levels around them
  // (lib/sitemap-shards.ts getServableIds), so a number another pod's index
  // lists is served here too.
  const ids = await getServableIds();
  return ids.map((id) => ({ id }));
}

interface ShardItem {
  url: string;
  lastModified?: Date;
  changeFrequency: ChangeFreq;
  priority: number;
  /**
   * Optional image URLs surfaced via the sitemap-image namespace
   * (`<image:image>` per Google's image sitemap spec). Next.js's
   * `MetadataRoute.Sitemap` `images` field serialises these directly.
   * Drives Google Images / Bing visual-search discovery for company
   * logos, job-posting thumbnails, etc.
   */
  images?: string[];
  /** Videos on the page with a picture, for the video sitemap (4 Dec 2026) */
  videos?: ShardVideo[];
}

/**
 * A video on a page, as a video sitemap lists it: its words, its picture, and
 * the file or a player for it (one of the two is required).
 */
interface ShardVideo {
  title: string;
  description: string;
  thumbnail: string;
  /** The video file */
  content?: string | null;
  /** A player for it (an embed address) */
  player?: string | null;
  /** Seconds */
  duration?: number | null;
  publishedAt?: string | null;
}

/**
 * Text for the sitemap's XML. Next.js writes sitemap entries as they are, so a
 * "&" or "<" in an address or a video's title would break the whole file.
 */
function xmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Google's limits: a title to 100 characters, a description to 2,048, 1 second to 8 hours */
function sitemapVideo(
  video: ShardVideo,
): NonNullable<MetadataRoute.Sitemap[number]['videos']>[number] | null {
  const title = video.title.trim().slice(0, 100);
  const description = video.description.trim().slice(0, 2048) || title;
  if (!title || !video.thumbnail || (!video.content && !video.player)) return null;
  const seconds =
    video.duration && video.duration >= 1 ? Math.min(Math.round(video.duration), 28_800) : null;
  return {
    title: xmlText(title),
    description: xmlText(description),
    thumbnail_loc: xmlText(video.thumbnail),
    ...(video.content ? { content_loc: xmlText(video.content) } : {}),
    ...(video.player ? { player_loc: xmlText(video.player) } : {}),
    ...(seconds ? { duration: seconds } : {}),
    ...(video.publishedAt ? { publication_date: video.publishedAt } : {}),
  };
}

/** One entry per address: the first one read wins (curated pages come first). */
function uniqueByUrl(items: ShardItem[]): ShardItem[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.url) && Boolean(seen.add(item.url)));
}

/**
 * The split file of a level an address is in (4 Dec 2026): the first `level`
 * hex digits of the MD5 of its path, as the backend splits the landing
 * catalogue (utils/sitemap-buckets.ts hashBucket). So a page two lists have
 * (a curated city page and the catalogue's) is in the same file, listed once.
 */
function addressBucket(url: string, level: SplitLevel): number {
  if (level === 0) return 0;
  const path = url.startsWith(BASE_URL) ? url.slice(BASE_URL.length) : url;
  return parseInt(createHash('md5').update(path).digest('hex').slice(0, level), 16);
}

/** Whether an address is in a split file */
const inFile =
  (file: SplitFile) =>
  (item: ShardItem): boolean =>
    addressBucket(item.url, file.level) === file.bucket;

/**
 * The curated landing pages, and the addresses of the curated pages that show
 * another page's jobs (`elsewhere`), which no other list may add back.
 */
async function fetchCuratedSitemapItems(): Promise<{ items: ShardItem[]; elsewhere: Set<string> }> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  const elsewhere = new Set<string>();
  type CuratedRow = {
    slug: string;
    type: string;
    updatedAt: string;
    filterPreset?: { canonical?: unknown };
  };
  // Unreadable, the file keeps its last good copy (SitemapFeedError).
  const menu = await readFeed<{ data?: Record<string, CuratedRow[]> }>(
    `${apiBase}/public/curated/menu`,
    { next: { revalidate: 600 } },
  );
  const grouped: Record<string, CuratedRow[]> = menu?.data ?? {};
  // The menu leaves these two types out, and they have pages of their own.
  const others = await Promise.all(
    ['JOB_COLLECTION', 'JOB_DEPARTMENT'].map(async (type): Promise<CuratedRow[]> => {
      const list = await readFeed<{ data?: { items?: CuratedRow[] } }>(
        `${apiBase}/public/curated/${type}?limit=100`,
        { next: { revalidate: 600 } },
      );
      return list?.data?.items ?? [];
    }),
  );
  const all = [...Object.values(grouped), ...others].flat();
  for (const item of all) {
    const path = curatedSlugToPath(item.slug, item.type);
    // It shows another page's jobs, and tells search engines to credit that page.
    if (item.filterPreset?.canonical) {
      if (path) elsewhere.add(`${BASE_URL}${path}`);
      continue;
    }
    if (path) {
      items.push({
        url: `${BASE_URL}${path}`,
        lastModified: item.updatedAt ? new Date(item.updatedAt) : undefined,
        changeFrequency: 'weekly',
        priority: 0.6,
      });
    }
  }
  return { items, elsewhere };
}

/**
 * A curated file (one, 1; or 16, 256 or 4,096 from 5000, 4 Dec 2026): the
 * curated landing pages, the catalogue's place pages (city or town, district,
 * state) and the company place and industry pages whose addresses fall in it,
 * by a hash of each, as the catalogue splits its places. A city with a curated
 * page is listed once, as that page (both are in the same file); one whose
 * curated page credits another page isn't listed at all.
 */
async function fetchCuratedShard(file: SplitFile): Promise<ShardItem[]> {
  const mine = inFile(file);
  const [curated, places, companyLandings] = await Promise.all([
    fetchCuratedSitemapItems(),
    landingFileItems(PLACE_KINDS, file),
    fetchCompanyLandingItems(),
  ]);
  const landings = await withoutThinLandings(curated.items.filter(mine));
  // From a backend that doesn't split the catalogue, the one file reads them whole
  const placePages = places ?? (await jobLandingItems(PLACE_KINDS));
  return uniqueByUrl([
    ...landings,
    ...placePages.filter((place) => !curated.elsewhere.has(place.url)),
    ...companyLandings.filter(mine),
  ]);
}

/** Sitemap priority by kind of landing page, as the old role-by-city list had it. */
const LANDING_PRIORITY: Record<JobLanding['kind'], number> = {
  city: 0.6,
  district: 0.6,
  state: 0.6,
  role: 0.6,
  'role-city': 0.55,
  company: 0.55,
  'role-experience': 0.5,
  experience: 0.5,
};

/**
 * Job landing pages from the backend's catalogue (lib/job-landings.ts): a page
 * for every place open jobs are in (city or town, district, state), a role
 * page for every role job titles name, every role and every level of
 * experience in every place, and every company's jobs. Each was counted by
 * the search its page shows, so they skip `withoutThinLandings`. The whole
 * list, in one file, up to the spec's cap: the places and the combinations
 * from a backend that doesn't split the catalogue yet (a rollout).
 */
async function jobLandingItems(kinds: ReadonlyArray<JobLanding['kind']>): Promise<ShardItem[]> {
  const items: ShardItem[] = [];
  for (let offset = 0; offset < SITEMAP_MAX_URLS; offset += SITEMAP_FEED_PAGE) {
    const page = await fetchLandingFeed({
      kinds,
      offset,
      limit: Math.min(SITEMAP_FEED_PAGE, SITEMAP_MAX_URLS - offset),
    });
    // Unreadable (null; an empty catalogue is a page with none): the file keeps
    // its last good copy rather than listing part of the catalogue.
    if (!page) throw new SitemapFeedError(`the landing catalogue at ${offset}`);
    for (const landing of page.landings) {
      items.push({
        url: `${BASE_URL}${landing.path}`,
        changeFrequency: 'weekly',
        priority: LANDING_PRIORITY[landing.kind],
      });
    }
    if (offset + page.landings.length >= page.total || page.landings.length === 0) break;
  }
  return items;
}

interface CompanyLandingsFeed {
  cities: Array<{ name: string; count: number }>;
  industries: Array<{ name: string; count: number }>;
  /** Districts ("Pune District") and states */
  regions?: Array<{ name: string; count: number }>;
  industryPlaces?: Array<{ industry: string; place: string; count: number }>;
  listingPlaces?: Array<{ slug: string; type: string; place: string; count: number }>;
}

/**
 * The company pages worth a search engine's time: by city, district and
 * state, by industry, and each industry, category and collection in each place.
 * Each name at the address its page looks it up by (nameToAddress): a name with
 * punctuation ("Oil & Energy", "Bhubaneswar, Odisha") used to be left out, as
 * its page couldn't find it (19 Nov 2026: 78 pages).
 */
async function fetchCompanyLandingItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  // Unreadable, the file keeps its last good copy (SitemapFeedError).
  const body = await readFeed<{ data?: CompanyLandingsFeed }>(
    `${apiBase}/public/sitemap/company-landings`,
    { headers: serverRenderHeaders(), next: { revalidate: 600 } },
  );
  const data: CompanyLandingsFeed = body?.data ?? { cities: [], industries: [] };
  const page = (path: string | null, count: number, priority: number): ShardItem[] =>
    path && landingWorthIndexing(count, null)
      ? [{ url: `${BASE_URL}${path}`, changeFrequency: 'weekly', priority }]
      : [];
  const under = (base: string, name: string) => {
    const address = nameToAddress(name);
    return address ? `${base}/${address}` : null;
  };
  return [
    ...[...(data.cities ?? []), ...(data.regions ?? [])].flatMap(({ name, count }) =>
      page(under('/companies/in', name), count, 0.55),
    ),
    ...(data.industries ?? []).flatMap(({ name, count }) =>
      page(under('/companies/industry', name), count, 0.55),
    ),
    ...(data.industryPlaces ?? []).flatMap(({ industry, place, count }) => {
      const base = under('/companies/industry', industry);
      return page(base && under(`${base}/in`, place), count, 0.5);
    }),
    ...(data.listingPlaces ?? []).flatMap(({ slug, type, place, count }) => {
      const base = curatedSlugToPath(slug, type);
      return page(base && under(`${base}/in`, place), count, 0.5);
    }),
  ];
}

/**
 * A whole sitemap feed by offset, a page at a time, up to the spec's cap: one
 * file's list from a backend that doesn't split files yet (a rollout). Not the
 * listing search: that treats a caller without the server-render headers as a
 * guest, which stopped these sitemaps at 30 of thousands. A page that can't be
 * read throws (SitemapFeedError): the file keeps its last good copy rather
 * than listing what was read before the failure, or nothing. The build never
 * reads these (generateSitemaps lists no file while `next build` runs).
 */
async function sitemapFeedRows<T>(feed: 'jobs' | 'companies'): Promise<T[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const rows: T[] = [];
  while (rows.length < SITEMAP_MAX_URLS) {
    const limit = Math.min(SITEMAP_FEED_PAGE, SITEMAP_MAX_URLS - rows.length);
    const body = await readFeed<{ data?: { items?: T[] } }>(
      `${apiBase}/public/sitemap/${feed}?offset=${rows.length}&limit=${limit}`,
      { headers: serverRenderHeaders(), next: { revalidate: 600 } },
    );
    const page: T[] = body?.data?.items ?? [];
    rows.push(...page);
    if (page.length < limit) break;
  }
  return rows;
}

/**
 * The sitemap feeds that split their files by key: by id, and the popular
 * searches by a hash of their page's address (4 Dec 2026)
 */
type IdFeed = 'jobs' | 'companies' | 'company-reviews' | 'vendors' | 'popular-searches';

/**
 * One split file's rows from a sitemap feed (6 Nov 2026): the jobs, companies,
 * companies with review pages or vendors (4 Dec 2026) whose ids fall in the
 * file's range, or the popular search pages whose addresses' hashes do (4 Dec
 * 2026), a page at a time after the last page's last key, so a list changing
 * while the file renders can't move a row past a page. The backend names the
 * file it read; one that doesn't, or has no such feed (a rollout's older
 * backend), can still give a one-file list whole (`whole`), and a split file
 * then keeps its last good copy.
 */
async function sitemapFileRows<T>(
  feed: IdFeed,
  file: SplitFile,
  whole: () => Promise<T[]>,
): Promise<T[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const rows: T[] = [];
  let after: string | null = null;
  for (;;) {
    const qs: URLSearchParams = new URLSearchParams({
      level: String(file.level),
      bucket: String(file.bucket),
      limit: String(SITEMAP_FEED_PAGE),
      ...(after ? { after } : {}),
    });
    const body: {
      data?: { items?: T[]; bucket?: { level?: number; index?: number }; cursor?: string | null };
    } | null = await readFeed(
      `${apiBase}/public/sitemap/${feed}?${qs.toString()}`,
      { headers: serverRenderHeaders(), next: { revalidate: 600 } },
      { missingOk: true },
    );
    const named = body?.data?.bucket;
    if (named?.level !== file.level || named?.index !== file.bucket) {
      if (file.level === 0 && after === null) return whole();
      throw new SitemapFeedError(`the ${feed} sitemap feed doesn't split files yet`);
    }
    rows.push(...(body?.data?.items ?? []));
    const next: string | null = body?.data?.cursor ?? null;
    if (!next) return rows;
    // A cursor that doesn't move would page forever.
    if (next === after || rows.length >= SITEMAP_MAX_URLS) {
      throw new SitemapFeedError(`the ${feed} sitemap feed's file ${file.level}/${file.bucket}`);
    }
    after = next;
  }
}

async function fetchJobsShard(file: SplitFile): Promise<ShardItem[]> {
  type JobRow = { slug: string; updatedAt?: string; logo?: string | null };
  const rows = await sitemapFileRows<JobRow>('jobs', file, () => sitemapFeedRows<JobRow>('jobs'));
  return rows.map((r) => ({
    url: `${BASE_URL}/jobs/${r.slug}`,
    lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
    changeFrequency: 'weekly',
    priority: 0.7,
    // Surface the company logo as a sitemap image so Google
    // Images / Bing visual-search index the brand-mark on every
    // job page. Skipped when the company has no logo.
    ...(r.logo ? { images: [r.logo] } : {}),
  }));
}

/**
 * A combination file: role pages from job titles, every role in every place,
 * every role by experience and every company's jobs, from the backend's
 * catalogue: the pages whose address the backend puts in this file (by a hash
 * of each, 6 Nov 2026), a page at a time after the last page's last address.
 * Should the catalogue be empty (before its first build), the one file lists
 * the curated combinations below, counted here as they always were, so it
 * never empties. Should a page be unreadable, the file keeps its last good
 * copy (SitemapFeedError). From a backend that doesn't split the catalogue yet
 * (a rollout), the one file is read whole as before, and a split file keeps
 * its last good copy.
 */
async function fetchCartesianComboItems(file: SplitFile): Promise<ShardItem[]> {
  const items = await landingFileItems(COMBINATION_KINDS, file);
  if (items === null) {
    const whole = await jobLandingItems(COMBINATION_KINDS);
    return whole.length > 0 ? whole : withoutThinLandings(await curatedComboItems());
  }
  if (items.length > 0 || file.level > 0) return items;
  return withoutThinLandings(await curatedComboItems());
}

/**
 * The catalogue's landings of some kinds in one split file, by a hash of each
 * address (6 Nov 2026), a page after another after the last page's address.
 * Null from a backend that doesn't split the catalogue yet (it names no file)
 * on the one file's first page; a split file then keeps its last good copy.
 */
async function landingFileItems(
  kinds: ReadonlyArray<JobLanding['kind']>,
  file: SplitFile,
): Promise<ShardItem[] | null> {
  const items: ShardItem[] = [];
  let after: string | null = null;
  for (;;) {
    let page: Awaited<ReturnType<typeof fetchLandingFile>>;
    try {
      page = await fetchLandingFile({
        kinds,
        level: file.level,
        bucket: file.bucket,
        after,
        limit: SITEMAP_FEED_PAGE,
      });
    } catch (err) {
      unstable_rethrow(err);
      // Why it couldn't be read goes with it, as its cause
      throw new SitemapFeedError(`the landing catalogue's file ${file.level}/${file.bucket}`, err);
    }
    if (page.bucket?.level !== file.level || page.bucket?.index !== file.bucket) {
      if (file.level === 0 && after === null) return null;
      throw new SitemapFeedError("the landing catalogue doesn't split files yet");
    }
    for (const landing of page.landings) {
      items.push({
        url: `${BASE_URL}${landing.path}`,
        changeFrequency: 'weekly',
        priority: LANDING_PRIORITY[landing.kind],
      });
    }
    if (!page.cursor) return items;
    // A cursor that doesn't move would page forever.
    if (page.cursor === after || items.length >= SITEMAP_MAX_URLS) {
      throw new SitemapFeedError(`the landing catalogue's file ${file.level}/${file.bucket}`);
    }
    after = page.cursor;
  }
}

/**
 * Cartesian-combos generator — emits `{role}-jobs-in-{city}` and
 * `{role}-jobs-for-{n}-years-experience` URL forms for every
 * combination of:
 *   - CuratedListing entries (JOB_CATEGORY + JOB_DEMAND + JOB_DEPARTMENT)
 *   - Top cities (JOB_LOCATION curated entries)
 *   - 5 experience buckets (0, 2, 5, 8, 12 years +)
 *
 * Hard-capped at 50k URLs per shard (sitemap spec limit). Now only the
 * fallback for `fetchCartesianComboItems`: the catalogue holds all of these.
 */
async function curatedComboItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';

  const items: ShardItem[] = [];
  // Unreadable, the file keeps its last good copy (SitemapFeedError).
  const body = await readFeed<{ data?: Record<string, Array<{ slug: string; type: string }>> }>(
    `${apiBase}/public/curated/menu`,
    { next: { revalidate: 600 } },
  );
  const grouped: Record<string, Array<{ slug: string; type: string }>> = body?.data ?? {};

  const roles = [
    ...(grouped.JOB_CATEGORY ?? []),
    ...(grouped.JOB_DEMAND ?? []),
    ...(grouped.JOB_DEPARTMENT ?? []),
  ];
  const cities = (grouped.JOB_LOCATION ?? []).slice(0, 50);
  const expBuckets = [0, 2, 5, 8, 12]; // 5 buckets matching plan §14.

  for (const role of roles) {
    // Strip well-known suffixes so the URL slug is clean.
    const r = role.slug.replace(/-jobs$/, '').replace(/^jobs-in-/, '');
    // role × city
    for (const city of cities) {
      const c = city.slug.replace(/^jobs-in-/, '');
      items.push({
        url: `${BASE_URL}/jobs/${r}-jobs-in-${c}`,
        changeFrequency: 'weekly',
        priority: 0.55,
      });
      if (items.length >= SITEMAP_MAX_URLS) return items;
    }
    // role × exp
    for (const yrs of expBuckets) {
      items.push({
        url: `${BASE_URL}/jobs/${r}-jobs-for-${yrs}-years-experience`,
        changeFrequency: 'weekly',
        priority: 0.5,
      });
      if (items.length >= SITEMAP_MAX_URLS) return items;
    }
  }
  return items;
}

/** A page people searched, and when it was last searched */
interface PopularRow {
  path?: string;
  updatedAt?: string | null;
}

/**
 * A popular searches file: the pages people searched whose addresses fall in
 * it, each once however many searches show it, less the thin ones (4 Dec
 * 2026). The backend splits them by a hash of the address, as the landing
 * pages are, so a file reads only its own share, a page at a time. Every file
 * read the top 5,000 searches whole before.
 */
async function fetchPopularShard(file: SplitFile): Promise<ShardItem[]> {
  const rows = await sitemapFileRows<PopularRow>('popular-searches', file, wholePopularRows);
  return withoutThinLandings(
    uniqueByUrl(
      rows.flatMap((r): ShardItem[] =>
        typeof r.path === 'string' && r.path
          ? [
              {
                url: r.path.startsWith('http') ? r.path : `${BASE_URL}${r.path}`,
                lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
                changeFrequency: 'weekly',
                priority: 0.55,
              },
            ]
          : [],
      ),
    ),
  );
}

/**
 * The most searched pages, from a backend without the split feed (a rollout):
 * its top 5,000, the one file, as before. A backend without either lists none.
 */
async function wholePopularRows(): Promise<PopularRow[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  // Any failure but a 404 keeps the file's last good copy (SitemapFeedError)
  const body = await readFeed<{
    data?: { items?: Array<{ url?: string; updatedAt?: string | null }> };
  }>(
    `${apiBase}/public/search-aggregates?limit=5000`,
    { next: { revalidate: 7 * 24 * 60 * 60 } },
    { missingOk: true },
  );
  return (body?.data?.items ?? []).map((r) => ({ path: r.url, updatedAt: r.updatedAt }));
}

async function fetchCompaniesShard(file: SplitFile): Promise<ShardItem[]> {
  type CompanyRow = {
    slug: string;
    updatedAt?: string;
    logo?: string | null;
    /** Null for a pattern drawn for a company without one (4 Dec 2026) */
    coverImage?: string | null;
    /** Its office photos (4 Dec 2026): the page's Overview shows the first ones */
    officePhotos?: string[];
    /** Its YouTube or Vimeo video, with a picture (4 Dec 2026) */
    video?: ShardVideo | null;
  };
  const rows = await sitemapFileRows<CompanyRow>('companies', file, () =>
    sitemapFeedRows<CompanyRow>('companies'),
  );
  return rows.map((r) => {
    // Surface the brand logo + cover image as sitemap-image entries.
    // Google Images extracts these for visual-search and the
    // knowledge-panel hero. Both are optional — skipped when missing.
    // Since 4 Dec 2026 the office photos too (the Overview shows the first
    // ones, the Gallery tab every one), and the company's video.
    const images = [...new Set([r.logo, r.coverImage, ...(r.officePhotos ?? [])])].filter(
      (i): i is string => typeof i === 'string' && i.length > 0,
    );
    return {
      url: `${BASE_URL}/companies/${r.slug}`,
      lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
      changeFrequency: 'weekly',
      priority: 0.6,
      ...(images.length > 0 ? { images } : {}),
      ...(r.video ? { videos: [r.video] } : {}),
    };
  });
}

/** A company whose review pages the sitemap lists */
interface ReviewRow {
  slug: string;
  refreshedAt?: string | null;
}

/**
 * A company reviews file — `/companies/{slug}/reviews` and its write-a-review
 * page for every company the directory lists, reviews or not (owner decision,
 * 3 Nov 2026): both are indexed when the company page is. The companies whose
 * ids fall in the file (4 Dec 2026), as the companies' own files split.
 */
async function fetchReviewsShard(file: SplitFile): Promise<ShardItem[]> {
  const rows = await sitemapFileRows<ReviewRow>('company-reviews', file, wholeReviewRows);
  return rows.flatMap((r): ShardItem[] =>
    r.slug
      ? [
          {
            url: `${BASE_URL}/companies/${r.slug}/reviews`,
            lastModified: r.refreshedAt ? new Date(r.refreshedAt) : undefined,
            changeFrequency: 'weekly',
            priority: 0.6,
          },
          {
            url: `${BASE_URL}/companies/${r.slug}/reviews/write`,
            changeFrequency: 'monthly',
            priority: 0.4,
          },
        ]
      : [],
  );
}

/**
 * Every company's review pages, from a backend without the split feed (a
 * rollout): the one file, read whole a page after another as before.
 */
async function wholeReviewRows(): Promise<ReviewRow[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const rows: ReviewRow[] = [];
  let cursor: string | null = null;
  // Two addresses a company
  while (rows.length * 2 < SITEMAP_MAX_URLS) {
    const url: string = `${apiBase}/public/companies-with-reviews-sitemap?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    // A page that can't be read keeps the file's last good copy (SitemapFeedError).
    const body: { data?: { items?: ReviewRow[]; cursor?: string | null } } | null = await readFeed(
      url,
      { next: { revalidate: 600 } },
    );
    rows.push(...(body?.data?.items ?? []));
    const next: string | null | undefined = body?.data?.cursor;
    if (!next) break;
    cursor = next;
  }
  return rows.slice(0, SITEMAP_MAX_URLS / 2);
}

function buildAlternates(path: string) {
  const languages: Record<string, string> = {};
  for (const [lang, origin] of Object.entries(LANGUAGES)) {
    languages[lang] = `${origin}${path}`;
  }
  return { languages };
}

/**
 * Enterprise-grade sitemap generator.
 *
 * Notes:
 *   - Declarative `SitemapEntry[]` + single generator — no hand-maintained
 *     duplication.
 *   - Each entry emits image references (Google Images / Bing visual search)
 *     where relevant.
 *   - Each entry emits hreflang alternates so locale-specific versions
 *     automatically get indexed in their markets when they launch.
 *   - `lastModified` defaults to build time (uniform freshness per deploy);
 *     entries with known update dates can override.
 *   - Shard-aware via `generateSitemaps()` — ready to slot in dynamic
 *     jobs / companies sitemaps without restructuring.
 *
 * @see https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap
 * @see https://developers.google.com/search/docs/specialty/international/localized-versions
 */
/** The seeded plans (seed-plans.ts): used when the catalogue can't be read. */
const PLAN_SLUGS_FALLBACK = [
  'candidate-premium',
  'employer-free',
  'employer-standard',
  'employer-premium',
  'cvdb-lite',
  'cvdb-pro',
  'cvdb-enterprise',
  'assisted-hiring',
  'vendor-connect',
];

/**
 * Per-plan detail pages: every active public plan in the catalogue, so a
 * plan a super-admin adds is listed and an archived one drops out. Ranked
 * below the pricing index, which stays the main landing for "<role> pricing".
 */
async function planEntries(): Promise<SitemapEntry[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  let slugs = PLAN_SLUGS_FALLBACK;
  try {
    const res = await fetch(`${apiBase}/plans`, { next: { revalidate: 600 } });
    if (res.ok) {
      const body = await res.json();
      const listed = ((body?.data ?? []) as Array<{ slug?: string | null }>)
        .map((p) => p.slug)
        .filter((s): s is string => Boolean(s));
      if (listed.length > 0) slugs = [...new Set(listed)];
    }
  } catch {
    /* catalogue unreadable — keep the seeded plans */
  }
  return slugs.map((slug) => ({
    path: `/pricing/${slug}`,
    source: 'src/app/pricing/[slug]/page.tsx',
    changeFrequency: 'monthly',
    priority: 0.6,
  }));
}

/**
 * The community feed, only while it's on (docs/community-feed/PLAN.md D17).
 * An API from before it was built answers 404: it's off. If the API can't be
 * read, the file keeps its last good copy (SitemapFeedError).
 */
async function communityEntries(): Promise<SitemapEntry[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const settings = await readFeed<{ data?: { on?: boolean } }>(
    `${apiBase}/public/community/settings`,
    {
      headers: serverRenderHeaders(),
      next: { revalidate: 600, tags: [COMMUNITY_SETTINGS_TAG] },
    },
    { missingOk: true },
  );
  if (settings?.data?.on !== true) return [];
  return [
    {
      path: '/community',
      source: 'src/app/community/page.tsx',
      changeFrequency: 'hourly',
      priority: 0.8,
    },
  ];
}

async function staticShardEntries(): Promise<MetadataRoute.Sitemap> {
  const [plans, community] = await Promise.all([planEntries(), communityEntries()]);
  return [...STATIC_ENTRIES, ...community, ...plans].map((entry) => ({
    url: `${BASE_URL}${entry.path}`,
    lastModified: entry.lastModified ?? getPageLastModified(entry.source),
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
    alternates: buildAlternates(entry.path),
    ...(entry.images && entry.images.length > 0
      ? { images: entry.images.map((src) => `${BASE_URL}${src}`) }
      : {}),
  }));
}

export default async function sitemap({ id }: { id: number }): Promise<MetadataRoute.Sitemap> {
  // Resolve the Next.js 16 id-as-Promise quirk defensively.
  const resolvedId =
    typeof id === 'object' && id !== null && 'then' in (id as object)
      ? Number(await (id as unknown as Promise<number>))
      : Number(id);

  const entries = await sitemapFile(resolvedId);
  // What the file holds now, so the index gives it the date its content last
  // changed (10 Dec 2026, lib/sitemap-file-dates.ts). Only a file that
  // rendered: one whose list can't be read throws above, and Next.js keeps its
  // last good copy and date. Never fails the file, nor holds it up.
  await noteSitemapFile(resolvedId, entries);
  return entries;
}

/** One sitemap file's entries, by its number */
async function sitemapFile(resolvedId: number): Promise<MetadataRoute.Sitemap> {
  if (resolvedId === STATIC_FILE_ID) return staticShardEntries();

  // Single mapper — propagates url, lastModified, change-freq, priority,
  // alternates AND `images` (when present) for every dynamic shard.
  // Without this, Next.js drops the `images` field and Google Image
  // search misses every company logo in the catalogue.
  const toEntry = (it: ShardItem) => {
    const videos = (it.videos ?? []).flatMap((v) => sitemapVideo(v) ?? []);
    return {
      url: it.url,
      lastModified: it.lastModified,
      changeFrequency: it.changeFrequency,
      priority: it.priority,
      alternates: buildAlternates(it.url.replace(BASE_URL, '')),
      ...(it.images && it.images.length > 0 ? { images: it.images.map(xmlText) } : {}),
      ...(videos.length > 0 ? { videos } : {}),
    };
  };

  // The split files, each a fixed range of keys (lib/sitemap-shards.ts): one
  // file, or 16, 256 or 4,096, as each list's count calls for
  const file = fileOf(resolvedId);
  if (file?.family === 'jobs') return (await fetchJobsShard(file)).map(toEntry);
  if (file?.family === 'companies') return (await fetchCompaniesShard(file)).map(toEntry);
  // The combination pages: roles, roles in places, experience, companies by
  // place and by role
  if (file?.family === 'combinations') {
    return uniqueByUrl(await fetchCartesianComboItems(file)).map(toEntry);
  }
  // The community feed's posts, with their photos
  if (file?.family === 'community') return (await fetchCommunityShard(file)).map(toEntry);
  // The curated pages, the places, and the company place and industry pages
  if (file?.family === 'curated') return (await fetchCuratedShard(file)).map(toEntry);
  // The pages people searched. None while there are none: the empty file is
  // still listed, so crawlers come back when there are some.
  if (file?.family === 'popular') return (await fetchPopularShard(file)).map(toEntry);
  // Each listed company's reviews and write-a-review pages
  if (file?.family === 'reviews') return (await fetchReviewsShard(file)).map(toEntry);
  // Vendor profile pages, and the places vendors cover
  if (file?.family === 'vendors') return (await fetchVendorsShard(file)).map(toEntry);

  // Help-articles shard — public help articles under /help/{slug}.
  if (resolvedId === HELP_FILE_ID) {
    const items = await fetchHelpArticlesShardItems();
    return items.map(toEntry);
  }

  // News-articles shard — Google News candidate. Empty until /news ships.
  if (resolvedId === NEWS_ARTICLES_FILE_ID) {
    const items = await fetchNewsArticlesShardItems();
    return items.map(toEntry);
  }

  // Unknown shard id — return empty so the sitemap remains valid.
  return [];
}

/** A community post as the sitemap feed lists it */
interface CommunityRow {
  slug: string;
  updatedAt: string | null;
  images: string[];
  /** Its videos with a picture (4 Dec 2026); none from a backend from before */
  videos?: ShardVideo[];
}

/** The community feed's reads: kept with its own tags, which every change clears */
const communityRead = (): RequestInit => ({
  headers: serverRenderHeaders(),
  next: { revalidate: 600, tags: [COMMUNITY_TAG, COMMUNITY_SETTINGS_TAG] },
});

const communityItem = ({ slug, updatedAt, images, videos }: CommunityRow): ShardItem => ({
  url: `${BASE_URL}/community/${encodeURIComponent(slug)}`,
  lastModified: updatedAt ? new Date(updatedAt) : undefined,
  changeFrequency: 'daily',
  priority: 0.6,
  images,
  ...(videos && videos.length > 0 ? { videos } : {}),
});

/**
 * One file of the community posts search engines may list (docs/community-feed/
 * PLAN.md D8, 9): one file up to 10,000, then 16 or 256 split by post id, as
 * the jobs' files are (4 Dec 2026), each read a page at a time after the last
 * page's id. The files are only listed and served while there are posts
 * (lib/sitemap-shards.ts). If the one file's last post has just closed, it
 * keeps its last good copy rather than coming out empty, and a moment later
 * it isn't served any more. From a backend that doesn't split them yet (a
 * rollout), the one file is read whole as before, and a split file keeps its
 * last good copy.
 */
async function fetchCommunityShard(file: SplitFile): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  let after: string | null = null;
  for (;;) {
    const qs: URLSearchParams = new URLSearchParams({
      level: String(file.level),
      bucket: String(file.bucket),
      limit: String(SITEMAP_FEED_PAGE),
      ...(after ? { after } : {}),
    });
    const body: {
      data?: {
        items?: CommunityRow[];
        bucket?: { level?: number; index?: number };
        cursor?: string | null;
      };
    } | null = await readFeed(
      `${apiBase}/public/sitemap/community?${qs.toString()}`,
      communityRead(),
    );
    const named = body?.data?.bucket;
    if (named?.level !== file.level || named?.index !== file.bucket) {
      if (file.level === 0 && after === null) return wholeCommunityFile(apiBase);
      throw new SitemapFeedError("the community sitemap feed doesn't split files yet");
    }
    items.push(...(body?.data?.items ?? []).map(communityItem));
    const next: string | null = body?.data?.cursor ?? null;
    if (!next) break;
    // A cursor that doesn't move would page forever.
    if (next === after || items.length >= SITEMAP_MAX_URLS) {
      throw new SitemapFeedError(`the community sitemap feed's file ${file.level}/${file.bucket}`);
    }
    after = next;
  }
  if (items.length === 0 && file.level === 0) {
    throw new SitemapFeedError('there are no community posts to list');
  }
  return items;
}

/** The one file from a backend that doesn't split it: every post, a page after another */
async function wholeCommunityFile(apiBase: string): Promise<ShardItem[]> {
  const items: ShardItem[] = [];
  let after: string | null = null;
  do {
    const query: string = after ? `?after=${encodeURIComponent(after)}` : '';
    const body: { data?: { items?: CommunityRow[]; cursor?: string | null } } | null =
      await readFeed(`${apiBase}/public/sitemap/community${query}`, communityRead());
    items.push(...(body?.data?.items ?? []).map(communityItem));
    after = body?.data?.cursor ?? null;
  } while (after && items.length < SITEMAP_MAX_URLS);
  if (items.length === 0) throw new SitemapFeedError('there are no community posts to list');
  return items;
}

/** A vendor the directory lists, with its logo for image search (4 Dec 2026) */
interface VendorRow {
  slug?: string;
  updatedAt?: string;
  logo?: string | null;
}

/**
 * A vendors file: the vendor profile pages of the vendors the directory lists
 * whose ids fall in it, and the vendor place pages whose addresses do, by a
 * hash of each (4 Dec 2026).
 */
async function fetchVendorsShard(file: SplitFile): Promise<ShardItem[]> {
  const [profiles, places] = await Promise.all([
    sitemapFileRows<VendorRow>('vendors', file, wholeVendorRows),
    fetchVendorPlaceItems(),
  ]);
  return uniqueByUrl([
    ...profiles.flatMap((r): ShardItem[] =>
      r.slug
        ? [
            {
              url: `${BASE_URL}/vendors/${r.slug}`,
              lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
              changeFrequency: 'weekly',
              priority: 0.5,
              ...(r.logo ? { images: [r.logo] } : {}),
            },
          ]
        : [],
    ),
    ...places.filter(inFile(file)),
  ]);
}

/** The directory's search gives 50 vendors a page at most */
const VENDOR_SEARCH_PAGE = 50;

/**
 * Every vendor, from a backend without the split feed (a rollout): the one
 * file, read from the directory's own search. It asked for 100 a page before,
 * got 50, and stopped there, so it never listed more than 50.
 */
async function wholeVendorRows(): Promise<VendorRow[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const rows: VendorRow[] = [];
  for (let page = 1; rows.length < SITEMAP_MAX_URLS; page += 1) {
    // A page that can't be read keeps the file's last good copy (SitemapFeedError).
    const body = await readFeed<{ data?: { items?: VendorRow[]; vendors?: VendorRow[] } }>(
      `${apiBase}/vendors?limit=${VENDOR_SEARCH_PAGE}&page=${page}`,
      { next: { revalidate: 600 } },
    );
    const found: VendorRow[] = body?.data?.items ?? body?.data?.vendors ?? [];
    rows.push(...found);
    if (found.length < VENDOR_SEARCH_PAGE) break;
  }
  return rows.slice(0, SITEMAP_MAX_URLS);
}

/** The vendor directory's place pages with a vendor or more (/vendors/in/{place}). */
async function fetchVendorPlaceItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  // Unreadable, the file keeps its last good copy (SitemapFeedError).
  const body = await readFeed<{ data?: { places?: Array<{ name: string; count: number }> } }>(
    `${apiBase}/public/sitemap/vendor-landings`,
    { headers: serverRenderHeaders(), next: { revalidate: 600 } },
  );
  const places: Array<{ name: string; count: number }> = body?.data?.places ?? [];
  return places.flatMap(({ name, count }): ShardItem[] => {
    const slug = vendorPlaceSlug(name);
    if (!slug || !landingWorthIndexing(count, null)) return [];
    return [{ url: `${BASE_URL}/vendors/in/${slug}`, changeFrequency: 'weekly', priority: 0.5 }];
  });
}

/**
 * Help-articles shard — public help/{slug} pages. Empty while the backend has
 * no such list (404, as on 5 Nov 2026); any other failure keeps the file's last
 * good copy (SitemapFeedError).
 */
async function fetchHelpArticlesShardItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  const body = await readFeed<ArticleList>(
    `${apiBase}/public/help-articles?limit=500`,
    { next: { revalidate: 600 } },
    { missingOk: true },
  );
  const rows = articleRows(body?.data);
  for (const r of rows) {
    if (!r.slug) continue;
    items.push({
      url: `${BASE_URL}/help/${r.slug}`,
      lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
      changeFrequency: 'monthly',
      priority: 0.5,
    });
  }
  return items;
}

interface ArticleRow {
  slug?: string;
  updatedAt?: string;
}

/** A help or news article list: `data.items`, or `data` itself as the list. */
interface ArticleList {
  data?: { items?: ArticleRow[] } | ArticleRow[];
}

/** An article list's rows. */
function articleRows(data: ArticleList['data']): ArticleRow[] {
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
}

/**
 * News-articles shard — Google News sitemap candidate. Empty until a
 * /news or /blog surface ships (the backend answers 404 until then); emitted
 * regardless so Googlebot has a stable shard URL waiting. Any other failure
 * keeps the file's last good copy (SitemapFeedError).
 */
async function fetchNewsArticlesShardItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  const body = await readFeed<ArticleList>(
    `${apiBase}/public/news?limit=500`,
    { next: { revalidate: 600 } },
    { missingOk: true },
  );
  const rows = articleRows(body?.data);
  for (const r of rows) {
    if (!r.slug) continue;
    items.push({
      url: `${BASE_URL}/news/${r.slug}`,
      lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
      changeFrequency: 'daily',
      priority: 0.6,
    });
  }
  return items;
}
