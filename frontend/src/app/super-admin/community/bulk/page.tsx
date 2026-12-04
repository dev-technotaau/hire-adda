'use client';

/** Community: Bulk Post (docs/community-feed/PLAN.md 6.7). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import BatchList from '@/components/super-admin/community/bulk/BatchList';
import { PERM } from '@/constants/permissions';

export default function BulkPostPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_BULK}
    >
      <Suspense>
        <BatchList />
      </Suspense>
    </DashboardLayout>
  );
}
