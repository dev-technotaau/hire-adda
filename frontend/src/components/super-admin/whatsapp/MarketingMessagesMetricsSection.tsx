'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Info, Loader2, MousePointerClick } from 'lucide-react';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import { formatNumber } from '@/lib/utils';

/** Meta's conversion metric names in words (website and app events) */
function conversionLabel(key: string): string {
  return key
    .replace(/^website_/, 'Website · ')
    .replace(/^app_/, 'App · ')
    .replace(/_conversion_value$/, ' value')
    .replace(/_/g, ' ');
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <p className="text-[11px] text-[var(--text-muted)]">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-[var(--text)]">{value}</p>
      {hint && <p className="text-[11px] text-[var(--text-muted)]">{hint}</p>}
    </div>
  );
}

/**
 * Marketing Messages API results: link clicks and landing-page views as Meta
 * reports them on the webhook, our sends through the marketing endpoint, and
 * Meta's per-template figures including website and app conversions.
 */
export default function MarketingMessagesMetricsSection({ days = 30 }: { days?: number }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-mm-metrics', days],
    queryFn: () => svc.getMarketingMessagesMetrics(days),
    staleTime: 30 * 60 * 1000,
  });
  const m = data?.data;
  const conversionKeys = m
    ? [...new Set(m.meta.templates.flatMap((t) => Object.keys(t.conversions)))].sort()
    : [];

  return (
    <section className="rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="mb-1 flex items-center gap-2">
        <MousePointerClick className="h-4 w-4 text-emerald-600" />
        <h2 className="text-sm font-semibold text-[var(--text)]">Marketing Messages API</h2>
      </div>
      <p className="mb-4 flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
        <Info className="h-3 w-3" /> Clicks and landing-page views come from Meta&apos;s webhook;
        template figures from Meta (last {m?.days ?? days} days, cached ~30&nbsp;min).
      </p>
      {isLoading && (
        <div className="flex items-center gap-2 py-6 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      )}
      {isError && <p className="text-sm text-red-600">Could not load the marketing figures.</p>}
      {m && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Sent through the API"
              value={formatNumber(m.sends.total)}
              hint={`${formatNumber(m.sends.read)} read`}
            />
            <Stat label="Link clicks" value={formatNumber(m.events.clicks)} />
            <Stat
              label="Landing-page views"
              value={formatNumber(m.events.landingPageViews)}
              hint={
                m.events.clicks > 0
                  ? `${Math.round((m.events.landingPageViews / m.events.clicks) * 100)}% of clicks`
                  : undefined
              }
            />
            <Stat
              label="Clicks by place"
              value={
                Object.keys(m.events.byComponent).length
                  ? Object.entries(m.events.byComponent)
                      .map(([k, v]) => `${k === 'cta' ? 'button' : k} ${formatNumber(v)}`)
                      .join(' · ')
                  : '—'
              }
            />
          </div>

          {m.events.daily.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[var(--text-muted)]">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Day</th>
                    <th className="py-1 pr-3 font-medium">Clicks</th>
                    <th className="py-1 font-medium">Landing-page views</th>
                  </tr>
                </thead>
                <tbody>
                  {m.events.daily.slice(-14).map((d) => (
                    <tr key={d.date} className="border-t border-[var(--border)]">
                      <td className="py-1 pr-3">{d.date}</td>
                      <td className="py-1 pr-3">{formatNumber(d.clicks)}</td>
                      <td className="py-1">{formatNumber(d.landingPageViews)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-xs font-semibold text-[var(--text)]">
              Marketing templates (Meta)
              {m.meta.total > m.meta.covered && (
                <span className="font-normal text-[var(--text-muted)]">
                  {' '}
                  · newest {m.meta.covered} of {m.meta.total}
                </span>
              )}
            </h3>
            {!m.meta.available && (
              <p className="flex items-start gap-1.5 text-[11px] text-amber-700">
                <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                {m.meta.error ?? 'Meta did not answer'}
              </p>
            )}
            {m.meta.templates.length === 0 && m.meta.available && (
              <p className="text-xs text-[var(--text-muted)]">
                No marketing template has been sent through the Marketing Messages API in this
                period.
              </p>
            )}
            {m.meta.templates.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[var(--text-muted)]">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Template</th>
                      <th className="py-1 pr-3 font-medium">Sent</th>
                      <th className="py-1 pr-3 font-medium">Read</th>
                      <th className="py-1 pr-3 font-medium">Clicks</th>
                      <th className="py-1 pr-3 font-medium">
                        Spend{m.meta.currency ? ` (${m.meta.currency})` : ''}
                      </th>
                      {conversionKeys.map((k) => (
                        <th key={k} className="py-1 pr-3 font-medium">
                          {conversionLabel(k)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {m.meta.templates.map((t) => (
                      <tr key={t.templateId} className="border-t border-[var(--border)]">
                        <td className="py-1 pr-3 font-medium text-[var(--text)]">{t.name}</td>
                        <td className="py-1 pr-3">{formatNumber(t.sent)}</td>
                        <td className="py-1 pr-3">{formatNumber(t.read)}</td>
                        <td className="py-1 pr-3">{formatNumber(t.clicked)}</td>
                        <td className="py-1 pr-3">{t.spend.toFixed(2)}</td>
                        {conversionKeys.map((k) => (
                          <td key={k} className="py-1 pr-3">
                            {t.conversions[k] != null ? formatNumber(t.conversions[k]) : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Website and app conversions need the Meta Pixel or the Conversions API on the site
                  or app, owned by the same business.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
