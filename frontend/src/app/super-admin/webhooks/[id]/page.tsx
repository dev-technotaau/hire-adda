'use client';

/**
 * One webhook URL (Super Admin → Webhooks & API), 11 Nov 2026: its company,
 * events and state, its deliveries (what was sent needs
 * `integrations.payloads`), and switching it off or back on
 * (`integrations.manage`).
 */

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Power, PowerOff } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { showToast } from '@/components/ui/Toast';
import DeliveriesPanel from '@/components/integrations/DeliveriesPanel';
import { STATE_LABEL, errorText, stateOf } from '@/components/integrations/shared';
import DisableDialog from '@/components/super-admin/webhooks/DisableDialog';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useListHref } from '@/hooks/use-url-state';
import { formatRelativeDate } from '@/lib/utils';
import { superAdminWebhooksService as svc } from '@/services/super-admin-webhooks.service';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-0.5 text-sm text-[var(--text)]">{children}</dd>
    </div>
  );
}

export default function SuperAdminWebhookPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.INTEGRATIONS_MANAGE);
  const back = useListHref(ROUTES.SUPER_ADMIN.WEBHOOKS);
  const [disabling, setDisabling] = useState(false);
  const [busy, setBusy] = useState(false);

  const endpoint = useQuery({
    queryKey: ['sa-webhooks', 'endpoint', id],
    queryFn: () => svc.endpoint(id),
  });
  const e = endpoint.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ['sa-webhooks'] });

  const enable = async () => {
    setBusy(true);
    try {
      await svc.enable(id);
      showToast.success('Hire Adda’s switch-off lifted');
      refresh();
    } catch (err) {
      showToast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.INTEGRATIONS_VIEW}
    >
      <div className="space-y-5">
        <Link
          href={back}
          className="inline-flex items-center gap-1 text-sm text-[var(--text-secondary)] hover:text-[var(--primary)]"
        >
          <ArrowLeft className="h-4 w-4" /> Webhooks &amp; API
        </Link>

        {endpoint.isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : !e ? (
          <p className="text-sm text-[var(--error)]">This webhook couldn’t be loaded.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="font-mono text-lg font-semibold break-all text-[var(--text)]">
                  {e.url}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Badge variant={STATE_LABEL[stateOf(e)].tone} size="sm">
                    {STATE_LABEL[stateOf(e)].label}
                  </Badge>
                  {e.company ? (
                    <span className="text-sm text-[var(--text-secondary)]">{e.company.name}</span>
                  ) : (
                    <Badge variant="info" size="sm">
                      Staff endpoint
                    </Badge>
                  )}
                  {e.plan && !e.plan.included && (
                    <Badge variant="warning" size="sm">
                      Plan doesn’t include Webhooks &amp; API: nothing is sent
                    </Badge>
                  )}
                </div>
              </div>
              {canManage &&
                (e.staffDisabledAt ? (
                  <Button
                    variant="outline"
                    leftIcon={<Power className="h-4 w-4" />}
                    isLoading={busy}
                    onClick={enable}
                  >
                    Lift the switch-off
                  </Button>
                ) : (
                  <Button
                    variant="destructive"
                    leftIcon={<PowerOff className="h-4 w-4" />}
                    onClick={() => setDisabling(true)}
                  >
                    Switch off
                  </Button>
                ))}
            </div>

            {e.staffDisabledAt && (
              <p className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--warning-light)] p-3 text-sm text-[var(--text)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-dark)]" />
                Switched off by Hire Adda {formatRelativeDate(e.staffDisabledAt)}
                {e.staffDisabledReason ? `: ${e.staffDisabledReason}` : ''}
              </p>
            )}

            <Card>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Row label="Description">{e.description || '—'}</Row>
                <Row label="Added">
                  {formatRelativeDate(e.createdAt)}
                  {e.createdBy?.name
                    ? // A company URL sends as whoever last set its address or events
                      ` · ${e.staffEndpoint ? 'by' : 'sends as'} ${e.createdBy.name}`
                    : ''}
                </Row>
                <Row label="Secret">
                  …{e.secretHint}
                  {e.secretRotatedAt ? ` (rotated ${formatRelativeDate(e.secretRotatedAt)})` : ''}
                </Row>
                <Row label="Failures in a row">{e.failureCount}</Row>
                <Row label="Last delivered">
                  {e.lastSuccessAt ? formatRelativeDate(e.lastSuccessAt) : '—'}
                </Row>
                <Row label="Last failure">
                  {e.lastFailureAt ? formatRelativeDate(e.lastFailureAt) : '—'}
                </Row>
                <Row label="Last error">{e.lastError || '—'}</Row>
                <Row label="Last 24 hours">
                  {e.last24h.succeeded} delivered · {e.last24h.failed} failed
                  {e.last24h.waiting ? ` · ${e.last24h.waiting} waiting` : ''}
                </Row>
              </dl>
              <div className="mt-4">
                <p className="text-xs text-[var(--text-muted)]">Events</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {e.events.map((ev) => (
                    <code
                      key={ev}
                      className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-xs text-[var(--text)]"
                    >
                      {ev}
                    </code>
                  ))}
                </div>
              </div>
            </Card>

            <Card>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Deliveries</h2>
              <DeliveriesPanel
                tableId="sa-webhook-deliveries"
                events={e.events}
                source={{
                  queryKey: ['sa-webhooks', 'endpoint', id],
                  list: (page, params) => svc.deliveries(id, page, params),
                  detail: (deliveryId) => svc.delivery(id, deliveryId),
                  resend: canManage ? (deliveryId) => svc.resend(id, deliveryId) : undefined,
                }}
              />
            </Card>

            {disabling && (
              <DisableDialog
                url={e.url}
                isOpen
                onClose={() => setDisabling(false)}
                isLoading={busy}
                onConfirm={async (reason) => {
                  setBusy(true);
                  try {
                    await svc.disable(id, reason);
                    showToast.success('Switched off; the company was told');
                    setDisabling(false);
                    refresh();
                  } catch (err) {
                    showToast.error(errorText(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
