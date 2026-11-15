'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, SlidersHorizontal } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Switch from '@/components/ui/Switch';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import {
  WA_CREATIVE_FEATURES,
  type WaCreativeFeatures,
  type WaTemplate,
  type WaTemplateOptimization,
} from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import { CREATIVE_FEATURE_LABEL, describeTtl } from '@/lib/wa-marketing-messages';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

/** 12 hours to 30 days: what Meta allows for a marketing template */
const TTL_PRESETS = [
  { value: '', label: 'Leave as it is' },
  { value: '43200', label: '12 hours' },
  { value: '86400', label: '1 day' },
  { value: '259200', label: '3 days' },
  { value: '604800', label: '7 days' },
  { value: '1209600', label: '14 days' },
  { value: '2592000', label: '30 days' },
];

/** "IN=1.2, AE=0.8" ⇄ { IN: 1.2, AE: 0.8 } */
function parseMultipliers(text: string): { map: Record<string, number>; error?: string } {
  const map: Record<string, number> = {};
  for (const part of text.split(/[,\n]/)) {
    const p = part.trim();
    if (!p) continue;
    const m = p.match(/^([A-Za-z]{2})\s*[=:]\s*(\d+(?:\.\d+)?)$/);
    if (!m) return { map, error: `"${p}" — use a country code and a number, like IN=1.2` };
    const v = Number(m[2]);
    if (!(v > 0 && v <= 10))
      return { map, error: `${m[1].toUpperCase()}: a multiplier is above 0 and at most 10` };
    map[m[1].toUpperCase()] = v;
  }
  if (Object.keys(map).length > 240) return { map, error: 'Up to 240 countries' };
  return { map };
}

function OptimizationForm({
  template,
  initial,
  onClose,
}: {
  template: WaTemplate;
  initial: WaTemplateOptimization;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // Meta's default for a template is every improvement on
  const [features, setFeatures] = useState<WaCreativeFeatures>(() => {
    const out: WaCreativeFeatures = {};
    for (const f of WA_CREATIVE_FEATURES) out[f] = initial.creativeFeatures[f] ?? 'OPT_IN';
    return out;
  });
  const [maxPriceOn, setMaxPriceOn] = useState(!!initial.maxPrice);
  const [amount, setAmount] = useState(
    initial.maxPrice ? String(initial.maxPrice.bidAmountMinor / 100) : '',
  );
  const [multipliers, setMultipliers] = useState(
    initial.maxPrice
      ? Object.entries(initial.maxPrice.countryMultipliers)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')
      : '',
  );
  const [ttl, setTtl] = useState('');
  const parsed = parseMultipliers(multipliers);
  const currency = initial.currency ?? '';

  const mut = useMutation({
    mutationFn: () => {
      const changedFeatures = Object.fromEntries(
        WA_CREATIVE_FEATURES.filter(
          (f) => features[f] !== (initial.creativeFeatures[f] ?? 'OPT_IN'),
        ).map((f) => [f, features[f]]),
      ) as WaCreativeFeatures;
      const minor = Math.round(Number(amount) * 100);
      return svc.updateTemplateOptimization(template.id, {
        ...(Object.keys(changedFeatures).length ? { creativeFeatures: changedFeatures } : {}),
        ...(maxPriceOn
          ? { maxPrice: { bidAmountMinor: minor, countryMultipliers: parsed.map } }
          : initial.maxPrice
            ? { maxPrice: null }
            : {}),
        ...(ttl ? { ttlSeconds: Number(ttl) } : {}),
      });
    },
    onSuccess: () => {
      showToast.success('Saved at Meta — a new maximum price can take up to an hour to apply');
      qc.invalidateQueries({ queryKey: ['wa-template-optimization', template.id] });
      onClose();
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the change')),
  });

  const amountOk = !maxPriceOn || (Number(amount) > 0 && Number.isFinite(Number(amount)));

  return (
    <>
      <div className="space-y-4">
        <section className="space-y-2">
          <p className="text-sm font-medium text-[var(--text)]">
            Meta&rsquo;s automatic improvements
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
        </section>

        <section className="space-y-2 border-t border-[var(--border)] pt-3">
          <Switch
            label="Set a maximum price"
            description="Meta never charges more than this per 1,000 deliveries and tunes delivery to stay under it. Needs the max-price agreement (WhatsApp settings)."
            checked={maxPriceOn}
            onChange={(e) => setMaxPriceOn(e.target.checked)}
          />
          {maxPriceOn && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                label={`Maximum per 1,000 deliveries${currency ? ` (${currency})` : ''}`}
                type="number"
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                error={amountOk ? undefined : 'Enter an amount above 0'}
              />
              <Textarea
                label="Country adjustments (optional)"
                rows={2}
                value={multipliers}
                onChange={(e) => setMultipliers(e.target.value)}
                placeholder="IN=1.2, AE=0.8"
                error={parsed.error}
                helperText="Multiplies the maximum in that country (above 0, up to 10)."
              />
            </div>
          )}
        </section>

        <section className="space-y-2 border-t border-[var(--border)] pt-3">
          <Select
            label={`Delivery deadline (now: ${describeTtl(initial.ttlSeconds)})`}
            options={TTL_PRESETS}
            value={ttl}
            onChange={setTtl}
            clearable={false}
            helperText="Meta stops trying to deliver after this. Applies to sends through the Marketing Messages API."
          />
        </section>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => mut.mutate()}
          isLoading={mut.isPending}
          disabled={!amountOk || !!parsed.error}
          leftIcon={<Save className="h-4 w-4" />}
        >
          Save at Meta
        </Button>
      </div>
    </>
  );
}

/**
 * A MARKETING template's Marketing Messages API settings: Meta's creative
 * improvements, a maximum price per 1,000 deliveries, and how long Meta keeps
 * trying to deliver. None is a content edit, so the template stays approved.
 */
export default function TemplateOptimizationModal({
  template,
  onClose,
}: {
  template: WaTemplate;
  onClose: () => void;
}) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['wa-template-optimization', template.id],
    queryFn: () => svc.getTemplateOptimization(template.id),
  });
  const initial = data?.data;
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Optimise "${template.name}" (${template.language})`}
    >
      <p className="mb-3 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
        <SlidersHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        These apply when the template is sent through the Marketing Messages API (WhatsApp settings
        → Marketing Messages API).
      </p>
      {isLoading && (
        <p className="flex items-center justify-center gap-2 py-6 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading from Meta…
        </p>
      )}
      {isError && (
        <p className="py-6 text-center text-sm text-red-600">
          {errText(error, 'Meta did not answer')}
        </p>
      )}
      {initial && <OptimizationForm template={template} initial={initial} onClose={onClose} />}
    </Modal>
  );
}
