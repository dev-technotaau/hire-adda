'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle, Database, ShieldCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import Button from '@/components/ui/Button';
import { formatDate } from '@/lib/utils';
import { auditService } from '@/services/audit.service';
import type { AuditCategory } from '@/types/audit';
import { CATEGORY_COLOR, CATEGORY_LABEL, INTEGRITY, OutcomeBadge } from './audit-labels';

const CATEGORIES: AuditCategory[] = ['SECURITY', 'ADMIN', 'FINANCE', 'USER', 'READ'];
const SPANS = [7, 30, 90, 365];

function Stat({
  icon: Icon,
  label,
  value,
  note,
}: {
  icon: typeof Activity;
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 text-[var(--text-muted)]" />
        <div>
          <p className="text-xs text-[var(--text-muted)]">{label}</p>
          <p className="text-2xl font-semibold text-[var(--text)]">{value}</p>
          {note && <p className="text-xs text-[var(--text-secondary)]">{note}</p>}
        </div>
      </div>
    </Card>
  );
}

const n = (v: number) => v.toLocaleString('en-IN');

/** The trail at a glance: activity and failures by day (IST), the busiest, integrity. */
export default function AuditDashboard() {
  const [days, setDays] = useState(30);
  const [asTable, setAsTable] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit', 'dashboard', days],
    queryFn: () => auditService.dashboard(days),
  });
  const live = useQuery({
    queryKey: ['admin', 'audit', 'live-feed'],
    queryFn: () => auditService.live(null, {}),
    refetchInterval: 10_000,
  });

  if (isLoading || !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} variant="rect" height={96} />
        ))}
      </div>
    );
  }

  const total = data.activity.reduce((s, d) => s + d.total, 0);
  const failed = data.activity.reduce((s, d) => s + d.failed, 0);
  const rows = data.activity.map((d) => ({
    day: formatDate(d.day, 'MMM dd'),
    ...Object.fromEntries(CATEGORIES.map((c) => [c, d.byCategory[c] ?? 0])),
    UNCATEGORISED: d.byCategory.UNCATEGORISED ?? 0,
    failed: d.failed,
  }));
  const changed = data.integrity.byStatus.CHANGED ?? 0;
  const lastRun = data.integrity.lastRun;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {SPANS.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={s === days ? 'primary' : 'outline'}
            onClick={() => setDays(s)}
          >
            {s === 365 ? 'A year' : `${s} days`}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => setAsTable((v) => !v)}>
          {asTable ? 'Show charts' : 'Show as a table'}
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          icon={Activity}
          label={`Entries, last ${days} days`}
          value={n(total)}
          note={`${n(Math.round(total / days))} a day`}
        />
        <Stat
          icon={AlertTriangle}
          label="Failed attempts"
          value={n(failed)}
          note={total ? `${((failed / total) * 100).toFixed(1)}% of entries` : undefined}
        />
        <Stat
          icon={ShieldCheck}
          label="Integrity"
          value={
            changed > 0 ? `${n(changed)} changed` : data.integrity.sealKey ? 'Intact' : 'No key'
          }
          note={
            lastRun
              ? `Checked ${formatDate(lastRun.finishedAt, 'MMM dd, HH:mm')}: ${n(lastRun.checked)} entries, ${lastRun.chainBreaks} chain breaks`
              : 'Not checked yet'
          }
        />
        <Stat
          icon={Database}
          label="In the trail"
          value={n(data.table.rows)}
          note={`${(data.table.bytes / 1024 ** 2).toFixed(1)} MB · ${n(data.integrity.unchained)} not chained yet`}
        />
      </div>

      {data.integrity.failedWritesToday.total > 0 && (
        <Card className="border-red-300">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            {n(data.integrity.failedWritesToday.total)} audit entries could not be written today:
            those actions are missing from the trail.
          </p>
        </Card>
      )}

      {asTable ? (
        <Card padding="sm">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2">Day</th>
                  {CATEGORIES.map((c) => (
                    <th key={c} className="px-3 py-2 text-right">
                      {CATEGORY_LABEL[c]}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-right">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((r) => (
                  <tr key={r.day}>
                    <td className="px-3 py-1.5 text-[var(--text)]">{r.day}</td>
                    {CATEGORIES.map((c) => (
                      <td key={c} className="px-3 py-1.5 text-right text-[var(--text-secondary)]">
                        {n((r as Record<string, number | string>)[c] as number)}
                      </td>
                    ))}
                    <td className="px-3 py-1.5 text-right text-[var(--text-secondary)]">
                      {n(r.failed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <p className="mb-3 text-sm font-medium text-[var(--text)]">
              Entries by day and kind (IST)
            </p>
            <ResponsiveContainer width="100%" height={260} minHeight={260}>
              <BarChart data={rows} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  tickLine={false}
                  axisLine={false}
                />
                <ChartTooltip cursor={{ fill: 'var(--bg-secondary)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {CATEGORIES.map((c, i) => (
                  <Bar
                    key={c}
                    dataKey={c}
                    name={CATEGORY_LABEL[c]}
                    stackId="kind"
                    fill={CATEGORY_COLOR[c]}
                    stroke="var(--bg)"
                    strokeWidth={1}
                    radius={i === CATEGORIES.length - 1 ? [4, 4, 0, 0] : 0}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </Card>
          <Card>
            <p className="mb-3 text-sm font-medium text-[var(--text)]">Failed attempts by day</p>
            <ResponsiveContainer width="100%" height={260} minHeight={260}>
              <BarChart data={rows} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  tickLine={false}
                  axisLine={false}
                />
                <ChartTooltip cursor={{ fill: 'var(--bg-secondary)' }} />
                <Bar dataKey="failed" name="Failed" fill="#D55E00" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <p className="mb-3 text-sm font-medium text-[var(--text)]">Most frequent actions</p>
          <ul className="space-y-1.5 text-sm">
            {data.topActions.map((a) => (
              <li key={a.action} className="flex justify-between gap-3">
                <Link
                  href={`/admin/audit-logs?action=${a.action}`}
                  className="text-primary truncate hover:underline"
                >
                  {a.label}
                </Link>
                <span className="text-[var(--text-muted)]">{n(a.count)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <p className="mb-3 text-sm font-medium text-[var(--text)]">Most active people</p>
          <ul className="space-y-1.5 text-sm">
            {data.topActors.map((a) => (
              <li key={a.actorId} className="flex justify-between gap-3">
                <Link
                  href={`/admin/audit-logs/person/${a.actorId}`}
                  className="text-primary truncate hover:underline"
                >
                  {a.user
                    ? [a.user.firstName, a.user.lastName].filter(Boolean).join(' ') || a.user.email
                    : `Deleted account (${a.actorId.slice(0, 8)}…)`}
                </Link>
                <span className="text-[var(--text-muted)]">{n(a.count)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <p className="mb-3 text-sm font-medium text-[var(--text)]">Integrity</p>
          <ul className="space-y-1.5 text-sm">
            {Object.entries(data.integrity.byStatus).map(([status, count]) => (
              <li key={status} className="flex justify-between gap-3">
                <Link
                  href={`/admin/audit-logs?integrity=${status}`}
                  className="text-primary hover:underline"
                >
                  {INTEGRITY[status as keyof typeof INTEGRITY]?.label ?? 'Not checked yet'}
                </Link>
                <span className="text-[var(--text-muted)]">{n(count)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-3 text-[var(--text-secondary)]">
              <span>Not sealed yet</span>
              <span>{n(data.integrity.notSealed)}</span>
            </li>
            <li className="text-xs text-[var(--text-muted)]">
              {data.integrity.lastAnchor
                ? `Last anchored off-site: ${data.integrity.lastAnchor.day}, entry ${data.integrity.lastAnchor.seq}`
                : 'Not anchored off-site yet'}
            </li>
          </ul>
        </Card>
      </div>

      <Card>
        <p className="mb-3 text-sm font-medium text-[var(--text)]">
          Live: the last 15 minutes (updates every 10 seconds)
        </p>
        {live.data?.items.length ? (
          <ul className="divide-y divide-[var(--border)] text-sm">
            {live.data.items.slice(0, 20).map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="flex items-center gap-2 truncate">
                  <span className="text-[var(--text)]">{e.label}</span>
                  <OutcomeBadge outcome={e.outcome} />
                  <span className="truncate text-xs text-[var(--text-muted)]">
                    {e.user?.email ?? e.source ?? ''}
                  </span>
                </span>
                <span className="text-xs whitespace-nowrap text-[var(--text-muted)]">
                  {formatDate(e.createdAt, 'HH:mm:ss')}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">Nothing in the last 15 minutes.</p>
        )}
      </Card>
    </div>
  );
}
