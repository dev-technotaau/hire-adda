'use client';

import DashboardLayout from '@/components/layout/DashboardLayout';
import MediaLibraryManager from '@/components/super-admin/whatsapp/MediaLibraryManager';

/** WhatsApp → Media library: files saved to send again and again. */
export default function WhatsappMediaLibraryPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.inbox.view"
    >
      <MediaLibraryManager />
    </DashboardLayout>
  );
}
