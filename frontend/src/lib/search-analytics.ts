/**
 * Search insights from the search pages: each page of results shown and
 * each result opened, reported to `/api/search-events` for the super-admin
 * search insights (backend services/search-events.service.ts).
 *
 * Never throws and never holds the page up: navigator.sendBeacon, or a
 * keepalive fetch where there's none, so a click that opens a page is still
 * counted. Without analytics consent (or with Do Not Track) the report says
 * so and the backend keeps it without the account or session.
 *
 * A search keeps one id across its pages, and for 30 minutes in the tab
 * (sessionStorage), so a result opened after paging, or after coming back
 * from a job page, counts against the search that showed it.
 */
import { hasAnalyticsConsent } from '@/lib/analytics/consent';

export type SearchSurface = 'JOBS' | 'CANDIDATE_JOBS' | 'CANDIDATES' | 'COMPANIES';

const ENDPOINT = '/api/search-events';
const ID_TTL_MS = 30 * 60 * 1000;
const STORE_KEY = 'ha_search_ids';
const STORE_MAX = 50;

type HeldId = { id: string; at: number };

const memory = new Map<string, HeldId>();
/** Pages already reported in this page load: a re-render isn't another search */
const reported = new Set<string>();

const isBrowser = () => typeof window !== 'undefined';

/**
 * The same search however its filters were written: keys sorted, paging and
 * empty values left out, values compared without case.
 */
export function searchKeyOf(filters: Record<string, unknown>): string {
  const skip = new Set(['page', 'limit', 'cursor', 'from', 'size']);
  const entries = Object.entries(filters)
    .filter(([k, v]) => !skip.has(k) && v !== undefined && v !== null && v !== '')
    .map(
      ([k, v]) =>
        [
          k,
          Array.isArray(v)
            ? v
                .map((x) => String(x).trim().toLowerCase())
                .sort()
                .join(',')
            : String(v).trim().toLowerCase(),
        ] as const,
    )
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  } catch {
    return '';
  }
}

function readStore(): Record<string, HeldId> {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, HeldId>): void {
  try {
    const kept = Object.entries(store)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, STORE_MAX);
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Storage off or full: the in-memory id still holds for this page
  }
}

/** A search's id: the same while its filters stay the same, for 30 minutes. */
export function searchIdFor(surface: SearchSurface, key: string): string {
  if (!isBrowser()) return '';
  const k = `${surface}:${key}`;
  const now = Date.now();
  const store = readStore();
  const held = store[k] ?? memory.get(k);
  const id = held && now - held.at < ID_TTL_MS ? held.id : newId();
  if (!id) return '';
  const entry = { id, at: now };
  memory.set(k, entry);
  store[k] = entry;
  writeStore(store);
  return id;
}

function send(events: Array<Record<string, unknown>>): void {
  if (!isBrowser() || events.length === 0) return;
  try {
    const body = JSON.stringify({ events });
    const blob = new Blob([body], { type: 'application/json' });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(ENDPOINT, blob)) return;
    void fetch(ENDPOINT, {
      method: 'POST',
      body,
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => undefined);
  } catch {
    // Reporting never fails a search
  }
}

const anonymous = () => {
  try {
    return !hasAnalyticsConsent();
  } catch {
    return true;
  }
};

/** Not a filter: the words and place (reported apart), paging, order, and where the person is. */
const NOT_A_FILTER = new Set([
  'q',
  'keyword',
  'location',
  // The picked places' ids: the place is reported as `location`'s entries
  'place',
  'page',
  'limit',
  'cursor',
  'from',
  'size',
  'sortBy',
  'latitude',
  'longitude',
  'personalized',
]);
const MAX_FILTERS = 30;

/**
 * The filters a search ran with besides its words and place, a landing
 * page's own included ("company", "role"), as search insights show them
 * ("meesho · Ludhiana · Meesho › Logistics · 0–1 yrs"). A "near me" search
 * is kept as `nearMe` and its radius, never the point.
 */
export function searchFiltersOf(filters: Record<string, unknown>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, raw] of Object.entries(filters)) {
    if (NOT_A_FILTER.has(name) || raw === undefined || raw === null || raw === '') continue;
    const value = (Array.isArray(raw) ? raw.join(',') : String(raw)).trim().slice(0, 200);
    if (value && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)) kept[name] = value;
  }
  if (filters.latitude && filters.longitude) kept.nearMe = 'true';
  else delete kept.radiusKm;
  return Object.fromEntries(Object.entries(kept).slice(0, MAX_FILTERS));
}

/** A page of results was shown (once per search and page in a page load). */
export function reportSearchShown(e: {
  surface: SearchSurface;
  searchId: string;
  query?: string | null;
  location?: string | null;
  resultCount: number;
  page: number;
  correctedQuery?: string | null;
  relaxed?: boolean;
  personalized?: boolean;
  /** The filters it ran with besides its words and place (searchFiltersOf) */
  filters?: Record<string, string>;
  /** Found nothing: what its words find alone, with no filter (the response's `wordsAlone`) */
  wordsAlone?: number | null;
}): void {
  if (!e.searchId) return;
  const k = `${e.searchId}:${e.page}`;
  if (reported.has(k)) return;
  reported.add(k);
  send([
    {
      kind: 'SEARCH',
      surface: e.surface,
      searchId: e.searchId,
      query: e.query?.trim() || undefined,
      location: e.location?.trim() || undefined,
      resultCount: Math.max(0, Math.round(e.resultCount || 0)),
      page: Math.max(1, Math.round(e.page || 1)),
      correctedQuery: e.correctedQuery || undefined,
      relaxed: e.relaxed === true,
      personalized: e.personalized === true,
      filters: e.filters ?? {},
      ...(typeof e.wordsAlone === 'number' && e.resultCount === 0
        ? { wordsAlone: Math.max(0, Math.round(e.wordsAlone)) }
        : {}),
      // The page the results are on ("/companies/meesho/jobs"), without its query
      path: window.location.pathname.slice(0, 200),
      anonymous: anonymous(),
    },
  ]);
}

/** A result was opened from the results (its place counts earlier pages: 1 = first). */
export function reportResultOpened(e: {
  surface: SearchSurface;
  searchId: string;
  resultId: string;
  position: number;
  page?: number;
}): void {
  if (!e.searchId || !e.resultId || !(e.position >= 1)) return;
  send([
    {
      kind: 'CLICK',
      surface: e.surface,
      searchId: e.searchId,
      resultId: e.resultId,
      position: Math.round(e.position),
      page: e.page ? Math.max(1, Math.round(e.page)) : undefined,
      anonymous: anonymous(),
    },
  ]);
}

/** "How relevant do you find these jobs?": 1 not useful, 2 neutral, 3 very useful */
export type RelevanceRating = 1 | 2 | 3;

/**
 * How relevant a search's results felt, answered on the page (12 Nov 2026).
 * It rates the search the page reported (the same id its filters give, as
 * useSearchReporting has it), once per search in a page load.
 */
export function reportSearchFeedback(e: {
  surface: SearchSurface;
  /** The page's filters, exactly as passed to useSearchReporting */
  filters: Record<string, unknown>;
  rating: RelevanceRating;
  query?: string | null;
  location?: string | null;
  resultCount: number;
  page: number;
}): void {
  const searchId = searchIdFor(e.surface, searchKeyOf(e.filters));
  if (!searchId) return;
  const k = `feedback:${searchId}`;
  if (reported.has(k)) return;
  reported.add(k);
  send([
    {
      kind: 'FEEDBACK',
      surface: e.surface,
      searchId,
      rating: e.rating,
      query: e.query?.trim() || undefined,
      location: e.location?.trim() || undefined,
      resultCount: Math.max(0, Math.round(e.resultCount || 0)),
      page: Math.max(1, Math.round(e.page || 1)),
      anonymous: anonymous(),
    },
  ]);
}

/**
 * Click handlers for a result's wrapper: a link or button inside it that
 * opens the result (anything marked `data-result-open`, or a plain link)
 * counts as opening it, middle-clicks and Ctrl/⌘-clicks included. Buttons
 * that only save or share don't count.
 */
export function resultOpenHandlers(report: () => void) {
  const handle = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    const opener = el?.closest?.('[data-result-open], a[href]');
    if (!opener || opener.closest('[data-result-ignore]')) return;
    report();
  };
  return {
    onClickCapture: (e: { target: EventTarget | null }) => handle(e.target),
    onAuxClickCapture: (e: { target: EventTarget | null; button?: number }) => {
      if (e.button === 1) handle(e.target);
    },
  };
}
