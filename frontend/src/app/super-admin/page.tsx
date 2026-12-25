'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import StaffDashboard from '@/components/staff-dashboard/StaffDashboard';

/** The staff dashboard, the same for both roles: each part goes by permission */
export default function SuperAdminDashboard() {
  return (
    <DashboardLayout requiredRole={['SUPER_ADMIN']}>
      <StaffDashboard />
    </DashboardLayout>
  );
}
