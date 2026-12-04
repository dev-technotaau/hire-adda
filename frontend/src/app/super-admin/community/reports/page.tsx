'use client';

/** Community: Reports and removal requests (docs/community-feed/PLAN.md 6.1, 6.9). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import ReportsList from '@/components/super-admin/community/reports/ReportsList';
import { PERM } from '@/constants/permissions';

export default function CommunityReportsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_REPORTS_VIEW}
    >
      <Suspense>
        <ReportsList />
      </Suspense>
    </DashboardLayout>
  );
}
