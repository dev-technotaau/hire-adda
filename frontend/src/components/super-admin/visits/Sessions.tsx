'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  FileText,
  Loader2,
  LogOut,
  MousePointerClick,
  Target,
  X,
  Zap,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import { visitsService } from '@/services/visits.service';
import type { SessionList, SessionStep, SessionTimeline } from '@/types/visits';
import {
  CONSENT_LABEL,
  DEVICE_LABEL,
  EXIT_LABEL,
  channelColour,
  clickFact,
  pageTypeLabel,
  viaLabel,
} from './labels';
import {
  Empty,
  StatusPill,
  TableFrame,
  countryName,
  fmtCount,
  fmtMs,
  fmtNum,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from './viz';
import Tooltip from '@/components/ui/Tooltip';

const CONVERTED_OPTIONS = [
  ['', 'Any outcome'],
  ['yes', 'Converted'],
  ['no', 'Didn’t convert'],
] as const;

/** Visits one by one (never who): the list, and one visit page by page */
export default function Sessions({
  data,
  loading,
  converted,
  onConverted,
  page,
  onPage,
}: {
  data: SessionList | undefined;
  loading: boolean;
  converted: '' | 'yes' | 'no';
  onConverted: (v: '' | 'yes' | 'no') => void;
  page: number;
  onPage: (p: number) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-lg bg-[var(--bg-tertiary)] p-1 text-sm"
          role="group"
          aria-label="Which visits"
        >
          {CONVERTED_OPTIONS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={converted === k}
              onClick={() => onConverted(k)}
              className={`rounded-md px-3 py-1 ${converted === k ? 'bg-white font-medium shadow-sm' : 'text-[var(--text-secondary)]'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          Never who: no account, name or email, only whether the visit was signed in. The
          kind-of-page filter and the search above keep visits that saw such a page.
        </p>
      </div>

      {open && <Timeline id={open} onClose={() => setOpen(null)} />}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading visits…
        </div>
      ) : !data || !data.items.length ? (
        <div className="rounded-xl border border-[var(--border)] bg-white">
          <Empty>No visits match.</Empty>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-white p-4">
          <TableFrame minWidth={1100}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Began</th>
                <th className={th}>Landed on</th>
                <th className={th}>Left from</th>
                <th className={thNum}>Pages</th>
                <th className={thNum}>Time</th>
                <th className={th}>From</th>
                <th className={th}>Where</th>
                <th className={th}>Device</th>
                <th className={th}>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr
                  key={s.id}
                  className={`cursor-pointer border-t border-[var(--border)] hover:bg-[var(--bg-secondary)] ${open === s.id ? 'bg-[var(--primary-50)]' : ''}`}
                  onClick={() => setOpen(s.id)}
                >
                  <td className={`${td} whitespace-nowrap`}>
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--primary)] hover:underline"
                    >
                      {fmtWhen(s.startedAt)}
                    </button>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {s.signedIn
                        ? `Signed in${s.role ? ` (${s.role.toLowerCase()})` : ''}`
                        : 'Not signed in'}
                    </span>
                  </td>
                  <td className={`${td} max-w-[12rem]`}>
                    <Tooltip content={s.landing}>
                      <span className="block truncate">{s.landing}</span>
                    </Tooltip>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {pageTypeLabel(s.landingType)}
                    </span>
                  </td>
                  <td className={`${td} max-w-[9rem] truncate`}>
                    <Tooltip content={s.exitPage}>
                      <span className="block truncate">{s.exitPage}</span>
                    </Tooltip>
                  </td>
                  <td className={tdNum}>{fmtNum(s.pages)}</td>
                  <td className={tdNum}>{fmtMs(s.activeMs)}</td>
                  <td className={`${td} text-xs`}>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span
                        className="h-2 w-2 rounded-sm"
                        style={{ background: channelColour(s.channel) }}
                        aria-hidden="true"
                      />
                      {s.channel}
                    </span>
                    <span className="block text-[var(--text-muted)]">
                      {s.source}
                      {s.campaign ? ` · ${s.campaign}` : ''}
                    </span>
                  </td>
                  <td className={`${td} text-xs`}>
                    {s.city ? `${s.city}, ` : ''}
                    {countryName(s.country)}
                  </td>
                  <td className={`${td} text-xs`}>
                    {DEVICE_LABEL[s.device ?? 'unknown'] ?? s.device}
                    <span className="block text-[var(--text-muted)]">
                      {[s.browser, s.os].filter(Boolean).join(' · ')}
                    </span>
                  </td>
                  <td className={td}>
                    <div className="flex flex-wrap gap-1">
                      {s.conversions.length ? (
                        s.conversions.slice(0, 3).map((c) => (
                          <StatusPill key={c} tone="good">
                            {c}
                          </StatusPill>
                        ))
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">—</span>
                      )}
                      {s.rageClicks + s.deadClicks + s.errors + s.notFound > 0 && (
                        <StatusPill tone="warning">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          {fmtCount(s.rageClicks + s.deadClicks + s.errors + s.notFound, 'problem')}
                        </StatusPill>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
          <Pagination
            className="mt-4"
            currentPage={page}
            totalPages={Math.max(1, Math.ceil(data.total / data.limit))}
            totalItems={data.total}
            pageSize={data.limit}
            onPageChange={onPage}
          />
        </div>
      )}
    </div>
  );
}

/** One visit, page by page and event by event */
function Timeline({ id, onClose }: { id: string; onClose: () => void }) {
  const visit = useQuery({
    queryKey: ['visits', 'session', id],
    queryFn: () => visitsService.session(id),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  return (
    <section className="rounded-xl border-2 border-[var(--primary-100)] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold text-[var(--text)]">One visit</h3>
        <Button size="sm" variant="ghost" leftIcon={<X className="h-4 w-4" />} onClick={onClose}>
          Close
        </Button>
      </div>
      {visit.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading the visit…
        </div>
      ) : visit.isError || !visit.data ? (
        <p className="text-error py-6 text-sm">This visit couldn’t be loaded.</p>
      ) : (
        <TimelineBody v={visit.data} />
      )}
    </section>
  );
}

function TimelineBody({ v }: { v: SessionTimeline }) {
  const s = v.summary;
  const facts: Array<[string, string]> = [
    ['Began', fmtWhen(s.startedAt)],
    ['Ended', fmtWhen(s.endedAt)],
    ['Pages', fmtNum(s.pages)],
    ['Time in use', fmtMs(s.activeMs)],
    ['Channel', s.channel],
    ['Source', [s.source, s.medium, s.campaign].filter(Boolean).join(' / ')],
    ...(s.term || s.content
      ? ([['Term / content', [s.term, s.content].filter(Boolean).join(' / ')]] as Array<
          [string, string]
        >)
      : []),
    ...(s.clickIdType ? [clickFact(s.clickIdType, s.clickIsAd)] : []),
    ['Where', [s.city, s.region, countryName(s.country)].filter(Boolean).join(', ')],
    [
      'Device',
      [DEVICE_LABEL[s.device ?? 'unknown'] ?? s.device, s.browser, s.os]
        .filter(Boolean)
        .join(' · '),
    ],
    ['Signed in', s.signedIn ? `Yes${s.role ? `, ${s.role.toLowerCase()}` : ''}` : 'No'],
    ['Consent', CONSENT_LABEL[s.consent] ?? s.consent],
    ...(s.visitorVisits !== null
      ? ([['Visits by this browser', fmtNum(s.visitorVisits)]] as Array<[string, string]>)
      : []),
  ];

  return (
    <div className="mt-3 grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <dl className="space-y-2 text-sm">
        {facts.map(([k, val]) => (
          <div key={k}>
            <dt className="text-xs text-[var(--text-muted)]">{k}</dt>
            <dd className="text-[var(--text)]">{val || '—'}</dd>
          </div>
        ))}
        {s.conversions.length > 0 && (
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Converted</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {s.conversions.map((c) => (
                <StatusPill key={c} tone="good">
                  {c}
                </StatusPill>
              ))}
            </dd>
          </div>
        )}
      </dl>
      <ol className="relative space-y-3 border-l border-[var(--border)] pl-5">
        {v.steps.map((step, i) => (
          <Step key={i} step={step} />
        ))}
      </ol>
    </div>
  );
}

function Step({ step }: { step: SessionStep }) {
  if (step.kind === 'event') {
    const Icon = step.conversion
      ? Target
      : step.name === 'js_error'
        ? AlertTriangle
        : step.name === 'cta_click'
          ? MousePointerClick
          : Zap;
    const props = step.props
      ? Object.entries(step.props)
          .filter(([k]) => k !== 'byStaff')
          .slice(0, 6)
          .map(([k, val]) => `${k}: ${Array.isArray(val) ? val.join(', ') : String(val)}`)
          .join(' · ')
      : '';
    return (
      <li className="relative">
        <span
          className={`absolute top-1 -left-[1.6rem] flex h-5 w-5 items-center justify-center rounded-full border bg-white ${
            step.conversion
              ? 'border-[#0ca30c] text-[#006300]'
              : 'border-[var(--border)] text-[var(--text-muted)]'
          }`}
        >
          <Icon className="h-3 w-3" aria-hidden="true" />
        </span>
        <p className="text-sm">
          <span className={step.conversion ? 'font-semibold text-[#006300]' : 'text-[var(--text)]'}>
            {step.label}
          </span>
          {step.subject && <span className="text-[var(--text-muted)]"> · {step.subject}</span>}
          {step.step && <span className="text-[var(--text-muted)]"> · {step.step}</span>}
          <span className="ml-2 text-[11px] text-[var(--text-muted)]">{fmtWhen(step.at)}</span>
        </p>
        {props && (
          <Tooltip content={props}>
            <p className="truncate text-[11px] text-[var(--text-muted)]">{props}</p>
          </Tooltip>
        )}
      </li>
    );
  }
  const problems = (step.rageClicks ?? 0) + (step.deadClicks ?? 0) + (step.errors ?? 0);
  return (
    <li className="relative">
      <span className="absolute top-1 -left-[1.6rem] flex h-5 w-5 items-center justify-center rounded-full border border-[var(--primary)] bg-white text-[var(--primary)]">
        <FileText className="h-3 w-3" aria-hidden="true" />
      </span>
      <div className="rounded-lg border border-[var(--border)] p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Tooltip content={step.path}>
            <p className="min-w-0 truncate font-medium text-[var(--text)]">
              {step.seq}. {step.path}
            </p>
          </Tooltip>
          <span className="text-[11px] text-[var(--text-muted)]">{fmtWhen(step.at)}</span>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {pageTypeLabel(step.pageType)}
          {step.entry ? ' · the visit began here' : ''}
          {step.status && step.status >= 400
            ? ` · ${step.status === 404 ? 'not found' : 'error page'}`
            : ''}
        </p>
        {step.via && (
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            <ArrowRight className="mr-1 inline h-3 w-3" aria-hidden="true" />
            Came by clicking {viaLabel(step.via)}
          </p>
        )}
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {fmtMs(step.activeMs)} in use · {fmtMs(step.durationMs)} open · read {step.maxScroll ?? 0}
          % down · {fmtCount(step.clicks ?? 0, 'click')}
          {problems > 0 && (
            <span className="text-[#7a5200]">
              {' '}
              ·{' '}
              {[
                step.rageClicks && fmtCount(step.rageClicks, 'rage click'),
                step.deadClicks && fmtCount(step.deadClicks, 'dead click'),
                step.errors && fmtCount(step.errors, 'script error'),
              ]
                .filter(Boolean)
                .join(', ')}
            </span>
          )}
        </p>
        {step.exitKind && (
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            <LogOut className="mr-1 inline h-3 w-3" aria-hidden="true" />
            {EXIT_LABEL[step.exitKind] ?? step.exitKind}
          </p>
        )}
      </div>
    </li>
  );
}
