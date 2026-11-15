'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import AutomationsManager from '@/components/super-admin/whatsapp/AutomationsManager';

/** WhatsApp → Automations: when something happens to a contact, steps run. */
export default function WhatsappAutomationsPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.automation.rules"
    >
      <AutomationsManager />
    </DashboardLayout>
  );
}
