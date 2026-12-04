import { COMMUNITY_SETTINGS_TAG, COMMUNITY_TAG, communityPostTag } from '@/lib/cache-tags';
import { serverRenderHeaders } from '@/lib/server-api';
import { feedParams, type FeedFacets, type FeedPage, type FeedSummary, type PostPage } from './api';
import { filtersOf, isPlain, requestKey, type FeedState } from './feed-state';
import type { CommunityPageSettings, CommunityPost } from './types';

/**
 * The feed's data for pages made on the server (docs/community-feed/PLAN.md
 * 5.3, 7.5). Only for server code.
 *
 * The usual pages are kept, and dropped within seconds of any change
 * (cache-handler.cjs). Searches and filters aren't: anyone can ask for any
 * mix of them, and what's kept is shared by every server.
 *
 * Something that fails is an error, never "no posts" or "not found". During
 * a deploy an older API doesn't know these addresses and answers 404, so
 * only the API's own code for a missing post means one.
 */

const API =
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

type Keep = { revalidate: number; tags: string[] } | null;

const ask = (path: string, keep: Keep): Promise<Response> =>
  fetch(`${API}/public/community${path}`, {
    headers: serverRenderHeaders(),
    ...(keep ? { next: keep } : { cache: 'no-store' as const }),
  });

async function read<T>(path: string, keep: Keep): Promise<T> {
  const res = await ask(path, keep);
  if (!res.ok) throw new Error(`Community feed: the API answered ${res.status}`);
  return ((await res.json()) as { data: T }).data;
}

/** Whether the feed is on, and how it's set up. Only links to it need switch.ts instead. */
export const fetchCommunitySettings = (): Promise<CommunityPageSettings> =>
  read('/settings', { revalidate: 300, tags: [COMMUNITY_SETTINGS_TAG] });

const FEED_TAGS = [COMMUNITY_TAG, COMMUNITY_SETTINGS_TAG];
const KEPT_PAGES = 3;

/** One page of the feed, and its filters' choices */
export async function fetchFeed(
  state: FeedState,
  size: number,
): Promise<{ page: FeedPage; facets: FeedFacets }> {
  const plain = isPlain(state);
  const keep = (kept: boolean): Keep => (kept ? { revalidate: 60, tags: FEED_TAGS } : null);
  const [page, facets] = await Promise.all([
    read<FeedPage>(
      `/posts?${requestKey(state, size)}`,
      keep(plain && !state.asOf && state.page <= KEPT_PAGES),
    ),
    read<FeedFacets>(`/facets?${feedParams(filtersOf(state))}`, keep(plain)),
  ]);
  return { page, facets };
}

/** The feed's numbers. Null when they can't be read: the page does without them. */
export const fetchSummary = (): Promise<FeedSummary | null> =>
  read<FeedSummary>('/summary', { revalidate: 300, tags: FEED_TAGS }).catch(() => null);

/** A post as the RSS, Atom and JSON feeds list it: never any contact details */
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

/** The newest open posts, for those feeds. Null: the feed is off. */
export async function fetchEntries(): Promise<FeedEntry[] | null> {
  const res = await ask('/latest', { revalidate: 300, tags: FEED_TAGS });
  const body = (await res.json().catch(() => null)) as {
    data?: { entries: FeedEntry[] };
    error?: { code?: string };
  } | null;
  if (res.ok && body?.data) return body.data.entries;
  if (body?.error?.code === 'COMMUNITY_OFF') return null;
  throw new Error(`Community feed: the API answered ${res.status}`);
}

export type PostResult =
  | ({ kind: 'post' } & PostPage)
  /** It was archived, deleted or hidden, or never was */
  | { kind: 'gone' }
  /** The feed is off */
  | { kind: 'off' };

export async function fetchPost(slug: string): Promise<PostResult> {
  const res = await ask(`/posts/${encodeURIComponent(slug)}`, {
    revalidate: 60,
    tags: [communityPostTag(slug), COMMUNITY_SETTINGS_TAG],
  });
  const body = (await res.json().catch(() => null)) as {
    data?: PostPage;
    error?: { code?: string };
  } | null;
  if (res.ok && body?.data) return { kind: 'post', ...body.data };
  if (body?.error?.code === 'COMMUNITY_POST_NOT_FOUND') return { kind: 'gone' };
  if (body?.error?.code === 'COMMUNITY_OFF') return { kind: 'off' };
  throw new Error(`Community post: the API answered ${res.status}`);
}

/** Open posts like one; none when they can't be read. */
export const fetchSimilar = (slug: string): Promise<CommunityPost[]> =>
  read<{ posts: CommunityPost[] }>(`/posts/${encodeURIComponent(slug)}/similar`, {
    revalidate: 300,
    tags: [COMMUNITY_TAG, communityPostTag(slug)],
  }).then(
    ({ posts }) => posts,
    () => [],
  );
