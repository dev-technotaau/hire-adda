'use client';

import AnalyticsPage from '@/components/analytics-page/AnalyticsPage';
import DashboardLayout from '@/components/layout/DashboardLayout';

export default function EmployerAnalyticsPage() {
  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <AnalyticsPage
        audience="employer"
        title="Analytics"
        description="How your hiring is going: visits to your jobs, how fast applicants are answered, your team in the CV database, your company page and what your plans still hold."
      />
    </DashboardLayout>
  );
}
