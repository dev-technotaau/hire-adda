import type { UrlPatch } from '@/hooks/use-url-state';
import { feedParams, type FeedFilters, type FeedQuery } from './api';
import {
  COMMUNITY_SORTS,
  COMMUNITY_VIEWS,
  type CommunityPageSettings,
  type CommunitySort,
  type CommunityView,
} from './types';

/**
 * What the feed shows, as its address says it (docs/community-feed/PLAN.md
 * 5.8): the search, filters, sort and page. So a link opens the same posts,
 * and Back returns to them. Anything that isn't one is left out, as the API
 * does (backend community/feed-filters.ts).
 *
 * How someone likes to see posts (full, compact or a grid, and how many) is
 * theirs, not the link's: it's kept in a cookie, so the server's first page
 * is already right and nothing moves.
 */

export interface FeedState extends FeedFilters {
  /** Empty: the feed's usual order */
  sort: CommunitySort | '';
  page: number;
  /** With Newest, from page 2: the pages as they were when page 1 loaded */
  asOf: string | null;
}

export type FilterKey = Exclude<keyof FeedFilters, 'q'>;

export const NO_FILTERS: FeedFilters = {
  q: '',
  type: '',
  place: [],
  role: [],
  industry: [],
  experience: [],
  pay: 0,
  jobType: [],
  workMode: [],
  shift: [],
  education: [],
  walkIn: '',
  label: [],
  tag: [],
  publisher: [],
  contact: [],
  media: false,
  posted: '',
  closed: false,
};

/** The filters, in the order they're shown */
export const FILTER_KEYS: readonly FilterKey[] = [
  'type',
  'place',
  'role',
  'experience',
  'pay',
  'walkIn',
  'posted',
  'jobType',
  'workMode',
  'shift',
  'education',
  'industry',
  'label',
  'tag',
  'contact',
  'media',
  'publisher',
  'closed',
];

const MOST_VALUES = 12;
const LISTS = [
  'place',
  'role',
  'industry',
  'experience',
  'jobType',
  'workMode',
  'shift',
  'education',
  'label',
  'tag',
  'publisher',
  'contact',
] as const satisfies readonly FilterKey[];

const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | '' =>
  (allowed as readonly (string | null)[]).includes(value) ? (value as T) : '';

const whole = (value: string | null): number =>
  value !== null && /^\d{1,9}$/.test(value) ? Number(value) : 0;

/** What an address asks for */
export function readFeed(params: URLSearchParams): FeedState {
  const state: FeedState = { ...NO_FILTERS, sort: '', page: 1, asOf: null };
  state.q = (params.get('q') ?? '').slice(0, 200);
  state.type = oneOf(params.get('type'), ['SOCIAL', 'REQUIREMENT']);
  state.walkIn = oneOf(params.get('walkIn'), ['any', 'week', 'today']);
  state.posted = oneOf(params.get('posted'), ['today', '3', '7', '30']);
  for (const key of LISTS) {
    const values = params.getAll(key).map((v) => v.trim().slice(0, 120));
    state[key] = [...new Set(values)].filter(Boolean).slice(0, MOST_VALUES);
  }
  state.pay = whole(params.get('pay'));
  state.media = params.get('media') === '1';
  state.closed = params.get('closed') === '1';
  state.sort = oneOf(params.get('sort'), COMMUNITY_SORTS);
  state.page = Math.max(1, whole(params.get('page')));
  const asOf = params.get('asOf');
  state.asOf =
    state.page > 1 && asOf && !Number.isNaN(Date.parse(asOf)) ? new Date(asOf).toISOString() : null;
  return state;
}

/** A state as it goes in the address: what's usual is left out. */
export function writeFeed(state: FeedState): UrlPatch {
  const patch: Record<string, string | string[] | null> = {
    q: state.q.trim() || null,
    sort: state.sort || null,
    page: state.page > 1 ? String(state.page) : null,
    asOf: state.page > 1 ? state.asOf : null,
  };
  for (const key of FILTER_KEYS) {
    const value = state[key];
    if (Array.isArray(value)) patch[key] = value.length > 0 ? value : null;
    else if (value === true) patch[key] = '1';
    else patch[key] = value ? String(value) : null;
  }
  return patch;
}

export const hasFilter = (state: FeedFilters, key: FilterKey): boolean => {
  const value = state[key];
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
};

/** How many filters are set, besides the search */
export const filterCount = (state: FeedFilters): number =>
  FILTER_KEYS.filter((key) => hasFilter(state, key)).length;

/** Nothing is searched for or filtered */
export const isPlain = (state: FeedFilters): boolean =>
  state.q.trim() === '' && filterCount(state) === 0;

/** A filter off again */
export const without = (state: FeedFilters, key: FilterKey, value?: string): FeedFilters => {
  const now = state[key];
  const next = Array.isArray(now) && value !== undefined ? now.filter((v) => v !== value) : [];
  return { ...state, [key]: Array.isArray(now) ? next : NO_FILTERS[key] };
};

/** Only the search and filters */
export const filtersOf = (state: FeedFilters): FeedFilters =>
  Object.fromEntries(
    Object.keys(NO_FILTERS).map((key) => [key, state[key as keyof FeedFilters]]),
  ) as unknown as FeedFilters;

/** The sort in use: only one that Settings still allows (backend `sortFor`) */
export function sortOf(
  state: FeedState,
  page: NonNullable<CommunityPageSettings['page']>,
): CommunitySort {
  const allowed = allowedSorts(page);
  if (state.sort && allowed.includes(state.sort)) return state.sort;
  return allowed.includes(page.sort) ? page.sort : 'newest';
}

export const allowedSorts = (page: NonNullable<CommunityPageSettings['page']>): CommunitySort[] =>
  COMMUNITY_SORTS.filter(
    (sort) =>
      (sort !== 'useful' || page.reactions.useful) && (sort !== 'shared' || page.reactions.share),
  );

/** What's asked of the API for a state. The same one is always written the same way. */
export const requestOf = (state: FeedState, size: number): Partial<FeedQuery> => ({
  ...state,
  q: state.q.trim(),
  sort: state.sort || undefined,
  asOf: state.page > 1 ? state.asOf : null,
  size,
});

export const requestKey = (state: FeedState, size: number): string =>
  feedParams(requestOf(state, size)).toString();

/**
 * A page of the feed as it's shown, at its own address (5 Dec 2026): its
 * search, filters and order, and the page number from page 2. Never its
 * `asOf`: a link is to the page as it is when opened.
 */
export function feedPageHref(state: FeedState, page: number): string {
  const params = feedParams({
    ...filtersOf(state),
    q: state.q.trim(),
    sort: state.sort || undefined,
  });
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/community?${query}` : '/community';
}

/** An address on the feed for some filters: links, quick picks and hashtags */
export function feedHref(filters: Partial<FeedFilters>): string {
  const params = feedParams(filters).toString();
  return params ? `/community?${params}` : '/community';
}

// ── How someone likes to see it ───────────────────────────────────────

export const PAGE_SIZES = [10, 20, 50] as const;

export interface FeedLook {
  view: CommunityView;
  size: (typeof PAGE_SIZES)[number];
}

/** Kept for a year. In the Cookie Policy (app/cookie-policy). */
export const LOOK_COOKIE = 'ha_community_look';

/** Someone's choice, over the feed's usual look. */
export function readLook(
  cookie: string | undefined,
  page: NonNullable<CommunityPageSettings['page']>,
): FeedLook {
  const [view, size] = (cookie ?? '').split('-');
  return {
    view: COMMUNITY_VIEWS.find((v) => v === view) ?? page.view,
    size: PAGE_SIZES.find((n) => String(n) === size) ?? page.pageSize,
  };
}

export function saveLook({ view, size }: FeedLook): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LOOK_COOKIE}=${view}-${size}; Path=/community; Max-Age=31536000; SameSite=Lax${secure}`;
}
