'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileQuestion } from 'lucide-react';
import { buttonVariants } from '@/components/ui/Button';
import { useListHref } from '@/hooks/use-url-state';
import { communityApi, CommunityError } from '@/lib/community/api';
import { BETWEEN_CARDS, cardsFor, type BetweenCard } from '@/lib/community/cards';
import { wantLive } from '@/lib/community/live';
import type { CommunityPageSettings, CommunityPost } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { CardRail, CardSlot, useCards, type CardData, type Cards } from '../cards/FeedCards';
import JobAlertsBar from '../cards/JobAlertsBar';
import { useHiddenCards, type HiddenCards } from '../cards/use-hidden-cards';
import { CommunityUiProvider } from '../CommunityUi';
import { OffLinks, useSharedVisit } from '../feed/FeedHome';
import { CouldNotLoad, FeedOff, OfflineNote, PostSkeleton, useOffline } from '../feed/FeedStates';
import { useEarlyLook } from '../feed/use-early-look';
import PostCard from '../PostCard';

/** A post's own page (docs/community-feed/PLAN.md 5.11). */

type Page = NonNullable<CommunityPageSettings['page']>;

/** Back to the feed, with the search and filters it was left with */
function BackToFeed() {
  const href = useListHref('/community');
  return (
    <Link
      href={href}
      className="text-primary focus-visible:ring-primary/50 inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
    >
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" /> Back to the feed
    </Link>
  );
}

/** Open posts like the one on the page */
function Similar({ posts, title }: { posts: CommunityPost[]; title: string }) {
  if (posts.length === 0) return null;
  return (
    <section aria-labelledby="similar-posts" className="@container space-y-4">
      <h2 id="similar-posts" className="text-lg font-bold text-[var(--text)]">
        {title}
      </h2>
      <ul className="grid grid-cols-1 gap-4">
        {posts.map((post) => (
          <li key={post.id} className="min-w-0">
            <PostCard post={post} view="compact" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The first cards this person sees. Narrower screens have them below the post, instead of a rail. */
const firstCards = (cards: Cards | 'waiting' | null, hidden: HiddenCards): BetweenCard[] =>
  cards && cards !== 'waiting'
    ? cardsFor(BETWEEN_CARDS, cards.facts).filter((name) => !hidden.before.has(name))
    : [];

function SmallScreenCard({
  name,
  cards,
  hidden,
}: {
  name: BetweenCard | undefined;
  cards: Cards | 'waiting' | null;
  hidden: HiddenCards;
}) {
  if (!name || !cards || cards === 'waiting') return null;
  return <CardSlot as="div" name={name} cards={cards} hidden={hidden} className="lg:hidden" />;
}

function Frame({
  settings,
  ids,
  cards = null,
  children,
}: {
  settings: Page;
  /** The posts on the page, to load all their counts together */
  ids: string[];
  cards?: Cards | 'waiting' | null;
  children: ReactNode;
}) {
  const key = ids.join(',');
  useEffect(() => {
    wantLive(key ? key.split(',') : []);
  }, [key]);
  return (
    <CommunityUiProvider settings={settings}>
      <div className="under-public-header bg-[var(--bg)]">
        <div
          className={cn(
            'mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8',
            cards && 'lg:grid-cols-[minmax(0,1fr)_300px]',
          )}
        >
          <div className="mx-auto w-full max-w-3xl min-w-0 space-y-6">{children}</div>
          {cards && <CardRail cards={cards} />}
        </div>
      </div>
      {cards && cards !== 'waiting' && cards.facts.viewer.kind === 'guest' && <JobAlertsBar />}
    </CommunityUiProvider>
  );
}

const NO_DATA: CardData = { summary: null, openJobs: null };

export default function PostPageView({
  post,
  similar,
  settings,
  cardData = NO_DATA,
  preview = false,
}: {
  post: CommunityPost;
  similar: CommunityPost[];
  settings: Page;
  cardData?: CardData;
  /** A staff member's early look, while the feed is off */
  preview?: boolean;
}) {
  useSharedVisit();
  const offline = useOffline();
  const cards = useCards(settings.cards && !preview, cardData, null);
  const hidden = useHiddenCards(post.id);
  const [first, second] = firstCards(cards, hidden);
  return (
    <Frame settings={settings} ids={[post.id, ...similar.map((p) => p.id)]} cards={cards}>
      <BackToFeed />
      {preview && (
        <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-950">
          This is a private preview for staff. Visitors can’t see it until the feed is switched on
          in Settings.
        </p>
      )}
      {offline && <OfflineNote />}
      <PostCard post={post} page eager />
      <SmallScreenCard name={first} cards={cards} hidden={hidden} />
      <Similar posts={similar} title={post.closed ? 'Open posts like this one' : 'Similar posts'} />
      {similar.length > 0 && <SmallScreenCard name={second} cards={cards} hidden={hidden} />}
    </Frame>
  );
}

/** A post's page while the feed is off: the message, or a staff member's early look */
export function PostClosed({ slug, message }: { slug: string; message: string }) {
  const early = useEarlyLook();
  const offline = useOffline();
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ['community', 'post', slug],
    queryFn: async ({ signal }) => {
      const [page, like] = await Promise.all([
        communityApi.post(slug, signal),
        communityApi.similar(slug, signal).catch(() => ({ posts: [] })),
      ]);
      return { post: page.post, similar: like.posts };
    },
    enabled: early !== null,
    retry: 1,
    staleTime: 30_000,
  });

  if (!early) {
    return (
      <FeedOff message={message}>
        <OffLinks />
      </FeedOff>
    );
  }
  if (data) {
    return <PostPageView post={data.post} similar={data.similar} settings={early} preview />;
  }
  if (error instanceof CommunityError && error.code === 'COMMUNITY_POST_NOT_FOUND') {
    return <PostGone slug={slug} />;
  }
  return (
    <Frame settings={early} ids={[]}>
      {isPending ? (
        <div role="status">
          <span className="sr-only">Opening the post</span>
          <PostSkeleton />
        </div>
      ) : (
        <CouldNotLoad
          message={error?.message ?? 'Please try again.'}
          offline={offline}
          busy={isFetching}
          onRetry={() => void refetch()}
        />
      )}
    </Frame>
  );
}

/**
 * A post that was archived or deleted, or never was. They all look the same
 * here, and the page is a real 404, so search engines remove it.
 */
export function PostGone({ slug }: { slug: string }) {
  const settings = useQuery({
    queryKey: ['community', 'settings'],
    queryFn: ({ signal }) => communityApi.settings(signal),
    staleTime: 60_000,
    retry: 1,
  });
  const page = settings.data?.page ?? null;
  const similar = useQuery({
    queryKey: ['community', 'similar', slug],
    queryFn: ({ signal }) => communityApi.similar(slug, signal),
    enabled: page !== null,
    staleTime: 60_000,
    retry: 1,
  });
  const cards = useCards(page?.cards ?? false, NO_DATA, null);
  const hidden = useHiddenCards(slug);

  const message = (
    <div className="rounded-xl border border-[var(--border)] bg-white px-4 py-10 text-center shadow-sm sm:px-8">
      <div className="bg-primary-light mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full">
        <FileQuestion className="text-primary h-8 w-8" aria-hidden="true" />
      </div>
      <h1 className="text-2xl font-bold text-[var(--text)]">This post is no longer available</h1>
      <p className="mx-auto mt-2 max-w-md text-[var(--text-secondary)]">
        It may have been filled or removed. There may be others like it on the feed.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/community" className={buttonVariants({ variant: 'primary' })}>
          See the latest posts
        </Link>
      </div>
    </div>
  );

  if (!page) {
    return (
      <div className="under-public-header bg-[var(--bg)]">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">{message}</div>
      </div>
    );
  }
  const posts = similar.data?.posts ?? [];
  return (
    <Frame settings={page} ids={posts.map((p) => p.id)} cards={cards}>
      {message}
      <SmallScreenCard name={firstCards(cards, hidden)[0]} cards={cards} hidden={hidden} />
      <Similar posts={posts} title="Open posts you may like" />
    </Frame>
  );
}
