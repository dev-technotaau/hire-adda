'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import LinksManager from '@/components/super-admin/whatsapp/LinksManager';

/** WhatsApp → Links: every tracked link, made once and used in any message. */
export default function WhatsappLinksPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.campaigns.view"
    >
      <LinksManager />
    </DashboardLayout>
  );
}
