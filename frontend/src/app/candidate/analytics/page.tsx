'use client';

import AnalyticsPage from '@/components/analytics-page/AnalyticsPage';
import DashboardLayout from '@/components/layout/DashboardLayout';

export default function CandidateAnalyticsPage() {
  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <AnalyticsPage
        audience="candidate"
        title="Analytics"
        description="How your job search is going: your applications and their answers, the employers who look at you, what the market asks for and pays, and what to do next."
      />
    </DashboardLayout>
  );
}
