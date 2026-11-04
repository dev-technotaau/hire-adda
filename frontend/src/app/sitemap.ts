import { execSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { MetadataRoute } from 'next';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in';

/**
 * Build-time timestamp. Used as the fallback when no git or filesystem
 * history is available for a page.
 */
const LAST_BUILD = new Date();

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

  // Public vendor directory — lists employers who hold the VENDOR_CONNECT
  // plan (vendor is an employer capability, not a separate role). The index
  // page lives here; individual /vendors/[slug] profile pages are emitted
  // by the dynamic vendors shard below.
  {
    path: '/vendors',
    source: 'src/app/vendors/page.tsx',
    changeFrequency: 'weekly',
    priority: 0.7,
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
 *             company city and industry pages
 *   2..K    = jobs (50k URLs/shard, paginated by id ASC)
 *   K+1..N  = companies (50k URLs/shard)
 *   N+1     = cartesian: the landing catalogue's roles, roles × cities and
 *             roles × experience (lib/job-landings.ts)
 *   N+2     = popular role×city aggregates (from SearchHistory hits)
 *   N+3     = company-reviews (each listed company's reviews and write-a-review pages)
 *   N+4     = vendors (per-vendor public profile pages)
 *   N+5     = help-articles (per-article URLs under /help/{slug})
 *   N+6     = news-articles (Google News sitemap candidate)
 *
 * Constants, shard counters, and ID arithmetic live in
 * `@/lib/sitemap-shards` so this file and `app/sitemap-index.xml/route.ts`
 * share a single source of truth — adding a new shard there propagates
 * to both consumers without code-level drift.
 */
import {
  COMBINATION_KINDS,
  JOBS_SHARD_BASE,
  SHARD_PAGE_SIZE,
  getShardIds,
  getShardMap,
} from '@/lib/sitemap-shards';
import { displayName, parseJobSearchSlug, presetFromSlug } from '@/lib/job-slug-resolver';
import { landingWorthIndexing } from '@/lib/landing-index';
import { fetchLandingFeed, type JobLanding } from '@/lib/job-landings';
import { serverRenderHeaders } from '@/lib/server-api';
import { fetchCuratedCounts } from '@/services/curated.service';

/** Landing presets per counts request (the API's JSON bodies are small). */
const LANDING_COUNT_BATCH = 40;
/** Curated company pages per counts request: the API's limit. */
const COMPANY_COUNT_BATCH = 30;
/** Rows per request to a sitemap feed: the API's limit. */
const SITEMAP_FEED_PAGE = 2_000;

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
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const [everyJob = null, ...counts]: Array<number | null> =
        (await res.json())?.data?.counts ?? [];
      batch.forEach((landing, i) => {
        const count = counts[i] ?? null;
        if (!landingWorthIndexing(count, everyJob)) skipped.add(landing.index);
      });
    } catch {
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

export async function generateSitemaps() {
  const ids = await getShardIds();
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
}

/** One entry per address: the first one read wins (curated pages come first). */
function uniqueByUrl(items: ShardItem[]): ShardItem[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.url) && Boolean(seen.add(item.url)));
}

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
  try {
    const res = await fetch(`${apiBase}/public/curated/menu`, {
      next: { revalidate: 600 },
    });
    if (!res.ok) return { items, elsewhere };
    const body = await res.json();
    type CuratedRow = {
      slug: string;
      type: string;
      updatedAt: string;
      filterPreset?: { canonical?: unknown };
    };
    const grouped: Record<string, CuratedRow[]> = body?.data ?? {};
    // The menu leaves these two types out, and they have pages of their own.
    const others = await Promise.all(
      ['JOB_COLLECTION', 'JOB_DEPARTMENT'].map(async (type): Promise<CuratedRow[]> => {
        const list = await fetch(`${apiBase}/public/curated/${type}?limit=100`, {
          next: { revalidate: 600 },
        });
        return list.ok ? ((await list.json())?.data?.items ?? []) : [];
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
  } catch {
    /* ignore — curated section will be empty for this build */
  }
  return { items, elsewhere };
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
 * the search its page shows, so they skip `withoutThinLandings`.
 */
async function jobLandingItems(
  kinds: ReadonlyArray<JobLanding['kind']>,
  shardIndex = 0,
): Promise<ShardItem[]> {
  const items: ShardItem[] = [];
  const start = shardIndex * SHARD_PAGE_SIZE;
  for (let offset = start; offset < start + SHARD_PAGE_SIZE; offset += SITEMAP_FEED_PAGE) {
    const page = await fetchLandingFeed({
      kinds,
      offset,
      limit: Math.min(SITEMAP_FEED_PAGE, start + SHARD_PAGE_SIZE - offset),
    });
    if (!page) break;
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

/**
 * A name as a company landing page's address, or null when the page couldn't
 * read it back: no address finds "Venture Capital & Private Equity".
 */
function landingSlug(name: string): string | null {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9-]+$/.test(slug) && displayName(slug).toLowerCase() === name.trim().toLowerCase()
    ? slug
    : null;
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
 */
async function fetchCompanyLandingItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/sitemap/company-landings`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return [];
    const data: CompanyLandingsFeed = (await res.json())?.data ?? { cities: [], industries: [] };
    const page = (path: string | null, count: number, priority: number): ShardItem[] =>
      path && landingWorthIndexing(count, null)
        ? [{ url: `${BASE_URL}${path}`, changeFrequency: 'weekly', priority }]
        : [];
    const under = (base: string, name: string) => {
      const slug = landingSlug(name);
      return slug ? `${base}/${slug}` : null;
    };
    return [
      ...[...data.cities, ...(data.regions ?? [])].flatMap(({ name, count }) =>
        page(under('/companies/in', name), count, 0.55),
      ),
      ...data.industries.flatMap(({ name, count }) =>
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
  } catch {
    return [];
  }
}

function curatedSlugToPath(slug: string, type: string): string | null {
  switch (type) {
    case 'JOB_LOCATION':
      return `/jobs/in/${slug.replace(/^jobs-in-/, '')}`;
    case 'JOB_CATEGORY':
      return `/jobs/category/${slug.replace(/-jobs$/, '')}`;
    case 'JOB_DEPARTMENT':
      // Strip both the `dept-` prefix (added to avoid collision with
      // JOB_CATEGORY slugs in the seed) AND the `-jobs` suffix.
      return `/jobs/department/${slug.replace(/^dept-/, '').replace(/-jobs$/, '')}`;
    case 'JOB_QUALIFICATION':
      return `/jobs/qualification/${slug.replace(/-jobs$/, '')}`;
    case 'JOB_DEMAND':
      return `/jobs/${slug}`;
    case 'JOB_COLLECTION':
      return `/jobs/collection/${slug}`;
    case 'COMPANY_CATEGORY':
      return `/companies/category/${slug.replace(/^companies-/, '')}`;
    case 'COMPANY_COLLECTION':
      return `/companies/collection/${slug}`;
    // Companies-by-city: maps COMPANY_LOCATION curated entries to the
    // /companies/in/{city} surface. The route exists at
    // app/companies/in/[city]/page.tsx with full JSON-LD.
    case 'COMPANY_LOCATION':
      return `/companies/in/${slug.replace(/^companies-in-/, '').replace(/^companies-/, '')}`;
    // Companies-by-industry: maps COMPANY_INDUSTRY curated entries to
    // /companies/industry/{ind}. The route exists at
    // app/companies/industry/[ind]/page.tsx.
    case 'COMPANY_INDUSTRY':
      return `/companies/industry/${slug.replace(/^companies-industry-/, '').replace(/^companies-/, '')}`;
    default:
      return null;
  }
}

/**
 * One shard's rows from a sitemap feed, a page at a time. Not the listing
 * search: that treats a caller without the server-render headers as a guest,
 * which stopped these sitemaps at 30 of thousands. Wrapped in try/catch so a
 * backend outage during build (CI/Docker) emits what was read instead of
 * crashing the entire Next.js export.
 */
async function sitemapFeedRows<T>(feed: 'jobs' | 'companies', shardIndex: number): Promise<T[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const rows: T[] = [];
  const start = shardIndex * SHARD_PAGE_SIZE;
  try {
    while (rows.length < SHARD_PAGE_SIZE) {
      const limit = Math.min(SITEMAP_FEED_PAGE, SHARD_PAGE_SIZE - rows.length);
      const res = await fetch(
        `${apiBase}/public/sitemap/${feed}?offset=${start + rows.length}&limit=${limit}`,
        { headers: serverRenderHeaders(), next: { revalidate: 600 } },
      );
      if (!res.ok) break;
      const page: T[] = (await res.json())?.data?.items ?? [];
      rows.push(...page);
      if (page.length < limit) break;
    }
  } catch {
    /* ignore — what was read so far if the backend is unavailable */
  }
  return rows;
}

async function fetchJobsShard(shardIndex: number): Promise<ShardItem[]> {
  const rows = await sitemapFeedRows<{ slug: string; updatedAt?: string; logo?: string | null }>(
    'jobs',
    shardIndex,
  );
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
 * The combinations shard: role pages from job titles, every role in every city
 * and every role by experience, from the backend's catalogue. Should the
 * catalogue be unreadable, the curated combinations below, counted here as
 * they always were, so the shard never empties.
 */
async function fetchCartesianComboItems(shardIndex: number): Promise<ShardItem[]> {
  const fromCatalogue = await jobLandingItems(COMBINATION_KINDS, shardIndex);
  if (fromCatalogue.length > 0 || shardIndex > 0) return fromCatalogue;
  return withoutThinLandings(await curatedComboItems());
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
  try {
    const res = await fetch(`${apiBase}/public/curated/menu`, {
      next: { revalidate: 600 },
    });
    if (!res.ok) return items;
    const body = await res.json();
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
        if (items.length >= SHARD_PAGE_SIZE) return items;
      }
      // role × exp
      for (const yrs of expBuckets) {
        items.push({
          url: `${BASE_URL}/jobs/${r}-jobs-for-${yrs}-years-experience`,
          changeFrequency: 'weekly',
          priority: 0.5,
        });
        if (items.length >= SHARD_PAGE_SIZE) return items;
      }
    }
  } catch {
    /* curated API down — return whatever we have collected */
  }
  return items;
}

/**
 * Popular role×city aggregates from SearchHistory. Returns empty when
 * the table has no data; once accrued, returns the top 5,000 most-
 * frequent role+city queries as crawl-ready URLs.
 *
 * The aggregates endpoint must exist server-side. Today there is no
 * such endpoint — when SearchHistory accrues data we'll add a
 * `/api/v1/public/search-aggregates` route. Until then, this shard
 * is intentionally empty (still emitted so Googlebot caches the path
 * and re-crawls when content arrives).
 */
async function fetchPopularAggregateItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/search-aggregates?limit=5000`, {
      next: { revalidate: 7 * 24 * 60 * 60 },
    });
    if (!res.ok) return [];
    const body = await res.json();
    const rows: Array<{ url: string; updatedAt?: string }> = body?.data?.items ?? [];
    return rows.map((r) => ({
      url: r.url.startsWith('http') ? r.url : `${BASE_URL}${r.url}`,
      lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
      changeFrequency: 'weekly' as ChangeFreq,
      priority: 0.55,
    }));
  } catch {
    return [];
  }
}

async function fetchCompaniesShard(shardIndex: number): Promise<ShardItem[]> {
  const rows = await sitemapFeedRows<{
    slug: string;
    updatedAt?: string;
    logo?: string | null;
    coverImage?: string | null;
  }>('companies', shardIndex);
  return rows.map((r) => {
    // Surface the brand logo + cover image as sitemap-image entries.
    // Google Images extracts these for visual-search and the
    // knowledge-panel hero. Both are optional — skipped when missing.
    const images = [r.logo, r.coverImage].filter(
      (i): i is string => typeof i === 'string' && i.length > 0,
    );
    return {
      url: `${BASE_URL}/companies/${r.slug}`,
      lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
      changeFrequency: 'weekly',
      priority: 0.6,
      ...(images.length > 0 ? { images } : {}),
    };
  });
}

/**
 * Company reviews shard — `/companies/{slug}/reviews` and its write-a-review
 * page for every company the directory lists, reviews or not (owner decision,
 * 3 Nov 2026): both are indexed when the company page is. Backend cursor-paged
 * so the shard cleanly fits the 50k spec limit.
 */
async function fetchCompanyReviewsShardItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  try {
    let cursor: string | null = null;
    while (items.length < 50_000) {
      const url = `${apiBase}/public/companies-with-reviews-sitemap?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const res = await fetch(url, { next: { revalidate: 600 } });
      if (!res.ok) break;
      const body = await res.json();
      const rows: Array<{ slug: string; refreshedAt: string }> = body?.data?.items ?? [];
      for (const r of rows) {
        if (!r.slug) continue;
        items.push(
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
        );
        if (items.length >= 50_000) break;
      }
      const next = body?.data?.cursor as string | null | undefined;
      if (!next) break;
      cursor = next;
    }
  } catch {
    /* ignore — shard renders empty if backend is unavailable */
  }
  return items;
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

async function staticShardEntries(): Promise<MetadataRoute.Sitemap> {
  return [...STATIC_ENTRIES, ...(await planEntries())].map((entry) => ({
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

  if (resolvedId === 0) return staticShardEntries();

  const map = await getShardMap();

  // Single mapper — propagates url, lastModified, change-freq, priority,
  // alternates AND `images` (when present) for every dynamic shard.
  // Without this, Next.js drops the `images` field and Google Image
  // search misses every company logo in the catalogue.
  const toEntry = (it: ShardItem) => ({
    url: it.url,
    lastModified: it.lastModified,
    changeFrequency: it.changeFrequency,
    priority: it.priority,
    alternates: buildAlternates(it.url.replace(BASE_URL, '')),
    ...(it.images && it.images.length > 0 ? { images: it.images } : {}),
  });

  if (resolvedId === map.curatedId) {
    const [curated, jobCities, companyLandings] = await Promise.all([
      fetchCuratedSitemapItems(),
      jobLandingItems(['city', 'district', 'state']),
      fetchCompanyLandingItems(),
    ]);
    const landings = await withoutThinLandings(curated.items);
    // A city with a curated page is listed once, as that page; one whose
    // curated page credits another page isn't listed at all.
    return uniqueByUrl([
      ...landings,
      ...jobCities.filter((city) => !curated.elsewhere.has(city.url)),
      ...companyLandings,
    ]).map(toEntry);
  }

  // Jobs shards.
  if (resolvedId >= JOBS_SHARD_BASE && resolvedId < map.companiesShardBase) {
    const shardIndex = resolvedId - JOBS_SHARD_BASE;
    const items = await fetchJobsShard(shardIndex);
    return items.map(toEntry);
  }

  // Companies shards.
  if (
    resolvedId >= map.companiesShardBase &&
    resolvedId < map.companiesShardBase + map.companiesShardCount
  ) {
    const shardIndex = resolvedId - map.companiesShardBase;
    const items = await fetchCompaniesShard(shardIndex);
    return items.map(toEntry);
  }

  // Combination files: roles, roles in places, experience, companies (by
  // place and by role), 50,000 to a file, biggest first.
  if (
    resolvedId >= map.cartesianShardId &&
    resolvedId < map.cartesianShardId + map.cartesianShardCount
  ) {
    const items = uniqueByUrl(await fetchCartesianComboItems(resolvedId - map.cartesianShardId));
    return items.map(toEntry);
  }

  // Popular role×city aggregates from SearchHistory. Returns [] when
  // the aggregates endpoint isn't yet available — Googlebot still picks
  // up the empty shard and re-crawls when content arrives.
  if (resolvedId === map.popularAggregatesShardId) {
    const items = await withoutThinLandings(await fetchPopularAggregateItems());
    return items.map(toEntry);
  }

  // Company-reviews shard — `/companies/{slug}/reviews` for every
  // company with ≥1 approved review.
  if (resolvedId === map.companyReviewsShardId) {
    const items = await fetchCompanyReviewsShardItems();
    return items.map(toEntry);
  }

  // Vendors shard — public vendor profile pages, and the places vendors cover.
  if (resolvedId === map.vendorsShardId) {
    const [profiles, places] = await Promise.all([
      fetchVendorsShardItems(),
      fetchVendorPlaceItems(),
    ]);
    return uniqueByUrl([...profiles, ...places]).map(toEntry);
  }

  // Help-articles shard — public help articles under /help/{slug}.
  if (resolvedId === map.helpArticlesShardId) {
    const items = await fetchHelpArticlesShardItems();
    return items.map(toEntry);
  }

  // News-articles shard — Google News candidate. Empty until /news ships.
  if (resolvedId === map.newsArticlesShardId) {
    const items = await fetchNewsArticlesShardItems();
    return items.map(toEntry);
  }

  // Unknown shard id — return empty so the sitemap remains valid.
  return [];
}

/**
 * Vendors shard — public vendor profile pages. Pulled from the public
 * vendor-search endpoint; capped at 50k per the sitemap spec.
 */
async function fetchVendorsShardItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  try {
    let page = 1;
    while (items.length < 50_000) {
      const res = await fetch(`${apiBase}/vendors?limit=100&page=${page}`, {
        next: { revalidate: 600 },
      });
      if (!res.ok) break;
      const body = await res.json();
      const rows: Array<{ slug?: string; updatedAt?: string }> =
        body?.data?.items ?? body?.data?.vendors ?? [];
      if (rows.length === 0) break;
      for (const r of rows) {
        if (!r.slug) continue;
        items.push({
          url: `${BASE_URL}/vendors/${r.slug}`,
          lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
          changeFrequency: 'weekly',
          priority: 0.5,
        });
        if (items.length >= 50_000) break;
      }
      if (rows.length < 100) break;
      page += 1;
    }
  } catch {
    /* ignore — empty shard if backend unavailable */
  }
  return items;
}

/** The vendor directory's place pages with 5 vendors or more (/vendors/in/{place}). */
async function fetchVendorPlaceItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/sitemap/vendor-landings`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return [];
    const places: Array<{ name: string; count: number }> = (await res.json())?.data?.places ?? [];
    return places.flatMap(({ name, count }): ShardItem[] => {
      const slug = landingSlug(name);
      if (!slug || !landingWorthIndexing(count, null)) return [];
      return [{ url: `${BASE_URL}/vendors/in/${slug}`, changeFrequency: 'weekly', priority: 0.5 }];
    });
  } catch {
    return [];
  }
}

/**
 * Help-articles shard — public help/{slug} pages. Empty array on
 * failure so the sitemap remains spec-valid.
 */
async function fetchHelpArticlesShardItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  try {
    const res = await fetch(`${apiBase}/public/help-articles?limit=500`, {
      next: { revalidate: 600 },
    });
    if (!res.ok) return items;
    const body = await res.json();
    const rows: Array<{ slug?: string; updatedAt?: string }> =
      body?.data?.items ?? body?.data ?? [];
    for (const r of rows) {
      if (!r.slug) continue;
      items.push({
        url: `${BASE_URL}/help/${r.slug}`,
        lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
        changeFrequency: 'monthly',
        priority: 0.5,
      });
    }
  } catch {
    /* ignore */
  }
  return items;
}

/**
 * News-articles shard — Google News sitemap candidate. Empty until a
 * /news or /blog surface ships; emitted regardless so Googlebot has a
 * stable shard URL waiting.
 */
async function fetchNewsArticlesShardItems(): Promise<ShardItem[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const items: ShardItem[] = [];
  try {
    const res = await fetch(`${apiBase}/public/news?limit=500`, {
      next: { revalidate: 600 },
    });
    if (!res.ok) return items;
    const body = await res.json();
    const rows: Array<{ slug?: string; updatedAt?: string }> =
      body?.data?.items ?? body?.data ?? [];
    for (const r of rows) {
      if (!r.slug) continue;
      items.push({
        url: `${BASE_URL}/news/${r.slug}`,
        lastModified: r.updatedAt ? new Date(r.updatedAt) : undefined,
        changeFrequency: 'daily',
        priority: 0.6,
      });
    }
  } catch {
    /* ignore */
  }
  return items;
}
