'use client';

/** Community: Insights (docs/community-feed/PLAN.md 6.9). */

import { Suspense } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import InsightsPage from '@/components/super-admin/community/insights/InsightsPage';
import { PERM } from '@/constants/permissions';

export default function CommunityInsightsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_INSIGHTS_VIEW}
    >
      <Suspense>
        <InsightsPage />
      </Suspense>
    </DashboardLayout>
  );
}
