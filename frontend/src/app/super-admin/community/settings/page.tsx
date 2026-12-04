'use client';

/** Community: Settings (docs/community-feed/PLAN.md 6.9). */

import DashboardLayout from '@/components/layout/DashboardLayout';
import SettingsPage from '@/components/super-admin/community/settings/SettingsPage';
import { PERM } from '@/constants/permissions';

export default function CommunitySettingsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.COMMUNITY_SETTINGS_VIEW, PERM.COMMUNITY_PUBLISHERS]}
    >
      <SettingsPage />
    </DashboardLayout>
  );
}
