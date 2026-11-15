'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import WallboardBoard from '@/components/super-admin/whatsapp/WallboardBoard';

/** WhatsApp → Wallboard: the live queue, for a wall screen or a manager's tab. */
export default function WhatsappWallboardPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.inbox.view"
    >
      <WallboardBoard />
    </DashboardLayout>
  );
}
