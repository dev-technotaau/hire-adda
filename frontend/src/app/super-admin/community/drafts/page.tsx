'use client';

/** Community: Drafts (docs/community-feed/PLAN.md 6.1, 6.5). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostList, { type ListPage } from '@/components/super-admin/community/lists/PostList';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';

const PAGE: ListPage = {
  status: 'DRAFT',
  title: 'Drafts',
  about: 'Posts that haven’t been published. Drafts save themselves while you write.',
  empty: {
    title: 'No drafts',
    about: 'Posts you save without publishing appear here.',
  },
};

/** Someone who only writes posts sees just their own. The API makes sure of it. */
const OWN_PAGE: ListPage = {
  ...PAGE,
  about: 'Your posts that haven’t been published. They save themselves while you write.',
};

function Drafts() {
  const { can } = usePermissions();
  return <PostList page={can(PERM.COMMUNITY_POSTS_VIEW) ? PAGE : OWN_PAGE} />;
}

export default function CommunityDraftsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.COMMUNITY_POSTS_VIEW, PERM.COMMUNITY_POSTS_CREATE]}
    >
      <Suspense>
        <Drafts />
      </Suspense>
    </DashboardLayout>
  );
}
