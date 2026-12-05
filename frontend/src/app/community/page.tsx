import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import FaqSection from '@/components/common/FaqSection';
import { PaginationLinks } from '@/components/common/SEO';
import FeedFileLinks from '@/components/community/FeedFileLinks';
import { FeedClosed, FeedOpen } from '@/components/community/feed/FeedHome';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import { communityFaqs } from '@/lib/community/faqs';
import { LOOK_COOKIE, readFeed, readLook, requestKey } from '@/lib/community/feed-state';
import { feedJsonLd, feedMetadata, feedPageUrl, offMetadata, pageLinks } from '@/lib/community/seo';
import { fetchCommunitySettings, fetchFeed, fetchSummary } from '@/lib/community/server';
import { fetchPublicCounts } from '@/lib/public-counts';

/**
 * The public community feed (docs/community-feed/PLAN.md 5). Its first page
 * of posts is in the HTML. If the API can't be reached, this is an error
 * (error.tsx), never an empty feed.
 */

type Search = Promise<Record<string, string | string[] | undefined>>;

async function stateOf(searchParams: Search) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : [value]) {
      if (v !== undefined) params.append(key, v);
    }
  }
  return readFeed(params);
}

async function load(searchParams: Search) {
  const settings = await fetchCommunitySettings();
  if (!settings.on || !settings.page) return { off: settings.offMessage };
  const [state, jar] = await Promise.all([stateOf(searchParams), cookies()]);
  const look = readLook(jar.get(LOOK_COOKIE)?.value, settings.page);
  const { page: feed, facets } = await fetchFeed(state, look.size);
  return { off: null, page: settings.page, state, look, feed, facets };
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Search;
}): Promise<Metadata> {
  const found = await load(searchParams);
  return found.off !== null ? offMetadata() : feedMetadata(found.page, found.state, found.feed);
}

export default async function CommunityPage({ searchParams }: { searchParams: Search }) {
  const [found, summary, counts] = await Promise.all([
    load(searchParams),
    fetchSummary(),
    fetchPublicCounts(),
  ]);
  if (found.off !== null) {
    return (
      <PublicLayout>
        <FeedClosed message={found.off} />
      </PublicLayout>
    );
  }

  const { page, state, look, feed, facets } = found;
  const faqs = communityFaqs(page);
  return (
    <PublicLayout>
      <JsonLd id="jsonld-community" data={feedJsonLd(page, feed, faqs, feedPageUrl(state, feed))} />
      <PaginationLinks {...pageLinks(state, feed)} />
      <FeedFileLinks />
      <FeedOpen
        settings={page}
        look={look}
        initial={{ key: requestKey(state, look.size), page: feed, facets }}
        summary={summary}
        openJobs={counts?.activeJobs ?? null}
      />
      {/* The same questions as the FAQPage data above */}
      <FaqSection faqs={faqs} heading="Common questions about the Community Feed" />
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Community Feed' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
