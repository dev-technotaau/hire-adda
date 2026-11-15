'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Inbox,
  Info,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  type LucideIcon,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import Spinner from '@/components/ui/Spinner';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaFlow, WaFlowHealth } from '@/types/whatsapp';

const WINDOWS = [7, 30, 90] as const;

/** Whole numbers as people read them: 1,234, then 12.3K from ten thousand */
export function count(n: number): string {
  return n >= 10_000
    ? new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
    : n.toLocaleString();
}

const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

/** Meta's verdict, each with its colour, icon and words (never colour alone) */
export const HEALTH: Record<string, { label: string; icon: LucideIcon; tone: string }> = {
  AVAILABLE: {
    label: 'Can be sent',
    icon: ShieldCheck,
    tone: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  LIMITED: {
    label: 'Limited',
    icon: ShieldAlert,
    tone: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  BLOCKED: {
    label: "Blocked: can't be sent",
    icon: ShieldX,
    tone: 'bg-red-50 text-red-800 border-red-200',
  },
};

/** One figure: its name, the number, and what it counts */
function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className="mt-0.5 text-xl font-semibold text-[var(--text)] tabular-nums">{value}</p>
      {note && <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{note}</p>}
    </div>
  );
}

function HealthBlock({
  health,
  checkedAt,
}: {
  health: WaFlowHealth | null;
  checkedAt: string | null;
}) {
  const verdict = health?.canSend ? HEALTH[health.canSend] : undefined;
  const Icon = verdict?.icon ?? Shield;
  const troubled = (health?.entities ?? []).filter(
    (e) => e.errors.length > 0 || (e.canSend && e.canSend !== 'AVAILABLE'),
  );
  return (
    <section
      aria-label="Can it be sent"
      className={cn(
        'rounded-lg border p-3',
        verdict?.tone ?? 'border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text)]',
      )}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {verdict?.label ?? (health ? `Meta says ${health.canSend ?? 'nothing'}` : 'Not known yet')}
        {checkedAt && (
          <span className="text-xs font-normal opacity-80">
            Meta, as of {new Date(checkedAt).toLocaleString()}
          </span>
        )}
      </p>
      {troubled.length > 0 && (
        <ul className="mt-2 space-y-2">
          {troubled.map((e) => (
            <li key={`${e.type}:${e.id}`} className="text-xs">
              <p className="font-semibold">
                {e.type.toLowerCase().replace(/_/g, ' ')} {e.id}
                {e.canSend ? `: ${(HEALTH[e.canSend]?.label ?? e.canSend).toLowerCase()}` : ''}
              </p>
              {e.errors.map((x, i) => (
                <p key={i} className="mt-0.5">
                  {x.description}
                  {x.code !== null && <span className="opacity-70"> (error {x.code})</span>}
                  {x.solution && <span className="block opacity-90">What to do: {x.solution}</span>}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * How a flow is doing over 7, 30 or 90 days: its sends (and how far they got),
 * how many came back submitted, every submission, day by day, and whether Meta
 * lets it be sent. A ready-made form also shows what Hire Adda's endpoint did
 * for it: Meta retired its own endpoint metrics in April 2026.
 */
export default function FlowAnalyticsPanel({
  flow,
  onClose,
}: {
  flow: WaFlow;
  onClose: () => void;
}) {
  const [days, setDays] = useState<number>(30);
  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['wa-flow-analytics', flow.id, days],
    queryFn: () => svc.getFlowAnalytics(flow.id, days),
    refetchOnWindowFocus: false,
  });
  const a = data?.data;
  const active = (a?.daily ?? []).filter((d) => d.sent > 0 || d.submissions > 0).reverse();

  return (
    <Modal isOpen onClose={onClose} title={`How it is doing: ${flow.name}`} size="xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            variant="pills"
            className="w-auto"
            tabs={WINDOWS.map((d) => ({ key: String(d), label: `${d} days` }))}
            activeTab={String(days)}
            onChange={(k) => setDays(Number(k))}
          />
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />}
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            Refresh
          </Button>
        </div>

        {isLoading ? (
          <p className="flex items-center gap-2 py-6 text-sm text-[var(--text-muted)]">
            <Spinner size="sm" /> Counting, and asking Meta…
          </p>
        ) : isError || !a ? (
          <p className="py-4 text-sm text-red-800">
            {errorMessage(error, 'The figures could not be loaded')}
          </p>
        ) : (
          <>
            <HealthBlock health={a.health} checkedAt={a.healthCheckedAt} />

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat
                label="Sent"
                value={count(a.sent)}
                note={`${count(a.delivered)} delivered, ${count(a.read)} read`}
              />
              <Stat
                label="Completed"
                value={count(a.completed)}
                note="Sends that came back submitted"
              />
              <Stat
                label="Completion rate"
                value={a.completionRate === null ? '–' : percent(a.completionRate)}
                note={a.completionRate === null ? 'Nothing sent yet' : 'Completed out of sent'}
              />
              <Stat
                label="Submissions"
                value={count(a.submissions)}
                note="All of them, matched to a send or not"
              />
              <Stat label="Failed" value={count(a.failed)} note="Sends WhatsApp refused" />
            </div>

            <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
              <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {a.trackingSince
                ? `Sends are counted from ${new Date(a.trackingSince).toLocaleDateString()}, the first send recorded with this flow. Older sends didn't record the flow they opened, so their submissions count without them.`
                : 'No send of this flow is recorded yet: messages record the flow they open from this update on. Submissions count from the start.'}
            </p>

            {a.endpoint && (
              <section aria-label="Hire Adda's endpoint">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  Hire Adda&apos;s endpoint for this form
                </h3>
                <p className="mb-2 text-xs text-[var(--text-muted)]">
                  The screens it filled in live. Meta retired its own endpoint figures on 30 April
                  2026, so these are counted here.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Requests" value={count(a.endpoint.requests)} />
                  <Stat label="Answered" value={count(a.endpoint.answered)} />
                  <Stat
                    label="Failed"
                    value={count(a.endpoint.failed)}
                    note={`${count(a.endpoint.expired)} expired, ${count(a.endpoint.clientErrors)} on the phone`}
                  />
                  <Stat
                    label="Average answer time"
                    value={
                      a.endpoint.averageMs === null ? '–' : `${count(a.endpoint.averageMs)} ms`
                    }
                  />
                </div>
              </section>
            )}

            <section aria-label="Day by day">
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text)]">Day by day</h3>
                {a.submissions > 0 && (
                  <Link
                    href={ROUTES.SUPER_ADMIN.WHATSAPP_FLOW_SUBMISSIONS(flow.id)}
                    className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
                  >
                    <Inbox className="h-3 w-3" aria-hidden="true" />
                    See the submissions
                  </Link>
                )}
              </div>
              {active.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Nothing sent or submitted in the last {days} days.
                </p>
              ) : (
                <>
                  <div className="max-h-72 overflow-y-auto rounded-lg border border-[var(--border)]">
                    <table className="w-full text-sm">
                      <caption className="sr-only">
                        Sends and submissions per day, newest first
                      </caption>
                      <thead className="sticky top-0 bg-[var(--bg-secondary)] text-xs text-[var(--text-muted)]">
                        <tr>
                          <th scope="col" className="px-3 py-2 text-left font-medium">
                            Day (UTC)
                          </th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">
                            Sent
                          </th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">
                            Submissions
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {active.map((d) => (
                          <tr key={d.day}>
                            <td className="px-3 py-1.5 text-[var(--text)]">
                              {new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                                timeZone: 'UTC',
                              })}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{count(d.sent)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">
                              {count(d.submissions)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    Days with nothing sent or submitted are left out.
                  </p>
                </>
              )}
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
