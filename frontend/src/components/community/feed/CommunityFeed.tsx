'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp } from 'lucide-react';
import Pagination from '@/components/ui/Pagination';
import { useUrlState } from '@/hooks/use-url-state';
import {
  communityApi,
  CommunityError,
  type FeedFacets,
  type FeedFilters as Filters,
  type FeedPage,
  type FeedSummary,
} from '@/lib/community/api';
import { BETWEEN_CARDS, cardsFor, placeCards } from '@/lib/community/cards';
import {
  allowedSorts,
  feedPageHref,
  filterCount,
  filtersOf,
  isPlain,
  NO_FILTERS,
  PAGE_SIZES,
  readFeed,
  requestKey,
  requestOf,
  saveLook,
  sortOf,
  without,
  writeFeed,
  type FeedLook,
  type FeedState,
} from '@/lib/community/feed-state';
import { wantLive } from '@/lib/community/live';
import type { CommunityPageSettings, CommunityPost } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { CardRail, CardSlot, useCards } from '../cards/FeedCards';
import JobAlertsBar from '../cards/JobAlertsBar';
import { useHiddenCards } from '../cards/use-hidden-cards';
import { CommunityUiProvider } from '../CommunityUi';
import PostCard from '../PostCard';
import FeedBanner from './FeedBanner';
import FeedFilters, { FilterDrawer } from './FeedFilters';
import FeedSearch from './FeedSearch';
import {
  CouldNotLoad,
  FeedLoading,
  NothingMatches,
  NothingYet,
  OfflineNote,
  useOffline,
} from './FeedStates';
import { FeedToolbar, FilterChips } from './FeedToolbar';
import { chipsOf } from './filter-names';
import { useNewPosts } from './use-new-posts';

/**
 * The public feed (docs/community-feed/PLAN.md 5.3, 5.8, 5.9). Its first
 * posts are in the page from the server. After that it loads its own, and
 * keeps the search, filters and page in its address.
 *
 * Nothing moves while someone is reading: posts are only added by
 * themselves at the very top. Anywhere else, a button says how many are new.
 */

const FEED_KEY = ['community', 'posts'] as const;
/** The API counts this many new posts, then stops */
const MOST_NEW = 50;

export interface FeedInitial {
  /** The request these answer */
  key: string;
  page: FeedPage;
  facets: FeedFacets;
}

const pageOf = (state: FeedState, size: number) => ({
  queryKey: [...FEED_KEY, requestKey(state, size)],
  queryFn: ({ signal }: { signal?: AbortSignal }) =>
    communityApi.posts(requestOf(state, size), signal),
});

/** A window is open over the page, or someone is using one of the posts */
const isInUse = (list: HTMLElement | null): boolean =>
  document.querySelector('[aria-modal="true"]') !== null ||
  (document.activeElement !== list && Boolean(list?.contains(document.activeElement)));

export default function CommunityFeed({
  settings,
  look: firstLook,
  initial,
  summary,
  openJobs = null,
  preview = false,
  onOff,
}: {
  settings: NonNullable<CommunityPageSettings['page']>;
  look: FeedLook;
  /** From the server; null: the browser loads everything */
  initial: FeedInitial | null;
  summary: FeedSummary | null;
  /** Open jobs on the whole site, for a card */
  openJobs?: number | null;
  /** A staff member's early look, while the feed is off */
  preview?: boolean;
  /** The feed was switched off while the page was open */
  onOff: () => void;
}) {
  const client = useQueryClient();
  const offline = useOffline();
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useUrlState<FeedState>({ read: readFeed, write: writeFeed });
  const [look, setLook] = useState(firstLook);
  const [choosing, setChoosing] = useState(false);

  const filters = useMemo(() => filtersOf(state), [state]);
  const sort = sortOf(state, settings);
  const plain = isPlain(state);
  const key = requestKey(state, look.size);

  const posts = useQuery<FeedPage>({
    ...pageOf(state, look.size),
    initialData: initial?.key === key ? initial.page : undefined,
    // The last posts stay up while the next ones load
    placeholderData: keepPreviousData,
    // Only a person, or a check for new posts, changes what's on the page
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
  const facetsKey = JSON.stringify(filters);
  const facets = useQuery<FeedFacets>({
    queryKey: ['community', 'facets', facetsKey],
    queryFn: ({ signal }) => communityApi.facets(filters, signal),
    initialData: initial?.key === key ? initial.facets : undefined,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const { data } = posts;
  const shown = useMemo<CommunityPost[]>(
    () => (data ? [...data.pinned, ...data.posts] : []),
    [data],
  );

  // All their counts in one request
  useEffect(() => {
    wantLive(shown.map((post) => post.id));
  }, [shown]);

  const cards = useCards(
    settings.cards && !preview,
    { summary, openJobs },
    { filters, facets: facets.data },
  );
  const hiddenCards = useHiddenCards(key);

  const code = posts.error instanceof CommunityError ? posts.error.code : null;
  useEffect(() => {
    if (code === 'COMMUNITY_OFF') onOff();
  }, [code, onOff]);

  // ── Changing what's shown ──

  const toTop = () => listRef.current?.scrollIntoView({ block: 'start' });

  /** New filters start on the first page */
  const apply = useCallback(
    (next: Filters) => setState((now) => ({ ...now, ...next, page: 1, asOf: null })),
    [setState],
  );
  const clear = () => apply(NO_FILTERS);
  /** From the search: what it finds comes into view, with the search still above it */
  const applyFromSearch = (next: Filters) => {
    apply(next);
    searchRef.current?.scrollIntoView({ block: 'start' });
  };
  /** A filter from a card, which goes once it's used: carry on from the top of the posts */
  const applyFromCard = (next: Filters) => {
    apply(next);
    toTop();
    listRef.current?.focus({ preventScroll: true });
  };

  const goTo = (page: number) => {
    setState((now) => ({
      ...now,
      page,
      // The later pages carry on from this one, whatever is posted meanwhile
      asOf: page > 1 && sort === 'newest' ? (data?.asOf ?? now.asOf) : null,
    }));
    toTop();
  };

  const changeLook = (next: FeedLook) => {
    saveLook(next);
    if (next.size !== look.size) {
      setState((now) => ({ ...now, page: 1, asOf: null }));
      toTop();
    }
    setLook(next);
  };

  // ── New posts ──

  /** New ones that were just added, which slide in once */
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (arrived.size === 0) return;
    const timer = setTimeout(() => setArrived(new Set()), 1_000);
    return () => clearTimeout(timer);
  }, [arrived]);
  const [fresh, setFresh] = useState<{ count: number; for: string } | null>(null);
  const looking = useRef(false);
  const lastCount = useRef<{ count: number; for: string } | null>(null);

  /** Load the first page again, and note which of its posts weren't on the page. */
  const showNew = async (): Promise<void> => {
    if (looking.current) return;
    looking.current = true;
    const top: FeedState = {
      ...state,
      sort: sort === 'newest' ? state.sort : 'newest',
      page: 1,
      asOf: null,
    };
    try {
      const before = new Set(shown.map((post) => post.id));
      const next = await client.fetchQuery({ ...pageOf(top, look.size), staleTime: 0 });
      const added = [...next.pinned, ...next.posts].filter((post) => !before.has(post.id));
      setArrived(new Set(added.map((post) => post.id)));
      setFresh(null);
      setState(top);
      void client.invalidateQueries({ queryKey: ['community', 'facets'] });
    } catch {
      // The button stays, or the next check tries again
    } finally {
      looking.current = false;
    }
  };

  const since = data && !posts.isPlaceholderData ? Date.parse(data.asOf) : null;

  useNewPosts(since, (count) => {
    const top = listRef.current?.getBoundingClientRect().top ?? -1;
    const atTop = plain && state.page === 1 && sort === 'newest' && top >= 0;
    if (atTop && !isInUse(listRef.current)) {
      void showNew();
      return;
    }
    const told = lastCount.current;
    if (told?.count === count && told.for === key) return;
    lastCount.current = { count, for: key };
    if (plain) {
      setFresh({ count, for: key });
      return;
    }
    // With a search or filters, only the new ones that match them
    communityApi
      .posts({ ...filters, sort: 'newest', page: 1, size: 20 })
      .then((found) => {
        const matching = found.posts.filter(
          (post) => post.feedAt !== null && Date.parse(post.feedAt) > (since ?? Infinity),
        ).length;
        setFresh(matching > 0 ? { count: matching, for: key } : null);
      })
      .catch(() => {
        lastCount.current = null;
      });
  });

  const waiting = fresh?.for === key ? fresh.count : 0;

  // ── The page ──

  const chips = chipsOf(filters, facets.data);
  const q = state.q.trim();
  const closedCount = state.closed ? 0 : (facets.data?.closed[0]?.count ?? 0);
  const total = data && !posts.isPlaceholderData ? data.total : null;
  const chipTools = {
    q,
    chips,
    onClearSearch: () => apply({ ...filters, q: '' }),
    onRemove: (chip: (typeof chips)[number]) => apply(without(filters, chip.key, chip.value)),
    onClear: clear,
  };

  const body = () => {
    if (!data) {
      return posts.isPending ? (
        <FeedLoading view={look.view} />
      ) : (
        <CouldNotLoad
          message={posts.error?.message ?? 'Please try again.'}
          offline={offline}
          busy={posts.isFetching}
          onRetry={() => void posts.refetch()}
        />
      );
    }
    if (shown.length === 0) {
      return plain ? (
        <NothingYet />
      ) : (
        <NothingMatches
          {...chipTools}
          closed={closedCount}
          onIncludeClosed={() => apply({ ...filters, closed: true })}
        />
      );
    }
    const placed =
      cards && cards !== 'waiting'
        ? placeCards(
            cardsFor(BETWEEN_CARDS, cards.facts).filter((name) => !hiddenCards.before.has(name)),
            {
              posts: shown.length,
              every: settings.cardEvery,
              page: data.page,
              size: look.size,
            },
          )
        : null;
    return (
      <>
        <ul
          aria-busy={posts.isPlaceholderData}
          className={cn(
            'transition-opacity',
            look.view === 'grid' ? 'grid grid-cols-1 gap-4 @[36rem]:grid-cols-2' : 'space-y-4',
            posts.isPlaceholderData && 'opacity-60',
          )}
        >
          {shown.flatMap((post, i) => {
            const card = placed?.get(i + 1);
            return [
              <li
                key={post.id}
                className={cn('min-w-0', arrived.has(post.id) && 'community-arrive')}
              >
                <PostCard post={post} view={look.view} eager={i === 0} />
              </li>,
              card && cards && cards !== 'waiting' && (
                <CardSlot
                  key={`card-${card}`}
                  name={card}
                  cards={cards}
                  hidden={hiddenCards}
                  onApply={applyFromCard}
                  className="col-span-full"
                />
              ),
            ];
          })}
        </ul>
        <Pagination
          className="pt-2"
          currentPage={data.page}
          totalPages={data.pages}
          totalItems={data.total}
          pageSize={look.size}
          pageSizeOptions={[...PAGE_SIZES]}
          onPageChange={goTo}
          // Each page a link to its own address, which search engines follow (5 Dec 2026)
          hrefFor={(page) => feedPageHref(state, page)}
          onPageSizeChange={(size) =>
            changeLook({ ...look, size: PAGE_SIZES.find((n) => n === size) ?? look.size })
          }
        />
      </>
    );
  };

  return (
    <CommunityUiProvider settings={settings}>
      <FeedBanner settings={settings} />
      <section aria-label="Posts" className="px-4 pt-4 pb-6 sm:px-6 sm:pt-5 sm:pb-8 lg:px-8">
        {/* Above the posts and the banner's shadow, so its suggestions open over them */}
        <div ref={searchRef} className="relative z-20 mx-auto mb-5 max-w-7xl scroll-mt-24 sm:mb-6">
          <FeedSearch
            summary={summary}
            filters={filters}
            facets={facets.data}
            onApply={applyFromSearch}
          />
        </div>
        <div
          className={cn(
            'mx-auto grid max-w-7xl grid-cols-1 gap-6',
            cards
              ? 'lg:grid-cols-[260px_minmax(0,1fr)_300px]'
              : 'lg:grid-cols-[260px_minmax(0,1fr)]',
          )}
        >
          <aside aria-label="Filters" className="hidden min-w-0 lg:block">
            <div className="flex items-center justify-between pb-1">
              <h2 className="text-base font-semibold text-[var(--text)]">Filters</h2>
              {filterCount(state) > 0 && (
                <button
                  type="button"
                  onClick={() => apply({ ...NO_FILTERS, q: state.q })}
                  className="text-primary focus-visible:ring-primary/50 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  Clear all
                </button>
              )}
            </div>
            <FeedFilters filters={filters} facets={facets.data} onChange={apply} />
          </aside>

          <div
            ref={listRef}
            tabIndex={-1}
            className="@container min-w-0 scroll-mt-24 space-y-4 outline-none"
          >
            {preview && (
              <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-950">
                This is a private preview for staff. Visitors only see a message until the feed is
                switched on in Settings.
              </p>
            )}
            <FeedToolbar
              total={total}
              filterCount={filterCount(state)}
              sorts={allowedSorts(settings)}
              sort={sort}
              view={look.view}
              onFilters={() => setChoosing(true)}
              onSort={(next) =>
                setState((now) => ({
                  ...now,
                  sort: next === settings.sort ? '' : next,
                  page: 1,
                  asOf: null,
                }))
              }
              onView={(view) => changeLook({ ...look, view })}
            />
            <FilterChips {...chipTools} />
            {offline && data && <OfflineNote />}
            {body()}
          </div>

          {cards && <CardRail cards={cards} onApply={applyFromCard} />}
        </div>
      </section>

      {cards && cards !== 'waiting' && cards.facts.viewer.kind === 'guest' && <JobAlertsBar />}

      {/* Announced when it appears; it never moves the posts */}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-[calc(6rem+var(--launch-bar-h,0px))] z-30 flex justify-center px-4"
      >
        {waiting > 0 && (
          <button
            type="button"
            onClick={() => {
              toTop();
              void showNew();
            }}
            className="animate-slide-down bg-primary hover:bg-primary-hover focus-visible:ring-primary pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold text-white shadow-lg focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
            {waiting > MOST_NEW ? `${MOST_NEW}+` : waiting} new {waiting === 1 ? 'post' : 'posts'}
          </button>
        )}
      </div>

      {choosing && (
        <FilterDrawer
          filters={filters}
          facets={facets.data}
          total={total}
          updating={posts.isFetching}
          onChange={apply}
          onClear={() => apply({ ...NO_FILTERS, q: state.q })}
          onClose={() => setChoosing(false)}
        />
      )}
    </CommunityUiProvider>
  );
}
