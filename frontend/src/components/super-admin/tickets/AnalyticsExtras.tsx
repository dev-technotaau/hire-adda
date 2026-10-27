'use client';

/**
 * The help desk numbers added in Oct 2026: service-level compliance,
 * survey response, backlog age, where tickets come from and who sends
 * them, satisfaction by topic, agents, and the latest reviews.
 *
 * Single numbers are tiles; shares are ranked bars in one hue with the
 * value written beside each bar; per-row comparisons are tables.
 */

import Link from 'next/link';
import { Frown, Meh, Smile, Timer, Hourglass, MailCheck, Gauge } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import { ROUTES } from '@/constants/routes';
import { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { cn, formatRelativeDate } from '@/lib/utils';
import type { TicketAnalytics } from '@/types/ticket';
import { DataTable } from '@/components/ui/data-table';

const AUDIENCE_LABEL: Record<string, string> = {
  CANDIDATE: 'Candidates',
  EMPLOYER: 'Employers',
  GUEST: 'Guests (signed out)',
  ADMIN: 'Staff',
};

function Tile({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof Gauge;
}) {
  return (
    <Card padding="sm">
      <div className="flex items-start gap-3">
        <div className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
          <Icon className="text-primary h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">{label}</p>
          <p className="text-xl font-bold text-[var(--text)]">{value}</p>
          <p className="truncate text-[11px] text-[var(--text-muted)]">{hint}</p>
        </div>
      </div>
    </Card>
  );
}

function RankedBars({
  rows,
  empty,
}: {
  rows: Array<{ label: string; count: number }>;
  empty: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = rows.reduce((s, r) => s + r.count, 0);
  if (rows.length === 0)
    return <p className="py-6 text-center text-sm text-[var(--text-muted)]">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate text-[var(--text-secondary)]">{r.label}</span>
            <span className="shrink-0 font-medium text-[var(--text)]">
              {r.count}
              <span className="ml-1 font-normal text-[var(--text-muted)]">
                {Math.round((r.count / total) * 100)}%
              </span>
            </span>
          </div>
          <div className="h-2 rounded-full bg-[var(--bg-secondary)]">
            <div
              className="bg-primary h-2 rounded-full"
              style={{ width: `${(r.count / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const pct = (v: number | null | undefined) => (v == null ? '--' : `${v}%`);

export default function AnalyticsExtras({
  analytics,
  loading,
}: {
  analytics: TicketAnalytics | undefined;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <Skeleton variant="rect" height={64} />
          </Card>
        ))}
      </div>
    );
  }
  if (!analytics) return null;
  const sla = analytics.sla;
  const backlog = analytics.backlog;
  const sources = (analytics.bySource ?? [])
    .map((s) => ({ label: s.label, count: s.count }))
    .sort((a, b) => b.count - a.count);
  const audiences = (analytics.byAudience ?? [])
    .map((a) => ({ label: AUDIENCE_LABEL[a.audience] ?? a.audience, count: a.count }))
    .sort((a, b) => b.count - a.count);
  const csat = [...(analytics.csatByCategory ?? [])].sort((a, b) => b.rated - a.rated);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="First replies on time"
          value={pct(sla?.firstResponseRate)}
          hint={sla ? `${sla.firstResponseMet} on time, ${sla.firstResponseMissed} late` : ''}
          icon={Timer}
        />
        <Tile
          label="Resolved on time"
          value={pct(sla?.resolutionRate)}
          hint={sla ? `${sla.resolutionMet} on time, ${sla.resolutionMissed} late` : ''}
          icon={Gauge}
        />
        <Tile
          label="Survey answered"
          value={pct(analytics.survey?.responseRate)}
          hint={
            analytics.survey
              ? `${analytics.survey.answered} of ${analytics.survey.sent} surveys`
              : ''
          }
          icon={MailCheck}
        />
        <Tile
          label="Open over a week"
          value={String(backlog?.overWeek ?? 0)}
          hint={
            backlog
              ? `${backlog.underDay} <1d · ${backlog.oneToThree} 1–3d · ${backlog.threeToSeven} 3–7d`
              : ''
          }
          icon={Hourglass}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h3 className="mb-4 text-sm font-medium text-[var(--text)]">Where tickets come from</h3>
          <RankedBars rows={sources} empty="No tickets in this period." />
        </Card>
        <Card>
          <h3 className="mb-4 text-sm font-medium text-[var(--text)]">Who writes in</h3>
          <RankedBars rows={audiences} empty="No tickets in this period." />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h3 className="mb-4 text-sm font-medium text-[var(--text)]">Satisfaction by topic</h3>
          {csat.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">
              No ratings in this period.
            </p>
          ) : (
            <DataTable
              id="sa-ticket-csat-topics"
              data={csat}
              rowKey={(c) => c.category}
              exportCsv="satisfaction-by-topic"
              search={false}
              headRowClassName="border-b border-[var(--border)] text-left text-[var(--text-secondary)]"
              bodyClassName="divide-y divide-[var(--border)]"
              columns={[
                {
                  id: 'topic',
                  header: 'Topic',
                  value: (c) => TICKET_CATEGORY_LABELS[c.category] ?? c.category,
                  headerClassName: 'py-2 font-medium',
                  cellClassName: 'py-2 text-[var(--text)]',
                  cell: (c) => TICKET_CATEGORY_LABELS[c.category] ?? c.category,
                },
                {
                  id: 'rated',
                  header: 'Rated',
                  type: 'number',
                  value: (c) => c.rated,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: 'py-2 text-right text-[var(--text-secondary)]',
                  cell: (c) => c.rated,
                },
                {
                  id: 'satisfied',
                  header: 'Satisfied',
                  type: 'number',
                  value: (c) => c.rate,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: (c) =>
                    cn(
                      'py-2 text-right font-medium',
                      (c.rate ?? 0) < 60 ? 'text-[var(--error)]' : 'text-[var(--text)]',
                    ),
                  cell: (c) => pct(c.rate),
                },
              ]}
            />
          )}
        </Card>
        <Card>
          <h3 className="mb-4 text-sm font-medium text-[var(--text)]">Agents</h3>
          {(analytics.agents ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">
              No assigned tickets in this period.
            </p>
          ) : (
            <DataTable
              id="sa-ticket-agents"
              data={analytics.agents!}
              rowKey={(a) => a.id}
              exportCsv="support-agents"
              searchPlaceholder="Search agents…"
              headRowClassName="border-b border-[var(--border)] text-left text-[var(--text-secondary)]"
              bodyClassName="divide-y divide-[var(--border)]"
              columns={[
                {
                  id: 'agent',
                  header: 'Agent',
                  value: (a) => a.name,
                  headerClassName: 'py-2 font-medium',
                  cellClassName: 'py-2 text-[var(--text)]',
                  cell: (a) => a.name,
                },
                {
                  id: 'assigned',
                  header: 'Assigned',
                  type: 'number',
                  value: (a) => a.assigned,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: 'py-2 text-right text-[var(--text-secondary)]',
                  cell: (a) => a.assigned,
                },
                {
                  id: 'resolved',
                  header: 'Resolved',
                  type: 'number',
                  value: (a) => a.resolved,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: 'py-2 text-right text-[var(--text-secondary)]',
                  cell: (a) => a.resolved,
                },
                {
                  id: 'openNow',
                  header: 'Open now',
                  type: 'number',
                  value: (a) => a.openNow,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: 'py-2 text-right text-[var(--text-secondary)]',
                  cell: (a) => a.openNow,
                },
                {
                  id: 'firstReply',
                  header: '1st reply',
                  label: 'First reply (hours)',
                  type: 'number',
                  sortDescFirst: false,
                  value: (a) => a.avgFirstResponseHours,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: 'py-2 text-right text-[var(--text-secondary)]',
                  cell: (a) =>
                    a.avgFirstResponseHours != null ? `${a.avgFirstResponseHours}h` : '--',
                },
                {
                  id: 'satisfied',
                  header: 'Satisfied',
                  type: 'number',
                  value: (a) => a.csatRate,
                  headerClassName: 'py-2 text-right font-medium',
                  cellClassName: 'py-2 text-right font-medium text-[var(--text)]',
                  cell: (a) => pct(a.csatRate),
                },
              ]}
            />
          )}
        </Card>
      </div>

      <Card>
        <h3 className="mb-4 text-sm font-medium text-[var(--text)]">Latest reviews</h3>
        {(analytics.recentFeedback ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--text-muted)]">
            No reviews in this period.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {analytics.recentFeedback!.map((f) => {
              const Icon =
                f.satisfaction === 'SATISFIED' ? Smile : f.satisfaction === 'NEUTRAL' ? Meh : Frown;
              const tone =
                f.satisfaction === 'SATISFIED'
                  ? 'text-[var(--success)]'
                  : f.satisfaction === 'NEUTRAL'
                    ? 'text-[var(--warning)]'
                    : 'text-[var(--error)]';
              return (
                <li key={f.id} className="flex items-start gap-3 py-3">
                  <Icon
                    className={cn('mt-0.5 h-5 w-5 shrink-0', tone)}
                    aria-label={f.satisfaction}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-[var(--text)]">
                      <Link
                        href={ROUTES.ADMIN.TICKET_DETAIL(f.id)}
                        className="text-primary font-mono text-xs hover:underline"
                      >
                        {f.ticketNumber}
                      </Link>{' '}
                      {f.subject}
                    </p>
                    {f.satisfactionComment && (
                      <p className="mt-0.5 text-sm text-[var(--text-secondary)] italic">
                        &ldquo;{f.satisfactionComment}&rdquo;
                      </p>
                    )}
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {TICKET_CATEGORY_LABELS[f.category] ?? f.category}
                      {f.assignedTo
                        ? ` · ${[f.assignedTo.firstName, f.assignedTo.lastName].filter(Boolean).join(' ')}`
                        : ''}
                      {f.satisfactionAt ? ` · ${formatRelativeDate(f.satisfactionAt)}` : ''}
                      {f.satisfactionSource === 'EMAIL_SURVEY'
                        ? ' · survey email'
                        : f.satisfactionSource === 'PORTAL'
                          ? ' · ticket link'
                          : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
