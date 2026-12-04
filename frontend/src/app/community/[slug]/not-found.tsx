'use client';

import { useParams } from 'next/navigation';
import { PostGone } from '@/components/community/post-page/PostPageView';
import PublicLayout from '@/components/layout/PublicLayout';
import { readSlug } from '@/lib/community/format';

/** A post that's gone (docs/community-feed/PLAN.md 5.11): a 404, with similar open posts. */
export default function CommunityPostNotFound() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <PublicLayout>
      <PostGone slug={readSlug(slug ?? '')} />
    </PublicLayout>
  );
}
