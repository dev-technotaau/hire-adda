'use client';

/**
 * Webhooks & API (11 Nov 2026): every company's webhook URLs and API keys.
 * See how each URL is doing, open its deliveries, switch a misbehaving one
 * off (the company is told why and can't switch it back on), revoke a key,
 * and set the limits everyone works within.
 *
 * Permission `integrations.view` (manage, payloads and settings for the
 * rest). Backend: backend/src/services/webhooks/admin.ts.
 */

import { useQuery } from '@tanstack/react-query';
import { BookOpen, Webhook } from 'lucide-react';
import Link from 'next/link';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Tabs from '@/components/ui/Tabs';
import EndpointsTable from '@/components/super-admin/webhooks/EndpointsTable';
import ApiKeysTable from '@/components/super-admin/webhooks/ApiKeysTable';
import LimitsForm from '@/components/super-admin/webhooks/LimitsForm';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useRememberAddress, useUrlParam } from '@/hooks/use-url-state';
import { superAdminWebhooksService as svc } from '@/services/super-admin-webhooks.service';

const TABS = [
  { key: 'urls', label: 'Webhook URLs' },
  { key: 'keys', label: 'API keys' },
  { key: 'limits', label: 'Limits' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <Card padding="sm">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone ?? 'text-[var(--text)]'}`}>{value}</p>
    </Card>
  );
}

export default function SuperAdminWebhooksPage() {
  const { can } = usePermissions();
  useRememberAddress();
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'urls',
    TABS.map((t) => t.key),
  );
  const overview = useQuery({
    queryKey: ['sa-webhooks', 'overview'],
    queryFn: () => svc.overview(),
    staleTime: 15_000,
  });
  const o = overview.data;

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.INTEGRATIONS_VIEW}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <Webhook className="h-6 w-6 text-[var(--primary)]" aria-hidden />
              Webhooks &amp; API
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              Every company’s webhook URLs and API keys. Companies whose plan includes Webhooks
              &amp; API add them in their settings; a URL that keeps failing switches itself off.
              Switch off any URL that misuses our servers: the company is told why and can’t switch
              it back on.
            </p>
          </div>
          <Link
            href="/developers/webhooks"
            className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
          >
            <BookOpen className="h-4 w-4" /> What companies are told
          </Link>
        </div>

        {o && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Webhook URLs" value={o.endpoints.total} />
            <Stat label="Active" value={o.endpoints.active} tone="text-[var(--success)]" />
            <Stat label="Failing" value={o.endpoints.failing} tone="text-[var(--warning-dark)]" />
            <Stat
              label="Switched off"
              value={o.endpoints.autoDisabled + o.endpoints.staffDisabled}
              tone="text-[var(--error)]"
            />
            <Stat label="Delivered (24 h)" value={o.deliveries24h.succeeded} />
            <Stat
              label="Failed (24 h)"
              value={o.deliveries24h.failed}
              tone={o.deliveries24h.failed ? 'text-[var(--error)]' : undefined}
            />
          </div>
        )}

        <Tabs
          tabs={TABS.map((t) => ({
            key: t.key,
            label: t.key === 'keys' && o ? `${t.label} (${o.apiKeys.active} active)` : t.label,
          }))}
          activeTab={tab}
          onChange={(k) => setTab(k as TabKey)}
        />

        {tab === 'urls' && <EndpointsTable />}
        {tab === 'keys' && <ApiKeysTable />}
        {tab === 'limits' &&
          (o ? (
            <LimitsForm
              key={JSON.stringify(o.settings)}
              settings={o.settings}
              retryScheduleMinutes={o.retryScheduleMinutes}
              canEdit={can(PERM.INTEGRATIONS_SETTINGS)}
            />
          ) : (
            <p className="text-sm text-[var(--text-muted)]">Loading…</p>
          ))}
      </div>
    </DashboardLayout>
  );
}
