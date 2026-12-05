import type {
  CommunityPageSettings,
  CommunityPost,
  CommunitySort,
  NotUsefulReason,
  PostLive,
  ReportReason,
  ShareChannel,
} from './types';

/**
 * The public community feed's API, as the browser calls it (backend
 * routes/public-community.routes.ts; docs/community-feed/PLAN.md 7.7).
 * Nobody needs an account. The browser's random code (visitor.ts) only ever
 * goes in a request's body, never in an address.
 */

const BASE = '/api/proxy/public/community';

export class CommunityError extends Error {
  constructor(
    message: string,
    /** 0: there's no connection */
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
    this.name = 'CommunityError';
  }
}

const OFFLINE = 'You’re offline. Check your connection, then try again.';
const BUSY = 'Something went wrong on our side. Please try again.';

async function request<T>(path: string, init: RequestInit & { body?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch (err) {
    if ((err as { name?: string }).name === 'AbortError') throw err;
    throw new CommunityError(OFFLINE, 0, null);
  }
  const body = (await res.json().catch(() => null)) as {
    data?: T;
    message?: string;
    error?: { message?: string; code?: string };
  } | null;
  if (!res.ok) {
    // Only our own errors are written for people to read
    const message = res.status < 500 ? (body?.error?.message ?? body?.message) : undefined;
    throw new CommunityError(message ?? BUSY, res.status, body?.error?.code ?? null);
  }
  return body?.data as T;
}

const post = <T>(path: string, body: object, init: RequestInit = {}) =>
  request<T>(path, { ...init, method: 'POST', body: JSON.stringify(body) });

/** What the feed can be filtered by. Lists hold any of their values. */
export interface FeedFilters {
  q: string;
  type: '' | 'SOCIAL' | 'REQUIREMENT';
  place: string[];
  role: string[];
  industry: string[];
  /** Years, and "FRESHER" */
  experience: string[];
  /** The least pay, in rupees a year; 0: any */
  pay: number;
  jobType: string[];
  workMode: string[];
  shift: string[];
  education: string[];
  walkIn: '' | 'any' | 'week' | 'today';
  label: string[];
  tag: string[];
  publisher: string[];
  contact: string[];
  media: boolean;
  posted: '' | 'today' | '3' | '7' | '30';
  closed: boolean;
}

export interface FeedQuery extends FeedFilters {
  sort: CommunitySort;
  page: number;
  size: number;
  /** With Newest sorting: the pages as they were then, so new posts don't move them */
  asOf: string | null;
}

export interface FeedPage {
  /** At the top of the first page, when nothing is searched for or filtered */
  pinned: CommunityPost[];
  posts: CommunityPost[];
  total: number;
  page: number;
  pages: number;
  size: number;
  asOf: string;
}

export interface FacetValue {
  value: string;
  label: string;
  count: number;
}

/** Each filter's choices: only ones that match at least one post */
export type FeedFacets = Record<
  | 'type'
  | 'place'
  | 'role'
  | 'industry'
  | 'experience'
  | 'pay'
  | 'jobType'
  | 'workMode'
  | 'shift'
  | 'education'
  | 'walkIn'
  | 'label'
  | 'tag'
  | 'publisher'
  | 'contact'
  | 'media'
  | 'posted'
  | 'closed',
  FacetValue[]
>;

export interface FeedSummary {
  /** Posts in the last 7 days, and the roles and cities in open ones */
  postsThisWeek: number;
  openRoles: number;
  cities: number;
  /** Open posts with a walk-in in the next 7 days */
  walkIns: number;
  /** Open posts that say "Urgent" */
  urgent: number;
  popular: {
    places: FacetValue[];
    roles: FacetValue[];
    tags: FacetValue[];
  };
  /** Premium features the cards may mention: switched on, and ready to use */
  offers: { interviewQuestions: boolean; anonymousProfile: boolean };
}

export interface PostPage {
  post: CommunityPost;
  /** For link previews and search engines: never a contact detail, whatever Settings says */
  about: { title: string; text: string };
  /** Search engines may list its page (D8) */
  listed: boolean;
  /** The picture link previews show, when the post has no photo of its own */
  picture: string | null;
  /**
   * Its Vimeo link's picture, which search engines need to list the video (4
   * Dec 2026). Null without one, until Vimeo answers, and from an API from before.
   */
  videoPicture?: string | null;
}

/** A filter as it goes in an address: lists as repeated values, defaults left out */
export function feedParams(query: Partial<FeedQuery>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) value.forEach((v) => params.append(key, v));
    else if (value === true) params.set(key, '1');
    else if (typeof value === 'number' ? value > 0 : value) params.set(key, String(value));
  }
  return params;
}

export const communityApi = {
  settings: (signal?: AbortSignal) =>
    request<CommunityPageSettings>('/settings', { signal, cache: 'no-store' }),
  posts: (query: Partial<FeedQuery>, signal?: AbortSignal) =>
    request<FeedPage>(`/posts?${feedParams(query)}`, { signal, cache: 'no-store' }),
  facets: (query: Partial<FeedQuery>, signal?: AbortSignal) =>
    request<FeedFacets>(`/facets?${feedParams(query)}`, { signal }),
  summary: (signal?: AbortSignal) => request<FeedSummary>('/summary', { signal }),
  /** How many posts have come since the newest one a page has */
  newSince: (since: number, signal?: AbortSignal) =>
    request<{ count: number; newest: number }>(`/new?since=${since}`, {
      signal,
      cache: 'no-store',
    }),
  post: (slug: string, signal?: AbortSignal) =>
    request<PostPage>(`/posts/${encodeURIComponent(slug)}`, { signal, cache: 'no-store' }),
  similar: (slug: string, signal?: AbortSignal) =>
    request<{ posts: CommunityPost[] }>(`/posts/${encodeURIComponent(slug)}/similar`, { signal }),

  // ── What people do ──
  live: (ids: string[], visitor: string | null) =>
    post<Record<string, PostLive>>('/live', { ids, visitor }),
  react: (
    id: string,
    body: {
      visitor: string;
      value: 'USEFUL' | 'NOT_USEFUL' | null;
      reason?: NotUsefulReason | null;
    },
    check?: string,
  ) => post<PostLive>(`/actions/${id}/reaction`, body, checked(check)),
  vote: (id: string, body: { visitor: string; options: string[] }, check?: string) =>
    post<PostLive>(`/actions/${id}/vote`, body, checked(check)),
  contact: (id: string, visitor: string | null, check?: string) =>
    post<CommunityPost>(`/actions/${id}/contact`, { visitor }, checked(check)),
  share: (id: string, body: { code: string; channel: ShareChannel }) =>
    post<{ recorded: boolean }>(`/actions/${id}/share`, body, { keepalive: true }),
  report: (
    id: string,
    body: { visitor: string; reason: ReportReason; details: string; email: string },
    check?: string,
  ) => post<{ received: true }>(`/actions/${id}/report`, body, checked(check)),
  opened: (code: string) => post<{ recorded: boolean }>('/opened', { code }, { keepalive: true }),
  feedback: (rating: 1 | 2 | 3, filtered: boolean) =>
    post<{ received: true }>('/feedback', { rating, filtered }),
};

/** A Turnstile answer, when the API has asked for one */
const checked = (token: string | undefined): RequestInit =>
  token ? { headers: { 'cf-turnstile-response': token } } : {};

/** The API wants to check it's a person first (Turnstile) */
export const needsCheck = (err: unknown): boolean =>
  err instanceof CommunityError && err.code === 'COMMUNITY_CHECK_NEEDED';

// ── Views and clicks ──────────────────────────────────────────────────

export type PostEventType = 'view' | 'call' | 'whatsapp' | 'email' | 'apply' | 'link';

interface PostEvent {
  id: string;
  type: PostEventType;
}

const MOST = 40;
let events: PostEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Send what has been collected. A beacon still goes as the page closes. If
 * it can't be sent, these just aren't counted.
 */
function sendEvents(): void {
  clearTimeout(timer);
  timer = undefined;
  while (events.length > 0) {
    const body = JSON.stringify({ events: events.splice(0, MOST) });
    const url = `${BASE}/events`;
    try {
      const sent = navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }));
      if (sent) continue;
      void fetch(url, {
        method: 'POST',
        body,
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
      }).catch(() => undefined);
    } catch {
      events = [];
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', sendEvents);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendEvents();
  });
}

/** Count something on a post. They're sent together every few seconds. */
export function countEvent(id: string, type: PostEventType): void {
  events.push({ id, type });
  if (events.length >= MOST) sendEvents();
  else timer ??= setTimeout(sendEvents, 4_000);
}
