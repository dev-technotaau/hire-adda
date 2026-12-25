'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  BellOff,
  CheckCircle2,
  Info,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { visitsService } from '@/services/visits.service';
import type {
  AlertAction,
  AlertSeverity,
  AlertStatus,
  AnalyticsAlert,
  AttentionList,
} from '@/types/visits';
import { Empty, Panel, StatusPill, fmtNum, fmtPct, fmtWhen } from './viz';

const SEVERITY: Record<
  AlertSeverity,
  { label: string; tone: 'critical' | 'warning' | 'neutral'; Icon: typeof Info }
> = {
  critical: { label: 'Critical', tone: 'critical', Icon: AlertOctagon },
  warning: { label: 'Warning', tone: 'warning', Icon: AlertTriangle },
  info: { label: 'For information', tone: 'neutral', Icon: Info },
};

const STATUS_LABEL: Record<AlertStatus | 'active', string> = {
  active: 'Needing attention',
  open: 'Open',
  acknowledged: 'Acknowledged',
  snoozed: 'Snoozed',
  resolved: 'Resolved',
};

/** What needs attention: the hourly check's alerts, and staff's actions on them */
export default function Attention({
  data,
  status,
  onStatus,
  canManage,
}: {
  data: AttentionList;
  status: AlertStatus | 'active';
  onStatus: (s: AlertStatus | 'active') => void;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['visits', 'attention'] });
  const check = useMutation({
    mutationFn: () => visitsService.checkNow(),
    onSuccess: (r) => {
      showToast.success(
        r.raised || r.resolved
          ? `Checked: ${r.raised} raised, ${r.resolved} cleared`
          : 'Checked: nothing new',
      );
      refresh();
    },
    onError: () => showToast.error('The check couldn’t run. Try again in a moment.'),
  });
  const act = useMutation({
    mutationFn: ({ id, action, days }: { id: string; action: AlertAction; days?: number }) =>
      visitsService.actOnAlert(id, action, days),
    onSuccess: () => refresh(),
    onError: () => showToast.error('That didn’t save. Try again.'),
  });
  const active = data.counts.open + data.counts.acknowledged + data.counts.snoozed;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which alerts">
          {(['active', 'open', 'acknowledged', 'snoozed', 'resolved'] as const).map((s) => {
            const n = s === 'active' ? active : data.counts[s];
            return (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => onStatus(s)}
                className={`rounded-full border px-3 py-1 text-sm ${
                  status === s
                    ? 'border-[var(--primary)] bg-[var(--primary-50)] font-medium text-[var(--primary)]'
                    : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                }`}
              >
                {STATUS_LABEL[s]} <span className="tabular-nums">{fmtNum(n)}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--text-muted)]">
            Checked every hour
            {data.lastCheckedAt ? ` · last finding ${fmtWhen(data.lastCheckedAt)}` : ''}
          </span>
          {canManage && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={check.isPending}
              onClick={() => check.mutate()}
            >
              Check now
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {(['critical', 'warning', 'info'] as const).map((sev) => {
          const { label, tone, Icon } = SEVERITY[sev];
          return (
            <div
              key={sev}
              className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-white p-4"
            >
              <Icon
                className={`h-6 w-6 ${tone === 'critical' ? 'text-[#a12828]' : tone === 'warning' ? 'text-[#7a5200]' : 'text-[var(--text-muted)]'}`}
                aria-hidden="true"
              />
              <div>
                <p className="text-2xl font-bold text-[var(--text)]">
                  {fmtNum(data.bySeverity[sev])}
                </p>
                <p className="text-xs text-[var(--text-muted)]">{label}, open</p>
              </div>
            </div>
          );
        })}
      </div>

      {data.alerts.length ? (
        <ul className="space-y-3">
          {data.alerts.map((a) => (
            <AlertCard
              key={a.id}
              alert={a}
              canManage={canManage}
              busy={act.isPending && act.variables?.id === a.id}
              onAct={(action, days) => act.mutate({ id: a.id, action, days })}
            />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-[var(--border)] bg-white py-12 text-sm text-[var(--text-muted)]">
          <CheckCircle2 className="h-8 w-8 text-[#0ca30c]" aria-hidden="true" />
          {status === 'active'
            ? 'Nothing needs attention right now.'
            : `No ${STATUS_LABEL[status].toLowerCase()} alerts.`}
        </div>
      )}

      <Panel
        title="What is watched"
        note="The rules the hourly check runs. Automated visits don't count, but for the tracker's own rule. An alert clears itself once its rule no longer finds it."
      >
        {data.rules.length ? (
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {data.rules.map((r) => (
              <div key={r.rule}>
                <dt className="font-medium text-[var(--text)]">{r.label}</dt>
                <dd className="text-xs text-[var(--text-muted)]">{r.watches}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <Empty />
        )}
      </Panel>
    </div>
  );
}

function AlertCard({
  alert: a,
  canManage,
  busy,
  onAct,
}: {
  alert: AnalyticsAlert;
  canManage: boolean;
  busy: boolean;
  onAct: (action: AlertAction, days?: number) => void;
}) {
  const [snoozing, setSnoozing] = useState(false);
  const { label, tone, Icon } = SEVERITY[a.severity];
  const isShare = a.metric !== null && a.metric <= 1 && a.baseline !== null && a.baseline <= 1;
  const show = (n: number | null) => (n === null ? '—' : isShare ? fmtPct(n) : fmtNum(n));

  return (
    <li className="rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={tone}>
              <Icon className="h-3 w-3" aria-hidden="true" /> {label}
            </StatusPill>
            <span className="text-xs text-[var(--text-muted)]">{a.ruleLabel}</span>
            {a.status !== 'open' && (
              <StatusPill tone="neutral">
                {STATUS_LABEL[a.status]}
                {a.status === 'snoozed' && a.snoozedUntil
                  ? ` until ${fmtWhen(a.snoozedUntil)}`
                  : ''}
              </StatusPill>
            )}
          </div>
          <p className="mt-1.5 font-medium text-[var(--text)]">{a.title}</p>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{a.detail}</p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {a.metric !== null && (
              <>
                Now {show(a.metric)}
                {a.baseline !== null ? `, against ${show(a.baseline)}` : ''} ·{' '}
              </>
            )}
            First seen {fmtWhen(a.firstSeenAt)} · last {fmtWhen(a.lastSeenAt)}
            {a.timesSeen > 1 ? ` · back ${a.timesSeen} times` : ''}
            {a.acknowledgedBy
              ? ` · ${a.status === 'snoozed' ? 'snoozed' : 'acknowledged'} by ${a.acknowledgedBy}`
              : ''}
            {a.resolvedAt ? ` · resolved ${fmtWhen(a.resolvedAt)}` : ''}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {a.status === 'resolved' ? (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                disabled={busy}
                onClick={() => onAct('reopen')}
              >
                Reopen
              </Button>
            ) : (
              <>
                {a.status !== 'acknowledged' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onAct('acknowledge')}
                  >
                    Acknowledge
                  </Button>
                )}
                {snoozing ? (
                  <span className="inline-flex items-center gap-1">
                    {[1, 7, 30].map((d) => (
                      <Button
                        key={d}
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          setSnoozing(false);
                          onAct('snooze', d);
                        }}
                      >
                        {d === 1 ? '1 day' : `${d} days`}
                      </Button>
                    ))}
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={<BellOff className="h-4 w-4" />}
                    disabled={busy}
                    onClick={() => setSnoozing(true)}
                  >
                    Snooze
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  disabled={busy}
                  onClick={() => onAct('resolve')}
                >
                  Resolve
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
