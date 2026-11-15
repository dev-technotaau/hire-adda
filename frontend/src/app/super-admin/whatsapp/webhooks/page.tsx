'use client';

import { Webhook } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import WebhooksPanel from '@/components/integrations/WebhooksPanel';
import { PERM } from '@/constants/permissions';

/**
 * WhatsApp → Webhooks (13 Nov 2026): Hire Adda's own URLs for the WhatsApp
 * events (a customer writes in, a message is delivered or read, a contact opts
 * in or out, a campaign starts or ends), for a CRM, Zapier or Make. The
 * WhatsApp Cloud Module's webhooks page, on Hire Adda's webhooks v2: signed
 * messages, retries, a failing URL switched off, the delivery log with what
 * was sent and resending, test messages and secret rotation.
 *
 * Hire Adda's alone: no company can choose these events (they carry
 * customers' numbers and messages). The URLs are shared by every admin with
 * `whatsapp.settings.webhooks`, and a URL sends as whoever last set its address
 * or events, while they hold it (backend services/webhooks/access.ts).
 */
export default function WhatsappWebhooksPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.WA_WEBHOOKS_MANAGE}
    >
      <div className="space-y-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <Webhook className="h-6 w-6 text-emerald-600" aria-hidden /> WhatsApp webhooks
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Send WhatsApp events to Hire Adda&apos;s own systems. Each message is signed with its
            URL&apos;s secret and retried if it fails.
          </p>
        </div>
        <WebhooksPanel mode="whatsapp" />
      </div>
    </DashboardLayout>
  );
}
