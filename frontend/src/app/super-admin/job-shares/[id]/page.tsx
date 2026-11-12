'use client';

/**
 * One shared job link from start to finish (/super-admin/job-shares/:id):
 * who shared which job, where and from which button; every person who
 * opened it, how often and from where; and what each did next (signed up or
 * in, saved, applied here or went to the employer's site, applied to other
 * jobs, passed it on), in order. Permission `analytics.shares`.
 */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  Eye,
  Loader2,
  LogIn,
  Repeat2,
  Send,
  Share2,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { fmtNum } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import {
  CHANNEL_LABEL,
  ROLE_LABEL,
  SURFACE_LABEL,
  fmtWhen,
  labelOf,
  sharerLabel,
} from '@/components/super-admin/job-shares/labels';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { jobSharesService } from '@/services/job-shares.service';
import type { ShareOpener, ShareTimelineEntry } from '@/types/job-shares';

const STEP: Record<ShareTimelineEntry['kind'], { icon: LucideIcon; label: string }> = {
  SHARED: { icon: Share2, label: 'Shared' },
  OPENED: { icon: Eye, label: 'Opened the link' },
  OPENED_BY_SHARER: { icon: Eye, label: 'Opened their own link (not counted)' },
  SIGNED_UP: { icon: UserPlus, label: 'Signed up' },
  SIGNED_IN: { icon: LogIn, label: 'Signed in' },
  SAVED: { icon: Bookmark, label: 'Saved the job' },
  APPLIED: { icon: CheckCircle2, label: 'Applied' },
  CLICKED_OUT: { icon: ExternalLink, label: 'Went to apply' },
  APPLIED_ELSEWHERE: { icon: Send, label: 'Applied to another job' },
  RESHARED: { icon: Repeat2, label: 'Passed it on' },
};

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--text)]">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{sub}</p>}
    </div>
  );
}

const personLabel = (p: ShareOpener) =>
  p.user
    ? p.user.name
    : p.kind === 'GUEST'
      ? sharerLabel(null, p.guestTag)
      : 'Someone who isn’t tracked';

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 align-top text-sm text-[var(--text)]';

function PeopleTable({ people }: { people: ShareOpener[] }) {
  if (people.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-[var(--text-muted)]">
        Nobody but the sharer has opened this link yet.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[46rem]">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className={th}>Person</th>
            <th className={`${th} text-right`}>Opens</th>
            <th className={th}>First and last opened</th>
            <th className={th}>From</th>
            <th className={th}>What they did next</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => {
            const did: string[] = [];
            if (p.signedUp) did.push('Signed up');
            if (p.signedIn) did.push('Signed in');
            if (p.saved) did.push(`Saved ${fmtWhen(p.saved)}`);
            if (p.applied)
              did.push(`Applied ${fmtWhen(p.applied.at)} (${p.applied.status.toLowerCase()})`);
            if (p.clickedOut) did.push(`Went to the employer’s site ${fmtWhen(p.clickedOut)}`);
            return (
              <tr key={p.key} className="border-b border-[var(--border)] last:border-0">
                <td className={td}>
                  {p.user ? (
                    <>
                      <Link
                        href={ROUTES.SUPER_ADMIN.USER_DETAIL(p.user.id)}
                        className="hover:text-primary font-medium"
                      >
                        {p.user.name}
                      </Link>
                      <p className="text-xs text-[var(--text-muted)]">
                        {labelOf(ROLE_LABEL, p.user.role)} · {p.user.email}
                      </p>
                    </>
                  ) : (
                    <span className="text-[var(--text-secondary)]">{personLabel(p)}</span>
                  )}
                </td>
                <td className={`${td} text-right tabular-nums`}>{fmtNum(p.opens)}</td>
                <td className={`${td} whitespace-nowrap`}>
                  <p>{fmtWhen(p.firstOpenedAt)}</p>
                  {p.opens > 1 && (
                    <p className="text-xs text-[var(--text-muted)]">{fmtWhen(p.lastOpenedAt)}</p>
                  )}
                </td>
                <td className={td}>
                  <p>{p.devices.join(', ') || '—'}</p>
                  {p.referrers.length > 0 && (
                    <p className="text-xs text-[var(--text-muted)]">{p.referrers.join(', ')}</p>
                  )}
                </td>
                <td className={td}>
                  {did.length === 0 && p.otherApplications.length === 0 ? (
                    <span className="text-[var(--text-muted)]">
                      {p.kind === 'UNKNOWN' ? 'Not followed (declined tracking)' : 'Nothing yet'}
                    </span>
                  ) : (
                    <ul className="space-y-0.5">
                      {did.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                      {p.otherApplications.map((a) => (
                        <li key={`${a.jobId}-${a.at}`}>
                          Applied to{' '}
                          <Link
                            href={ROUTES.SUPER_ADMIN.JOB_DETAIL(a.jobId)}
                            className="text-primary hover:underline"
                          >
                            {a.title}
                          </Link>{' '}
                          <span className="text-xs text-[var(--text-muted)]">{fmtWhen(a.at)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Timeline({ entries }: { entries: ShareTimelineEntry[] }) {
  return (
    <ol className="relative space-y-4 border-l border-[var(--border)] pl-5">
      {entries.map((e, i) => {
        const step = STEP[e.kind];
        const Icon = step.icon;
        return (
          <li key={`${e.kind}-${e.at}-${i}`} className="relative">
            <span className="absolute top-0.5 -left-[1.95rem] flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-white">
              <Icon className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden />
            </span>
            <p className="text-sm text-[var(--text)]">
              <span className="font-medium">{e.who}</span> · {step.label}
              {e.detail && <span className="text-[var(--text-secondary)]"> · {e.detail}</span>}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {fmtWhen(e.at)}
              {e.shareId && (
                <>
                  {' · '}
                  <Link
                    href={ROUTES.SUPER_ADMIN.JOB_SHARE(e.shareId)}
                    className="text-primary hover:underline"
                  >
                    that link
                  </Link>
                </>
              )}
              {e.jobId && (
                <>
                  {' · '}
                  <Link
                    href={ROUTES.SUPER_ADMIN.JOB_DETAIL(e.jobId)}
                    className="text-primary hover:underline"
                  >
                    the job
                  </Link>
                </>
              )}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export default function JobSharePage() {
  const { id } = useParams<{ id: string }>();
  const share = useQuery({
    queryKey: ['job-shares', 'share', id],
    queryFn: () => jobSharesService.share(id),
    enabled: Boolean(id),
  });
  const d = share.data;

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.ANALYTICS_SHARES}
    >
      <div className="space-y-5">
        <Link
          href={`${ROUTES.SUPER_ADMIN.JOB_SHARES}?tab=links`}
          className="inline-flex items-center gap-1 text-sm text-[var(--text-secondary)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" /> Job shares
        </Link>

        {share.isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading the link…
          </div>
        ) : share.isError || !d ? (
          <Card>
            <p className="text-sm text-[var(--error)]">
              This shared link couldn’t be loaded. It may have been removed with its job.
            </p>
          </Card>
        ) : (
          <>
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    Shared link <span className="font-mono">{d.code}</span>
                  </p>
                  <h1 className="mt-1 text-xl font-bold break-words text-[var(--text)]">
                    <Link
                      href={ROUTES.SUPER_ADMIN.JOB_DETAIL(d.job.id)}
                      className="hover:text-primary"
                    >
                      {d.job.title}
                    </Link>
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {[d.job.company?.name ?? 'Confidential company', d.job.location]
                      .filter(Boolean)
                      .join(' · ')}
                    {d.job.origin === 'EXTERNAL' ? ' · from another source' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {d.status === 'CANCELLED' && (
                    <Badge variant="warning">Share sheet closed without sharing</Badge>
                  )}
                  {d.job.status !== 'OPEN' && (
                    <Badge variant="neutral">Job {d.job.status.toLowerCase()}</Badge>
                  )}
                </div>
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">Shared by</dt>
                  <dd>
                    {d.sharer ? (
                      <Link
                        href={ROUTES.SUPER_ADMIN.USER_DETAIL(d.sharer.id)}
                        className="hover:text-primary font-medium"
                      >
                        {d.sharer.name}
                      </Link>
                    ) : (
                      sharerLabel(null, d.guestTag)
                    )}
                    {d.sharer && (
                      <span className="block text-xs text-[var(--text-muted)]">
                        {labelOf(ROLE_LABEL, d.sharer.role)} · {d.sharer.email}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">Shared to</dt>
                  <dd>{labelOf(CHANNEL_LABEL, d.channel)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">From the button on</dt>
                  <dd>{labelOf(SURFACE_LABEL, d.surface)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-muted)]">When</dt>
                  <dd>{fmtWhen(d.createdAt)}</dd>
                </div>
              </dl>
              {d.parent && (
                <p className="mt-3 inline-flex flex-wrap items-center gap-1 text-sm text-[var(--text-secondary)]">
                  <Repeat2 className="h-4 w-4" aria-hidden /> Passed on: they opened{' '}
                  <Link
                    href={ROUTES.SUPER_ADMIN.JOB_SHARE(d.parent.id)}
                    className="text-primary hover:underline"
                  >
                    {d.parent.sharer}’s link
                  </Link>{' '}
                  ({labelOf(CHANNEL_LABEL, d.parent.channel)}, {fmtWhen(d.parent.createdAt)}) first.
                </p>
              )}
            </Card>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                label="Opens"
                value={fmtNum(d.totals.opens)}
                sub={`${fmtNum(d.totals.people)} ${d.totals.people === 1 ? 'person' : 'people'}${d.totals.selfOpens ? ` · ${fmtNum(d.totals.selfOpens)} by the sharer, not counted` : ''}`}
              />
              <Stat
                label="Signed up or in after opening"
                value={fmtNum(d.totals.signedUp + d.totals.signedIn)}
                sub={`${fmtNum(d.totals.signedUp)} new accounts`}
              />
              <Stat
                label="Applied or went to apply"
                value={fmtNum(d.totals.applied + d.totals.clickedOut)}
                sub={`${fmtNum(d.totals.applied)} here · ${fmtNum(d.totals.clickedOut)} on the employer’s site`}
              />
              <Stat
                label="Saved · passed on"
                value={`${fmtNum(d.totals.saved)} · ${fmtNum(d.totals.reshares)}`}
                sub={`${fmtNum(d.totals.appliedElsewhere)} applications to other jobs after`}
              />
            </div>

            <Panel
              title="Who opened it, and what they did"
              note="People signed in when they opened it, or who signed in after, by name; guests by an anonymous tag that changes monthly. Someone who declined tracking is counted, never followed."
            >
              <PeopleTable people={d.people} />
            </Panel>

            <div className="grid gap-6 lg:grid-cols-2">
              <Panel title="Everything, in order">
                <Timeline entries={d.timeline} />
              </Panel>
              <Panel
                title="Passed on"
                note="Links to the same job made by people who arrived through this one."
              >
                {d.reshares.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                    Nobody has passed it on yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border)]">
                    {d.reshares.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center justify-between gap-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <Link
                            href={ROUTES.SUPER_ADMIN.JOB_SHARE(c.id)}
                            className="hover:text-primary font-medium"
                          >
                            {c.sharer}
                          </Link>
                          <p className="text-xs text-[var(--text-muted)]">
                            {labelOf(CHANNEL_LABEL, c.channel)} · {fmtWhen(c.createdAt)}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-[var(--text-secondary)] tabular-nums">
                          {fmtNum(c.opens)} {c.opens === 1 ? 'open' : 'opens'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
