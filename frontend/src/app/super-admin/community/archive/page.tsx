'use client';

/** Community: Archive (docs/community-feed/PLAN.md 6.1, 6.5). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostList, { type ListPage } from '@/components/super-admin/community/lists/PostList';
import { PERM } from '@/constants/permissions';

const PAGE: ListPage = {
  status: 'ARCHIVED',
  title: 'Archive',
  about: 'Posts that were taken off the feed. Visitors can’t see them.',
  empty: {
    title: 'The archive is empty',
    about: 'Archived posts appear here, and closed ones move here by themselves.',
  },
};

export default function CommunityArchivePage() {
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
