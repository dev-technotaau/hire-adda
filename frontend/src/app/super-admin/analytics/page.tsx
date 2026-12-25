'use client';

import StaffAnalyticsPage from '@/components/analytics-page/StaffAnalyticsPage';
import DashboardLayout from '@/components/layout/DashboardLayout';

export default function SuperAdminAnalyticsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="analytics.overview"
    >
      <StaffAnalyticsPage />
    </DashboardLayout>
  );
}
