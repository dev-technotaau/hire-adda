'use client';

/** Community: Feed (docs/community-feed/PLAN.md 6.1, 6.5). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostList, { type ListPage } from '@/components/super-admin/community/lists/PostList';
import { PERM } from '@/constants/permissions';

const PAGE: ListPage = {
  status: 'PUBLISHED',
  title: 'Feed',
  about: 'Every published post, with its counts.',
  empty: {
    title: 'No published posts yet',
    about: 'Posts appear here as soon as they’re published.',
  },
};

export default function CommunityFeedPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_POSTS_VIEW}
    >
      <Suspense>
        <PostList page={PAGE} />
      </Suspense>
    </DashboardLayout>
  );
}
