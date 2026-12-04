'use client';

/** Changing a post in a Bulk Post batch (docs/community-feed/PLAN.md 6.7). */

import { useParams } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import ItemEditor from '@/components/super-admin/community/bulk/ItemEditor';
import { PERM } from '@/constants/permissions';

export default function BulkPostEditPage() {
  const { id, postId } = useParams<{ id: string; postId: string }>();
  return (
    <DashboardLayout
      fitScreen
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_BULK}
    >
      <ItemEditor key={postId} batchId={id} itemId={postId} />
    </DashboardLayout>
  );
}
