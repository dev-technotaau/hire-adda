'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CircleSlash, KeyRound, Loader2, Save } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import {
  META_EVENTS,
  PINTEREST_EVENTS,
  QUORA_EVENTS,
  REDDIT_EVENTS,
  SERVER_CONVERSIONS,
  SNAP_EVENTS,
  TIKTOK_EVENTS,
} from '@/lib/analytics/catalog';
import { conversionsService } from '@/services/conversions.service';
import type {
  TagHealthReport,
  TagKey,
  TrackingPlan,
  TrackingSettings,
  TrackingSettingsView,
} from '@/types/conversions';
import type { ApiError } from '@/types/api';
import { td, th } from './Overview';

/**
 * Every tag, its consent bucket and the build value that loads it. `None`:
 * cookieless, no consent needed (components/analytics/use-tag-allowed.ts);
 * `note`: how it runs without its consent.
 */
const TAGS: {
  key: TagKey;
  label: string;
  bucket: 'Analytics' | 'Marketing' | 'None';
  note?: string;
  id?: string;
}[] = [
  {
    key: 'ga4',
    label: 'Google Analytics 4',
    bucket: 'Analytics',
    id: process.env.NEXT_PUBLIC_GA_ID,
  },
  {
    key: 'gtm',
    label: 'Google Tag Manager',
    bucket: 'Analytics',
    id: process.env.NEXT_PUBLIC_GTM_ID,
  },
  { key: 'google_ads', label: 'Google Ads', bucket: 'Marketing' },
  {
    key: 'clarity',
    label: 'Microsoft Clarity',
    bucket: 'Analytics',
    id: process.env.NEXT_PUBLIC_CLARITY_ID,
  },
  {
    key: 'contentsquare',
    label: 'Contentsquare',
    bucket: 'Analytics',
    id: process.env.NEXT_PUBLIC_CONTENTSQUARE_ID,
  },
  {
    key: 'posthog',
    label: 'PostHog',
    bucket: 'Analytics',
    note: 'Without it, counts visits without cookies',
    id: process.env.NEXT_PUBLIC_POSTHOG_KEY ? 'set' : undefined,
  },
  {
    key: 'adobe',
    label: 'Adobe Analytics',
    bucket: 'Analytics',
    id: process.env.NEXT_PUBLIC_ADOBE_LAUNCH_URL ? 'set' : undefined,
  },
  {
    key: 'cloudflare',
    label: 'Cloudflare Web Analytics',
    bucket: 'None',
    id: process.env.NEXT_PUBLIC_CF_BEACON_TOKEN ? 'set' : undefined,
  },
  {
    key: 'meta',
    label: 'Meta Pixel',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
  },
  {
    key: 'linkedin',
    label: 'LinkedIn Insight',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID,
  },
  {
    key: 'pinterest',
    label: 'Pinterest',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_PINTEREST_TAG_ID,
  },
  {
    key: 'reddit',
    label: 'Reddit',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_REDDIT_PIXEL_ID,
  },
  {
    key: 'x',
    label: 'X (Twitter)',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_TWITTER_PIXEL_ID,
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID,
  },
  { key: 'quora', label: 'Quora', bucket: 'Marketing', id: process.env.NEXT_PUBLIC_QUORA_PIXEL_ID },
  {
    key: 'bing',
    label: 'Microsoft Advertising (UET)',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_BING_UET_TAG_ID,
  },
  {
    key: 'snap',
    label: 'Snapchat',
    bucket: 'Marketing',
    id: process.env.NEXT_PUBLIC_SNAP_PIXEL_ID,
  },
];

const AD_CONVERSIONS = [
  'sign_up',
  'email_verified',
  'onboarding_complete',
  'application_submitted',
  'job_apply_external',
  'job_posted',
  'generate_lead',
  'begin_checkout',
  'purchase',
  'call_click',
  'whatsapp_click',
  'email_click',
  'whatsapp_channel_click',
  'job_alert_created',
  'resume_uploaded',
  'vendor_lead',
];

const CONSENT_LABEL: Record<string, string> = {
  all: 'Accepted all',
  analytics: 'Analytics only',
  marketing: 'Marketing only',
  none: 'Declined',
  unset: 'Not chosen yet',
  signal: 'Browser asked not to track',
  unknown: 'Unknown',
};

function Health({ data }: { data: TagHealthReport }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel
        title="Which tags loaded"
        note={`Checked a few seconds into ${fmtNum(data.checkedVisits)} visits. Google's tags, Meta's pixel and Cloudflare's beacon count only once their script ran, so the gap to the visits with consent is mostly ad blockers. Cloudflare and PostHog also run without consent (no cookies), so they reach more visits than the rest.`}
      >
        {data.tags.length ? (
          <ul className="space-y-2">
            {data.tags.map((t) => (
              <li key={t.tag}>
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text)]">
                    {TAGS.find((x) => x.key === t.tag)?.label ?? t.tag}
                  </span>
                  <span className="text-[var(--text-secondary)] tabular-nums">
                    {fmtNum(t.visits)} · {fmtPct(t.share)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
                  <div
                    className="h-full rounded-full bg-[#2a78d6]"
                    style={{ width: `${Math.max(2, (t.share ?? 0) * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-center text-sm text-[var(--text-muted)]">
            No visit has reported its tags yet.
          </p>
        )}
      </Panel>
      <Panel
        title="Consent"
        note={`${fmtNum(data.choices.total)} cookie choices saved in the period: ${fmtNum(data.choices.analytics)} allowed analytics, ${fmtNum(data.choices.marketing)} allowed marketing.`}
      >
        {data.consent.length ? (
          <table className="w-full">
            <tbody>
              {data.consent.map((c) => (
                <tr key={c.choice} className="border-t border-[var(--border)] first:border-t-0">
                  <td className={td}>{CONSENT_LABEL[c.choice] ?? c.choice}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(c.visits)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtPct(c.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>
        )}
      </Panel>
    </div>
  );
}

function MapInputs({
  title,
  note,
  values,
  placeholder,
  disabled,
  onChange,
  labels,
}: {
  title: string;
  note: string;
  values: Record<string, string>;
  placeholder: string;
  disabled: boolean;
  onChange: (next: Record<string, string>) => void;
  labels: Record<string, string>;
}) {
  return (
    <div>
      <h4 className="text-sm font-semibold text-[var(--text)]">{title}</h4>
      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{note}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {AD_CONVERSIONS.map((name) => (
          <Input
            key={name}
            label={labels[name] ?? name}
            value={values[name] ?? ''}
            placeholder={placeholder}
            disabled={disabled}
            onChange={(e) => onChange({ ...values, [name]: e.target.value.trim() })}
          />
        ))}
      </div>
    </div>
  );
}

/** Fields an older API doesn't send yet start empty */
function withDefaults(s: TrackingSettings): TrackingSettings {
  return {
    ...s,
    googleAds: {
      ...s.googleAds,
      callConversion: s.googleAds.callConversion ?? { label: '', phoneNumber: '' },
    },
    conversionValues: s.conversionValues ?? {},
  };
}

function SettingsForm({
  view,
  plan,
  canEdit,
}: {
  view: TrackingSettingsView;
  plan?: TrackingPlan;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<TrackingSettings>(() => withDefaults(view.settings));
  const [token, setToken] = useState('');
  const [removeToken, setRemoveToken] = useState(false);

  const labels = Object.fromEntries((plan?.conversions ?? []).map((c) => [c.name, c.label]));
  const save = useMutation({
    mutationFn: () =>
      conversionsService.saveSettings(form, removeToken ? '' : token ? token : undefined),
    onSuccess: (saved) => {
      queryClient.setQueryData(['conversions', 'settings'], saved);
      setToken('');
      setRemoveToken(false);
      showToast.success('Tag settings saved', 'Browsers pick them up within a few minutes.');
    },
    onError: (err) => showToast.error((err as unknown as ApiError)?.message ?? 'Not saved'),
  });

  const set = <K extends keyof TrackingSettings>(key: K, value: TrackingSettings[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const disabled = !canEdit || save.isPending;
  const gaMismatch =
    view.server.ga4MeasurementId &&
    process.env.NEXT_PUBLIC_GA_ID &&
    view.server.ga4MeasurementId !== process.env.NEXT_PUBLIC_GA_ID;

  return (
    <div className="space-y-6">
      <Panel
        title="Tags"
        note="Each tag loads only with the visitor's consent for its kind, except cookieless measurement (Cloudflare, and PostHog without cookies), which needs none but stays off when the browser sends Do Not Track or Global Privacy Control and the visitor hasn't chosen. None loads on the staff consoles or on pages whose address carries a token or an email. A tag switched off here doesn't load at all. Ids come from the site's build (NEXT_PUBLIC_*), Google Ads's from below."
      >
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[560px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Tag</th>
                <th className={th}>Needs</th>
                <th className={th}>Id in the build</th>
                <th className={`${th} text-right`}>On</th>
              </tr>
            </thead>
            <tbody>
              {TAGS.map((t) => {
                const off = form.disabledTags.includes(t.key);
                const configured =
                  t.key === 'google_ads' ? Boolean(form.googleAds.conversionId) : Boolean(t.id);
                return (
                  <tr key={t.key} className="border-t border-[var(--border)]">
                    <td className={td}>{t.label}</td>
                    <td className={`${td} text-xs text-[var(--text-secondary)]`}>
                      {t.bucket === 'None' ? 'No consent (no cookies)' : `${t.bucket} consent`}
                      {t.note && <span className="block text-[var(--text-muted)]">{t.note}</span>}
                    </td>
                    <td className={`${td} text-xs`}>
                      {configured ? (
                        <span className="inline-flex items-center gap-1 text-[var(--success)]">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="font-mono">
                            {t.key === 'google_ads' ? form.googleAds.conversionId : t.id}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                          <CircleSlash className="h-3.5 w-3.5" aria-hidden="true" /> not set
                        </span>
                      )}
                    </td>
                    <td className={`${td} text-right`}>
                      <Switch
                        aria-label={`${t.label} on`}
                        checked={!off}
                        disabled={disabled}
                        onChange={(e) =>
                          set(
                            'disabledTags',
                            e.target.checked
                              ? form.disabledTags.filter((k) => k !== t.key)
                              : [...form.disabledTags, t.key],
                          )
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="GA4 from the API"
        note="Sign-ups, sign-ins, applications, jobs posted, leads, payments and the other conversions the API is sure of go to GA4 from the API (Measurement Protocol), with the visit's GA4 ids so they join the session; the browser then leaves them out of GA4, so each counts once even with an ad blocker or a closed tab."
      >
        <div className="space-y-3">
          <Switch
            label="Send the API's conversions to GA4"
            description={
              view.server.ga4Configured
                ? `The API sends to ${view.server.ga4MeasurementId}.`
                : 'The API has no GA4 Measurement Protocol keys (GA_MEASUREMENT_ID, GA_API_SECRET): the browser sends them instead.'
            }
            checked={form.ga4.serverEvents}
            disabled={disabled}
            onChange={(e) => set('ga4', { serverEvents: e.target.checked })}
          />
          {gaMismatch && (
            <p className="flex items-start gap-2 rounded-lg bg-[var(--warning-light)] p-3 text-xs text-[var(--text)]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]"
                aria-hidden="true"
              />
              The API sends to {view.server.ga4MeasurementId} but the site&apos;s tag is{' '}
              {process.env.NEXT_PUBLIC_GA_ID}: the API&apos;s conversions land in another property.
            </p>
          )}
        </div>
      </Panel>

      <Panel
        title="Google Ads"
        note="The account's conversion id (Tools → Conversions → a conversion → Tag setup: AW-…) and, for each conversion you track in Google Ads, its label. Only conversions with a label are sent, with value, currency and an id that stops double counting."
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Conversion id"
              placeholder="AW-123456789"
              value={form.googleAds.conversionId}
              disabled={disabled}
              onChange={(e) =>
                set('googleAds', { ...form.googleAds, conversionId: e.target.value.trim() })
              }
            />
            <div className="flex items-end">
              <Switch
                label="Enhanced conversions"
                description="Send the person's email and phone with a conversion (Google's tag hashes them). Marketing consent only."
                checked={form.googleAds.enhancedConversions}
                disabled={disabled}
                onChange={(e) =>
                  set('googleAds', { ...form.googleAds, enhancedConversions: e.target.checked })
                }
              />
            </div>
          </div>
          <MapInputs
            title="Conversion labels"
            note="Leave empty for conversions Google Ads doesn't track."
            values={form.googleAds.labels}
            placeholder="AbC-D_efG-h12_34-567"
            disabled={disabled}
            labels={labels}
            onChange={(next) => set('googleAds', { ...form.googleAds, labels: next })}
          />
          <div>
            <h4 className="text-sm font-semibold text-[var(--text)]">Calls from the website</h4>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Google Ads → Conversions → New → Phone calls → Calls to a phone number on your
              website. Google&apos;s tag then shows a Google forwarding number in place of this
              number for visitors who came from an ad, and counts their calls. Enter the number
              exactly as the site shows it. Taps on any number are counted separately (the
              &ldquo;Call link tapped&rdquo; label above).
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Input
                label="Call conversion label"
                placeholder="AbC-D_efG-h12_34-567"
                value={form.googleAds.callConversion.label}
                disabled={disabled}
                onChange={(e) =>
                  set('googleAds', {
                    ...form.googleAds,
                    callConversion: {
                      ...form.googleAds.callConversion,
                      label: e.target.value.trim(),
                    },
                  })
                }
              />
              <Input
                label="Phone number as shown on the site"
                placeholder="+91 1762 469 136"
                value={form.googleAds.callConversion.phoneNumber}
                disabled={disabled}
                onChange={(e) =>
                  set('googleAds', {
                    ...form.googleAds,
                    callConversion: {
                      ...form.googleAds.callConversion,
                      phoneNumber: e.target.value,
                    },
                  })
                }
              />
            </div>
          </div>
        </div>
      </Panel>

      <Panel
        title="Conversion values"
        note="What each conversion is worth to the business, in rupees, for the ad platforms' value-based bidding and for GA4. A purchase always sends what was actually paid. These values are never counted as money in these reports."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {AD_CONVERSIONS.filter((n) => n !== 'purchase').map((name) => (
            <Input
              key={name}
              type="number"
              min={0}
              label={labels[name] ?? name}
              placeholder="₹"
              value={form.conversionValues[name] ? String(form.conversionValues[name]) : ''}
              disabled={disabled}
              onChange={(e) => {
                const n = Number(e.target.value);
                const next = { ...form.conversionValues };
                if (e.target.value && Number.isFinite(n) && n > 0) next[name] = n;
                else delete next[name];
                set('conversionValues', next);
              }}
            />
          ))}
        </div>
      </Panel>

      <Panel
        title="Meta Conversions API"
        note="The API's conversions (sign-ups, applications, jobs posted, leads, payments, resumes) also go to Meta from the server, with the same event id as the pixel's so Meta counts each once. Only for visits with marketing consent. Sent in batches, at most one request every 15 seconds."
      >
        <div className="space-y-4">
          <Switch
            label="Send conversions to Meta from the API"
            checked={form.meta.capiEnabled}
            disabled={disabled}
            onChange={(e) => set('meta', { ...form.meta, capiEnabled: e.target.checked })}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Pixel (dataset) id"
              placeholder={process.env.NEXT_PUBLIC_FB_PIXEL_ID || '1234567890'}
              value={form.meta.pixelId}
              disabled={disabled}
              onChange={(e) => set('meta', { ...form.meta, pixelId: e.target.value.trim() })}
            />
            <Input
              label="Test event code"
              placeholder="TEST12345"
              value={form.meta.testEventCode}
              disabled={disabled}
              onChange={(e) =>
                set('meta', { ...form.meta, testEventCode: e.target.value.trim().toUpperCase() })
              }
            />
            <Input
              label="Access token"
              type="password"
              autoComplete="off"
              placeholder={
                view.meta.accessTokenSet ? 'Kept (enter a new one to replace)' : 'Not set'
              }
              value={token}
              disabled={disabled || removeToken}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            {view.meta.accessTokenSet
              ? `A token is kept${view.meta.encrypted ? ', encrypted' : ''}; it is never shown or logged.`
              : 'No token kept yet.'}
            {view.meta.accessTokenSet && canEdit && (
              <label className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={removeToken}
                  onChange={(e) => setRemoveToken(e.target.checked)}
                />
                Remove it
              </label>
            )}
          </p>
          {form.meta.pixelId &&
            process.env.NEXT_PUBLIC_FB_PIXEL_ID &&
            form.meta.pixelId !== process.env.NEXT_PUBLIC_FB_PIXEL_ID && (
              <p className="flex items-start gap-2 rounded-lg bg-[var(--warning-light)] p-3 text-xs text-[var(--text)]">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]"
                  aria-hidden="true"
                />
                This isn&apos;t the site&apos;s pixel ({process.env.NEXT_PUBLIC_FB_PIXEL_ID}): the
                API&apos;s events and the pixel&apos;s won&apos;t be matched.
              </p>
            )}
        </div>
      </Panel>

      <Panel
        title="LinkedIn and X conversions"
        note="Each platform counts a conversion only by the id it gives it (LinkedIn: Campaign Manager → Analyze → Conversion tracking, a number; X: Events Manager, tw-xxxxx-yyyyy)."
      >
        <div className="space-y-6">
          <MapInputs
            title="LinkedIn conversion ids"
            note="Leave empty for conversions LinkedIn doesn't track."
            values={form.linkedin.conversions}
            placeholder="12345678"
            disabled={disabled}
            labels={labels}
            onChange={(next) => set('linkedin', { conversions: next })}
          />
          <MapInputs
            title="X event ids"
            note="Leave empty for conversions X doesn't track."
            values={form.x.events}
            placeholder="tw-abcde-fghij"
            disabled={disabled}
            labels={labels}
            onChange={(next) => set('x', { events: next })}
          />
        </div>
      </Panel>

      <Panel
        title="Hire Adda's own tracking"
        note="The record behind these reports. Without consent nothing identifies a visit and nothing outlives the page; names, emails and phone numbers are never kept."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Switch
            label="Keep funnels, forms and conversions"
            checked={form.firstParty}
            disabled={disabled}
            onChange={(e) => set('firstParty', e.target.checked)}
          />
          <Input
            label="Keep events for (days)"
            type="number"
            min={30}
            max={730}
            value={String(form.retentionDays)}
            disabled={disabled}
            onChange={(e) =>
              set('retentionDays', Math.min(730, Math.max(30, Number(e.target.value) || 180)))
            }
          />
        </div>
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--text-muted)]">
          {view.updatedAt
            ? `Last changed ${new Date(view.updatedAt).toLocaleString('en-IN')}. Every change is in the audit trail.`
            : 'Not changed yet: the defaults apply.'}
        </p>
        {canEdit && (
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-1.5 h-4 w-4" />
            )}
            Save tag settings
          </Button>
        )}
      </div>
    </div>
  );
}

/** What every tag receives for each event: the reference for setting up the ad accounts and GTM */
function Reference({ plan }: { plan?: TrackingPlan }) {
  const events = plan?.events.filter((e) => e.conversion) ?? [];
  return (
    <Panel
      title="What each tag receives"
      note="For each conversion: the GA4 event (from the API when it records it, marked API), the dataLayer event GTM gets (a conversion carries ha_conversion: true; one the API already sent to GA4 carries ha_counted_by_server: true, which GA4 tags in GTM should skip), and each ad platform's event. Google Ads, LinkedIn and X get only the conversions given an id above. Funnel steps and form events go to GA4, GTM, Clarity and the other analytics tools only, never to an ad platform."
    >
      <div className="-mx-4 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-[900px]">
          <thead className="bg-[var(--bg-secondary)]">
            <tr>
              <th className={th}>Conversion</th>
              <th className={th}>GA4 / dataLayer</th>
              <th className={th}>Meta</th>
              <th className={th}>TikTok</th>
              <th className={th}>Reddit</th>
              <th className={th}>Pinterest</th>
              <th className={th}>Quora</th>
              <th className={th}>Snap</th>
              <th className={th}>Microsoft</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.name} className="border-t border-[var(--border)]">
                <td className={td}>{e.label}</td>
                <td className={`${td} font-mono text-xs`}>
                  {e.name}
                  {SERVER_CONVERSIONS.has(e.name) && (
                    <span className="ml-1 font-sans text-[10px] text-[var(--text-muted)] uppercase">
                      API
                    </span>
                  )}
                </td>
                <td className={`${td} font-mono text-xs`}>{META_EVENTS[e.name] ?? e.name}</td>
                <td className={`${td} font-mono text-xs`}>{TIKTOK_EVENTS[e.name] ?? e.name}</td>
                <td className={`${td} font-mono text-xs`}>{REDDIT_EVENTS[e.name] ?? 'Custom'}</td>
                <td className={`${td} font-mono text-xs`}>
                  {PINTEREST_EVENTS[e.name] ?? 'custom'}
                </td>
                <td className={`${td} font-mono text-xs`}>{QUORA_EVENTS[e.name] ?? 'Generic'}</td>
                <td className={`${td} font-mono text-xs`}>
                  {SNAP_EVENTS[e.name] ?? 'CUSTOM_EVENT_1'}
                </td>
                <td className={`${td} font-mono text-xs`}>{e.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/** The Tags & settings tab */
export default function TagsSettings({
  health,
  canView,
  canEdit,
}: {
  health?: TagHealthReport;
  canView: boolean;
  canEdit: boolean;
}) {
  const settings = useQuery({
    queryKey: ['conversions', 'settings'],
    queryFn: () => conversionsService.settings(),
    enabled: canView,
    staleTime: 30_000,
  });
  const plan = useQuery({
    queryKey: ['conversions', 'plan'],
    queryFn: () => conversionsService.plan(),
    staleTime: 10 * 60_000,
  });

  return (
    <div className="space-y-6">
      {health && <Health data={health} />}
      {canView ? (
        settings.isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-12 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading the settings…
          </div>
        ) : settings.data ? (
          // Keyed by the save: a saved change starts the form afresh from what was kept
          <SettingsForm
            key={settings.data.updatedAt ?? 'defaults'}
            view={settings.data}
            plan={plan.data}
            canEdit={canEdit}
          />
        ) : (
          <p className="rounded-xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--error)]">
            The settings couldn’t be loaded.
          </p>
        )
      ) : (
        <p className="rounded-xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">
          The tag settings need the “Tags &amp; conversion settings” permission.
        </p>
      )}
      <Reference plan={plan.data} />
    </div>
  );
}
