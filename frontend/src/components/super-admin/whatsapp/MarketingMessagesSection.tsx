'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gauge, Loader2, Megaphone, Palette, RefreshCw, Send } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import {
  WA_CREATIVE_FEATURES,
  type WaCreativeFeatures,
  type WaMarketingMessagesStatus,
  type WaMmProductPolicy,
} from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import { formatNumber } from '@/lib/utils';
import { CREATIVE_FEATURE_LABEL } from '@/lib/wa-marketing-messages';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

const ONBOARDING: Record<string, { label: string; variant: 'success' | 'warning' | 'neutral' }> = {
  ONBOARDED: { label: 'Onboarded', variant: 'success' },
  ELIGIBLE: { label: 'Eligible — terms not accepted', variant: 'warning' },
};

function RoutingCard({ status }: { status: WaMarketingMessagesStatus }) {
  const qc = useQueryClient();
  const blocked = status.cloudApiMarketingDisabled === true;
  // Until the account is onboarded nothing else would send marketing, so the
  // server refuses the block too. Lifting it is always allowed.
  const canBlock = status.onboardingStatus === 'ONBOARDED';
  const aboutBlock = blocked
    ? 'Everything marketing goes through the Marketing Messages API, Hire Adda’s own messages included.'
    : canBlock
      ? 'Everything marketing then goes through the Marketing Messages API, Hire Adda’s own messages included. Meta closes the ordinary endpoint to marketing on 13 October 2027, so turn this on before then.'
      : 'Available once the account is onboarded: until then nothing else can send marketing.';
  const routeMut = useMutation({
    mutationFn: (patch: Parameters<typeof svc.updateMarketingRouting>[0]) =>
      svc.updateMarketingRouting(patch),
    onSuccess: () => {
      showToast.success('Saved');
      qc.invalidateQueries({ queryKey: ['wa-mm-status'] });
    },
    onError: (e) => showToast.error(errText(e, 'Could not save')),
  });
  const cloudMut = useMutation({
    mutationFn: (disabled: boolean) => svc.setCloudApiMarketingDisabled(disabled),
    onSuccess: (res) => {
      qc.setQueryData(['wa-mm-status'], res);
      showToast.success('Saved at Meta');
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the change')),
  });

  const toggleCloud = async (disabled: boolean) => {
    if (disabled) {
      const ok = await confirmDialog({
        title: 'Block marketing on the ordinary endpoint?',
        message:
          'Meta will refuse marketing templates sent the ordinary way. Hire Adda then sends all of them through the Marketing Messages API: campaigns, and its own messages such as job alerts and the welcome message.',
        confirmLabel: 'Block',
        variant: 'warning',
      });
      if (!ok) return;
    }
    cloudMut.mutate(disabled);
  };

  return (
    <div className="space-y-3">
      <Switch
        label="Send marketing templates through the Marketing Messages API"
        description="Campaigns, drips and inbox sends of marketing templates. Other categories always use the ordinary endpoint."
        checked={status.routeMarketing}
        disabled={routeMut.isPending}
        onChange={(e) => routeMut.mutate({ routeMarketing: e.target.checked })}
      />
      <Select
        label="If the account is not onboarded"
        options={[
          { value: 'CLOUD_API_FALLBACK', label: 'Send the ordinary way instead (Meta default)' },
          { value: 'STRICT', label: 'Do not send (fail the message)' },
        ]}
        value={status.productPolicy}
        onChange={(v) => routeMut.mutate({ productPolicy: v as WaMmProductPolicy })}
        clearable={false}
      />
      <Select
        label="Share read and other activity with Meta for optimisation"
        options={[
          { value: 'default', label: 'Account default (Business Settings)' },
          { value: 'on', label: 'Share' },
          { value: 'off', label: 'Do not share' },
        ]}
        value={status.activitySharing === null ? 'default' : status.activitySharing ? 'on' : 'off'}
        onChange={(v) => routeMut.mutate({ activitySharing: v === 'default' ? null : v === 'on' })}
        clearable={false}
      />
      <Switch
        label="Block marketing templates on the ordinary endpoint (at Meta)"
        description={aboutBlock}
        checked={blocked}
        disabled={
          cloudMut.isPending || status.cloudApiMarketingDisabled === null || (!blocked && !canBlock)
        }
        onChange={(e) => toggleCloud(e.target.checked)}
      />
    </div>
  );
}

function CreativeCard({ status }: { status: WaMarketingMessagesStatus }) {
  const qc = useQueryClient();
  const [features, setFeatures] = useState<WaCreativeFeatures>(status.creativeFeatures);
  const mut = useMutation({
    mutationFn: () => svc.setAccountCreativeFeatures(features),
    onSuccess: (res) => {
      qc.setQueryData(['wa-mm-status'], res);
      showToast.success('Creative options saved at Meta');
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the change')),
  });
  return (
    <div className="space-y-2">
      <p className="text-xs text-[var(--text-muted)]">
        Meta can improve marketing messages automatically. Off by default for the account; each
        template can also opt out on its own (Templates → Optimise).
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {WA_CREATIVE_FEATURES.map((f) => (
          <Switch
            key={f}
            label={CREATIVE_FEATURE_LABEL[f]}
            checked={features[f] === 'OPT_IN'}
            onChange={(e) =>
              setFeatures((cur) => ({ ...cur, [f]: e.target.checked ? 'OPT_IN' : 'OPT_OUT' }))
            }
          />
        ))}
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={() => mut.mutate()} isLoading={mut.isPending}>
          Save creative options
        </Button>
      </div>
    </div>
  );
}

function MaxPriceCard() {
  const qc = useQueryClient();
  const [signerName, setSignerName] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [countries, setCountries] = useState('IN');
  const [interval, setDateInterval] = useState<'L1D' | 'L7D' | 'L14D' | 'L28D'>('L7D');
  const agreement = useQuery({
    queryKey: ['wa-max-price-agreement'],
    queryFn: () => svc.getMaxPriceAgreement(),
  });
  const reach = useMutation({
    mutationFn: () =>
      svc.getReachEstimate(
        countries
          .split(',')
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean),
        interval,
      ),
    onError: (e) => showToast.error(errText(e, 'Meta could not estimate reach')),
  });
  const send = useMutation({
    mutationFn: () => svc.requestMaxPriceAgreement({ signerName, signerEmail }),
    onSuccess: (res) => {
      qc.setQueryData(['wa-max-price-agreement'], res);
      showToast.success('Meta emailed the signer an acceptance link');
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the request')),
  });
  const a = agreement.data?.data;
  const estimate = reach.data?.data;

  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--text-muted)]">
        A maximum price per 1,000 deliveries can be set on each marketing template (Templates →
        Optimise). It needs the max-price agreement accepted once by the business portfolio; Meta
        emails the signer a link. Beta feature.
      </p>
      {agreement.isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
      {a && (
        <p className="text-sm">
          Agreement:{' '}
          {a.available ? (
            <Badge
              variant={
                a.status === 'accepted' ? 'success' : a.status === 'pending' ? 'warning' : 'neutral'
              }
            >
              {a.status === 'accepted'
                ? 'Accepted'
                : a.status === 'pending'
                  ? `Waiting for ${a.signerEmail ?? 'the signer'}`
                  : 'Not signed'}
            </Badge>
          ) : (
            <span className="text-xs text-amber-700">{a.error ?? 'Meta did not answer'}</span>
          )}
        </p>
      )}
      {a?.status !== 'accepted' && (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Input
            label="Signer's name"
            value={signerName}
            onChange={(e) => setSignerName(e.target.value)}
          />
          <Input
            label="Signer's email"
            type="email"
            value={signerEmail}
            onChange={(e) => setSignerEmail(e.target.value)}
          />
          <Button
            onClick={() => send.mutate()}
            isLoading={send.isPending}
            disabled={signerName.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(signerEmail)}
            leftIcon={<Send className="h-4 w-4" />}
          >
            Send
          </Button>
        </div>
      )}
      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
          <Gauge className="h-4 w-4" /> Reach estimate
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Input
            label="Countries (two-letter codes, comma-separated)"
            value={countries}
            onChange={(e) => setCountries(e.target.value)}
          />
          <Select
            label="Based on the last"
            options={[
              { value: 'L1D', label: 'Day' },
              { value: 'L7D', label: '7 days' },
              { value: 'L14D', label: '14 days' },
              { value: 'L28D', label: '28 days' },
            ]}
            value={interval}
            onChange={(v) => setDateInterval(v as typeof interval)}
            clearable={false}
          />
          <Button variant="outline" onClick={() => reach.mutate()} isLoading={reach.isPending}>
            Estimate
          </Button>
        </div>
        {estimate && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--text-muted)]">
                <tr>
                  <th className="py-1 pr-3 font-medium">Max price / 1,000</th>
                  <th className="py-1 pr-3 font-medium">Deliveries</th>
                  <th className="py-1 font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {estimate.estimates.map((e) => (
                  <tr key={e.bidAmountMinor} className="border-t border-[var(--border)]">
                    <td className="py-1 pr-3">
                      {(e.bidAmountMinor / 100).toFixed(2)} {estimate.currency ?? ''}
                    </td>
                    <td className="py-1 pr-3">
                      {formatNumber(e.deliveriesLower)}–{formatNumber(e.deliveriesUpper)}
                    </td>
                    <td className="py-1">
                      {e.costLower.toFixed(2)}–{e.costUpper.toFixed(2)} {estimate.currency ?? ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Per 1,000 people reached, for planning only.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The Marketing Messages API: Meta's endpoint for marketing templates, with
 * delivery optimisation, creative improvements, delivery lifetimes up to 30
 * days, a maximum price, and click and conversion reporting.
 */
export default function MarketingMessagesSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-mm-status'],
    queryFn: () => svc.getMarketingMessagesStatus(),
  });
  const status = data?.data;
  const onboarding = status?.onboardingStatus ? ONBOARDING[status.onboardingStatus] : null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Megaphone className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Marketing Messages
          API
        </h2>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => qc.invalidateQueries({ queryKey: ['wa-mm-status'] })}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          Check with Meta
        </Button>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        Marketing templates sent this way get Meta&apos;s delivery optimisation, automatic creative
        improvements, delivery lifetimes up to 30 days, an optional maximum price, and click and
        conversion reporting (WhatsApp analytics). The business accepts Meta&apos;s terms once in
        WhatsApp Manager (Overview → Alerts).
      </p>
      <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && <p className="text-center text-sm text-red-600">Failed to load the status.</p>}
        {status && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-[var(--text-muted)]">Account:</span>
              {onboarding ? (
                <Badge variant={onboarding.variant}>{onboarding.label}</Badge>
              ) : (
                <Badge variant="neutral">{status.onboardingStatus ?? 'Unknown'}</Badge>
              )}
              {status.termsStatus && (
                <span className="text-xs text-[var(--text-muted)]">
                  Terms: {status.termsStatus.replace(/_/g, ' ').toLowerCase()}
                  {status.termsAt ? ` (${status.termsAt})` : ''}
                </span>
              )}
            </div>
            {!status.available && status.error && (
              <p className="text-xs text-amber-700">Meta did not answer: {status.error}</p>
            )}
            <RoutingCard status={status} />
            <div className="border-t border-[var(--border)] pt-3">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                <Palette className="h-4 w-4" /> Creative optimisations (account)
              </p>
              <CreativeCard key={status.checkedAt} status={status} />
            </div>
            <div className="border-t border-[var(--border)] pt-3">
              <p className="mb-2 text-sm font-medium text-[var(--text)]">Maximum price</p>
              <MaxPriceCard />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
