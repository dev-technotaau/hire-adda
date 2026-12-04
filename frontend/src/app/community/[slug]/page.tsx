import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import FeedFileLinks from '@/components/community/FeedFileLinks';
import PostPageView, { PostClosed } from '@/components/community/post-page/PostPageView';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import { readSlug } from '@/lib/community/format';
import { offMetadata, postJsonLd, postMetadata } from '@/lib/community/seo';
import {
  fetchCommunitySettings,
  fetchPost,
  fetchSimilar,
  fetchSummary,
} from '@/lib/community/server';
import { fetchPublicCounts } from '@/lib/public-counts';

/**
 * A community post's own page (docs/community-feed/PLAN.md 5.11, 7.5). It's
 * a 404 only when the API says the post is gone. If the API can't be
 * reached, or is an older version that doesn't know the address, it's a
 * server error, so search engines try again instead of removing the page.
 */

type Params = Promise<{ slug: string }>;

async function load(params: Params) {
  const slug = readSlug((await params).slug);
  const settings = await fetchCommunitySettings();
  if (!settings.on || !settings.page) return { slug, off: settings.offMessage };
  const found = await fetchPost(slug);
  if (found.kind === 'off') return { slug, off: settings.offMessage };
  return { slug, off: null, settings: settings.page, found };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, off, found } = await load(params);
  const url = `/community/${slug}`;
  if (off !== null) return offMetadata(url);
  if (found.kind === 'gone') {
    return buildMetadata({ title: 'This post is no longer available', url, noindex: true });
  }
  return postMetadata(found);
}

export default async function CommunityPostPage({ params }: { params: Params }) {
  const { slug, off, settings, found } = await load(params);
  if (off !== null) {
    return (
      <PublicLayout>
        <PostClosed slug={slug} message={off} />
      </PublicLayout>
    );
  }
  if (found.kind === 'gone') notFound();

  const [similar, summary, counts] = await Promise.all([
    fetchSimilar(slug),
    fetchSummary(),
    fetchPublicCounts(),
  ]);
  return (
    <PublicLayout>
      <JsonLd id="jsonld-community-post" data={postJsonLd(found)} />
      <FeedFileLinks />
      <PostPageView
        post={found.post}
        similar={similar}
        settings={settings}
        cardData={{ summary, openJobs: counts?.activeJobs ?? null }}
      />
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Community Feed', href: '/community' }, { name: found.post.title }]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
