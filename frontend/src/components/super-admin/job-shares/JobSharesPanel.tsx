'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Share2 } from 'lucide-react';
import Card from '@/components/ui/Card';
import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { jobSharesService } from '@/services/job-shares.service';
import { CHANNEL_LABEL, fmtWhen, labelOf, sharerLabel } from './labels';

/**
 * A job's shares on its admin page (job shares, all time): how often it was
 * shared and where, how the links did, and the latest links. For staff with
 * `analytics.shares`; nothing for anyone else (the count beside its views
 * stays for every viewer).
 */
export default function JobSharesPanel({ jobId }: { jobId: string }) {
  const { can } = usePermissions();
  const allowed = can(PERM.ANALYTICS_SHARES);
  const shares = useQuery({
    queryKey: ['job-shares', 'job', jobId],
    queryFn: () => jobSharesService.forJob(jobId),
    enabled: allowed && Boolean(jobId),
    staleTime: 30_000,
  });
  if (!allowed) return null;
  const d = shares.data;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
          <Share2 className="h-5 w-5 text-[var(--primary)]" aria-hidden />
          Shares of this job
        </h2>
        <Link
          href={`${ROUTES.SUPER_ADMIN.JOB_SHARES}?tab=links&job=${jobId}`}
          className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
        >
          Every link and what followed <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {shares.isLoading ? (
        <p className="py-6 text-sm text-[var(--text-muted)]">Counting…</p>
      ) : shares.isError || !d ? (
        <p className="py-6 text-sm text-[var(--error)]">The shares couldn’t be loaded.</p>
      ) : d.shares === 0 ? (
        <p className="py-6 text-sm text-[var(--text-muted)]">
          Nobody has shared this job yet
          {d.cancelled ? ` (${fmtNum(d.cancelled)} share sheets were closed without sharing)` : ''}.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Shared</dt>
              <dd className="text-lg font-bold text-[var(--text)]">{fmtNum(d.shares)}</dd>
              <dd className="text-xs text-[var(--text-secondary)]">
                by {fmtNum(d.sharers)} {d.sharers === 1 ? 'person' : 'people'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Opened</dt>
              <dd className="text-lg font-bold text-[var(--text)]">{fmtNum(d.opens)}</dd>
              <dd className="text-xs text-[var(--text-secondary)]">
                {fmtNum(d.people)} people · {fmtPct(d.openRate)} of links
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Applied after opening</dt>
              <dd className="text-lg font-bold text-[var(--text)]">
                {fmtNum(d.applied + d.clickedOut)}
              </dd>
              <dd className="text-xs text-[var(--text-secondary)]">
                {fmtNum(d.applied)} here · {fmtNum(d.clickedOut)} on the employer’s site
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Signed up · saved · passed on</dt>
              <dd className="text-lg font-bold text-[var(--text)]">
                {fmtNum(d.signedUp)} · {fmtNum(d.saved)} · {fmtNum(d.reshares)}
              </dd>
            </div>
          </dl>

          {d.byChannel.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {d.byChannel.map((c) => (
                <span
                  key={c.key}
                  className="rounded-full bg-[var(--bg-secondary)] px-2.5 py-1 text-xs text-[var(--text-secondary)]"
                >
                  {labelOf(CHANNEL_LABEL, c.key)}: {fmtNum(c.shares)} shared · {fmtNum(c.opens)}{' '}
                  {c.opens === 1 ? 'open' : 'opens'}
                </span>
              ))}
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">Latest links</h3>
            <ul className="mt-1 divide-y divide-[var(--border)]">
              {d.recent.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <Link
                      href={ROUTES.SUPER_ADMIN.JOB_SHARE(r.id)}
                      className="hover:text-primary font-medium break-words"
                    >
                      {sharerLabel(r.sharer, r.guestTag)}
                    </Link>
                    <p className="text-xs text-[var(--text-muted)]">
                      {labelOf(CHANNEL_LABEL, r.channel)} · {fmtWhen(r.createdAt)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-[var(--text-secondary)] tabular-nums">
                    {fmtNum(r.opens)} {r.opens === 1 ? 'open' : 'opens'} · {fmtNum(r.applied)}{' '}
                    applied
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}
