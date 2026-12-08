/**
 * Which requests the page cache may answer, under which key, and for how long.
 * The cache itself: lib/page-cache/index.ts. The plan: docs/ingress-replacement/
 * PLAN.md, Phase 2.
 *
 * Only pages that are the same for every visitor are cached. Checked on
 * 7 Dec 2026: these routes read nothing per visitor on the server (the root
 * layout reads only the CSP nonce); two renders of /, /jobs, /about and
 * /companies differ only in the nonce and Sentry's trace tags, which the cache
 * replaces per visitor. /community reads cookies, so it is never cached.
 */

export type PageCacheGroup = 'home' | 'jobs' | 'companies' | 'static';

export const PAGE_CACHE_GROUPS: readonly PageCacheGroup[] = ['home', 'jobs', 'companies', 'static'];

/** How long a stored copy is served, per group. */
export const GROUP_TTL_SECONDS: Record<PageCacheGroup, number> = {
  home: 120,
  jobs: 180,
  companies: 900,
  static: 3600,
};

const STATIC_PAGES = new Set([
  '/about',
  '/accessibility',
  '/contact',
  '/help',
  '/privacy',
  '/terms',
  '/cookie-policy',
  '/refund-policy',
  '/disclaimer',
  '/security',
  '/legal',
  '/community-guidelines',
  '/pricing',
  '/developers',
  '/site-map',
]);

export function groupFor(pathname: string): PageCacheGroup | null {
  if (pathname === '/') return 'home';
  if (pathname === '/jobs' || pathname.startsWith('/jobs/')) return 'jobs';
  if (
    pathname === '/companies' ||
    pathname.startsWith('/companies/') ||
    pathname.startsWith('/company/')
  ) {
    // A claim form belongs to whoever opens it.
    if (/^\/companies\/[^/]+\/claim(\/|$)/.test(pathname)) return null;
    return 'companies';
  }
  if (STATIC_PAGES.has(pathname)) return 'static';
  return null;
}

/**
 * Parameters that never change a page: dropped from the key and from the
 * render. Pages kept as Markdown are keyed the same way (lib/agent).
 */
export const TRACKING_PARAM =
  /^(utm_[a-z_]+|gclid|gbraid|wbraid|fbclid|msclkid|ttclid|twclid|li_fat_id|mc_cid|mc_eid|_ga|_gl|igshid|stayhome)$/i;

/** Free-text searches: almost never repeated, so they'd only push useful pages out. */
export const FREE_TEXT_PARAM = /^(q|keyword|keywords|search|query|term)$/i;

const MAX_PARAMS = 8;
const MAX_KEY_LENGTH = 512;

/** Headers whose presence means the response is not the plain HTML page. */
const NOT_A_PAGE_REQUEST = [
  'rsc',
  'next-router-state-tree',
  'next-router-prefetch',
  'next-router-segment-prefetch',
  'next-action',
  'range',
];

export interface PageRequest {
  method: string;
  host: string;
  pathname: string;
  searchParams: URLSearchParams;
  hasHeader: (name: string) => boolean;
  hasCookie: (name: string) => boolean;
}

export type Eligibility =
  | {
      cacheable: true;
      key: string;
      group: PageCacheGroup;
      ttlSeconds: number;
      renderSearch: string;
    }
  | { cacheable: false; reason: string };

/**
 * `enabledGroups` and `hosts` come from the environment (PAGE_CACHE_GROUPS,
 * PAGE_CACHE_HOSTS). `renderSearch` is the query the stored copy is rendered
 * with: tracking parameters removed, the rest in a fixed order.
 */
export function eligibility(
  req: PageRequest,
  enabledGroups: ReadonlySet<PageCacheGroup>,
  hosts: ReadonlySet<string>,
): Eligibility {
  if (req.method !== 'GET') return { cacheable: false, reason: 'method' };
  const host = req.host.toLowerCase().replace(/:\d+$/, '');
  if (!hosts.has(host)) return { cacheable: false, reason: 'host' };
  const group = groupFor(req.pathname);
  if (!group) return { cacheable: false, reason: 'route' };
  if (!enabledGroups.has(group)) return { cacheable: false, reason: 'group-off' };
  for (const h of NOT_A_PAGE_REQUEST)
    if (req.hasHeader(h)) return { cacheable: false, reason: 'not-a-page' };
  if (req.hasCookie('__prerender_bypass')) return { cacheable: false, reason: 'draft' };

  const kept: [string, string][] = [];
  for (const [name, value] of req.searchParams) {
    if (name === '_rsc') return { cacheable: false, reason: 'not-a-page' };
    if (name === 'ha_heatmap') return { cacheable: false, reason: 'heatmap' };
    if (FREE_TEXT_PARAM.test(name) && value.trim() !== '')
      return { cacheable: false, reason: 'search' };
    if (TRACKING_PARAM.test(name)) continue;
    kept.push([name, value]);
  }
  if (kept.length > MAX_PARAMS) return { cacheable: false, reason: 'params' };
  kept.sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
  const renderSearch = kept.length ? `?${new URLSearchParams(kept).toString()}` : '';
  const key = `${host}${req.pathname}${renderSearch}`;
  if (key.length > MAX_KEY_LENGTH) return { cacheable: false, reason: 'params' };
  return { cacheable: true, key, group, ttlSeconds: GROUP_TTL_SECONDS[group], renderSearch };
}

/** PAGE_CACHE_GROUPS: a comma list of group names, or "all". */
export function parseGroups(raw: string | undefined): Set<PageCacheGroup> {
  const names = (raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (names.includes('all')) return new Set(PAGE_CACHE_GROUPS);
  return new Set(PAGE_CACHE_GROUPS.filter((g) => names.includes(g)));
}

export function parseHosts(raw: string | undefined): Set<string> {
  const hosts = (raw ?? 'hireadda.in')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set(hosts);
}
