'use client';

/** One Bulk Post batch (docs/community-feed/PLAN.md 6.7). */

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import BatchPage from '@/components/super-admin/community/bulk/BatchPage';
import { PERM } from '@/constants/permissions';

export default function BulkPostBatchPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_BULK}
    >
      <Suspense>
        <BatchPage key={id} id={id} />
      </Suspense>
    </DashboardLayout>
  );
}
