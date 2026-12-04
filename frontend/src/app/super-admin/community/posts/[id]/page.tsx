'use client';

/** A post's details: its counts, history and earlier versions (docs/community-feed/PLAN.md 6.1). */

import { useParams } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostDetails from '@/components/super-admin/community/details/PostDetails';
import { PERM } from '@/constants/permissions';

export default function PostDetailsPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_POSTS_VIEW}
    >
      <PostDetails key={id} id={id} />
    </DashboardLayout>
  );
}
