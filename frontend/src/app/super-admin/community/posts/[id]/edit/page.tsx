'use client';

/** Edit a post (docs/community-feed/PLAN.md 6.1, 7.3). */

import { useParams } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostEditorLoader from '@/components/super-admin/community/editor/PostEditorLoader';
import { PERM } from '@/constants/permissions';

export default function EditPostPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <DashboardLayout
      fitScreen
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.COMMUNITY_POSTS_CREATE, PERM.COMMUNITY_POSTS_EDIT]}
    >
      <PostEditorLoader key={id} id={id} />
    </DashboardLayout>
  );
}
