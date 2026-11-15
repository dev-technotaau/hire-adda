'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import GroupsManager from '@/components/super-admin/whatsapp/GroupsManager';

/** WhatsApp → Groups: groups on the business number, their people and messages. */
export default function WhatsappGroupsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.groups.view"
    >
      <GroupsManager />
    </DashboardLayout>
  );
}
