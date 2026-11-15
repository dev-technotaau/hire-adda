'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Link2, Loader2, Save, TrendingUp } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import { WA_CAPI_EVENTS, type WaCapiEvent, type WaCapiStatus } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/lib/utils';
import { CAPI_EVENT_LABEL } from '@/lib/wa-marketing-messages';
import { CONVERSION_CURRENCY_QUERY_KEY } from '@/hooks/use-conversion-currency';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

function CapiForm({ status }: { status: WaCapiStatus }) {
  const qc = useQueryClient();
  const [pageId, setPageId] = useState(status.pageId ?? '');
  const [defaultEvent, setDefaultEvent] = useState<WaCapiEvent>(status.defaultEvent);
  const [currency, setCurrency] = useState(status.currency);
  const set = (res: { data?: WaCapiStatus }) => qc.setQueryData(['wa-capi'], res);

  const connect = useMutation({
    mutationFn: () => svc.connectConversionsDataset(),
    onSuccess: (res) => {
      set(res);
      showToast.success('Dataset connected');
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused')),
  });
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof svc.updateConversionsApi>[0]) =>
      svc.updateConversionsApi(patch),
    onSuccess: (res) => {
      set(res);
      // Every screen shows conversion values in this currency
      qc.invalidateQueries({ queryKey: CONVERSION_CURRENCY_QUERY_KEY });
      showToast.success('Saved');
    },
    onError: (e) => showToast.error(errText(e, 'Could not save')),
  });

  const c = status.counts;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-[var(--text-muted)]">Dataset:</span>
        {status.datasetId ? (
          <code className="text-xs">{status.datasetId}</code>
        ) : (
          <Badge variant="warning">Not connected</Badge>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => connect.mutate()}
          isLoading={connect.isPending}
          leftIcon={<Link2 className="h-4 w-4" />}
        >
          {status.datasetId ? 'Re-check' : 'Connect'}
        </Button>
      </div>
      <Switch
        label="Report conversions to Meta"
        description="Each conversion recorded here (by staff or by your website/CRM) is sent to Meta, matched to the ad that started the chat."
        checked={status.enabled}
        disabled={!status.datasetId || save.isPending}
        onChange={(e) => save.mutate({ enabled: e.target.checked })}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Event when none is given"
          options={WA_CAPI_EVENTS.map((ev) => ({ value: ev, label: CAPI_EVENT_LABEL[ev] }))}
          value={defaultEvent}
          onChange={(v) => setDefaultEvent(v as WaCapiEvent)}
          clearable={false}
        />
        <Input
          label="Currency"
          value={currency}
          maxLength={3}
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          helperText="What conversion values are recorded in: the console shows them in it and Meta is told it."
        />
        <Input
          label="Facebook Page id (optional)"
          value={pageId}
          onChange={(e) => setPageId(e.target.value.replace(/\D/g, ''))}
          helperText="Lets Meta match customers who did not come from an ad click, by their number."
        />
      </div>
      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={() =>
            save.mutate({
              defaultEvent,
              currency: currency.trim() || 'INR',
              pageId: pageId.trim() || null,
            })
          }
          isLoading={save.isPending}
          leftIcon={<Save className="h-4 w-4" />}
        >
          Save
        </Button>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3 text-xs">
        <Badge variant="success">{c.SENT} sent</Badge>
        <Badge variant="warning">{c.PENDING + c.SENDING} waiting</Badge>
        <Badge variant="error">{c.FAILED} failed</Badge>
        <Badge variant="neutral">{c.SKIPPED} not matchable</Badge>
        {status.lastSentAt && (
          <span className="text-[var(--text-muted)]">
            last sent {formatDate(status.lastSentAt, 'MMM dd, HH:mm')}
          </span>
        )}
      </div>
      {status.lastError && <p className="text-xs text-red-700">Last failure: {status.lastError}</p>}
      <p className="text-xs text-[var(--text-muted)]">
        Needs the access token to carry the whatsapp_business_manage_events permission. Meta accepts
        events up to 7 days old; failed sends are retried for about a day.
      </p>
    </div>
  );
}

/**
 * Meta's Conversions API for business messaging: tells Ads Manager which
 * click-to-WhatsApp chats became sales, so the ads that work can be found and
 * optimised for.
 */
export default function ConversionsApiSection() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-capi'],
    queryFn: () => svc.getConversionsApi(),
  });
  const status = data?.data;
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
        <TrendingUp className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Conversions API (ad
        results)
      </h2>
      <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
        <Database className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Report sales and leads from WhatsApp chats back to Meta, so click-to-WhatsApp ads are
        credited and optimised.
      </p>
      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && (
          <p className="text-center text-sm text-red-600">Failed to load the Conversions API.</p>
        )}
        {status && <CapiForm key={status.datasetId ?? 'none'} status={status} />}
      </div>
    </section>
  );
}
