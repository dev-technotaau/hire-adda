'use client';

/** Community: Trash (docs/community-feed/PLAN.md 6.1, 6.5). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostList, { type ListPage } from '@/components/super-admin/community/lists/PostList';
import { PERM } from '@/constants/permissions';

const PAGE: ListPage = {
  status: 'TRASHED',
  title: 'Trash',
  about: 'Deleted posts. Restore any you need before they’re deleted for good.',
  empty: {
    title: 'Trash is empty',
    about: 'Deleted posts stay here for a while before they’re gone for good.',
  },
};

export default function CommunityTrashPage() {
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
