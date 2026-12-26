'use client';

import Link from 'next/link';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import type { CrawlLimit, CrawlLimitKey, CrawlProxy, CrawlToday } from '@/types/external-jobs';
import {
  HealthDot,
  KV,
  Notice,
  Section,
  fmtAgo,
  fmtDate,
  fmtNum,
} from '@/components/super-admin/external-jobs/ui';

/**
 * How the crawler reaches other sites today: the server its requests leave from,
 * and the daily limits that keep it at a level no site complains about
 * (docs/external-jobs-porting/PLAN.md §6).
 */

const LIMIT_LABEL: Record<CrawlLimitKey, string> = {
  new_websites: 'New websites',
  missing_pages: 'Missing pages met by discovery',
  notices: 'Employer notices',
  link_checks: 'Link checks',
};

const LIMIT_HINT: Record<CrawlLimitKey, string> = {
  new_websites: 'Websites never contacted before, whoever asked',
  missing_pages: 'At the limit, discovery goes on tomorrow',
  notices: 'Full every day while older ones wait: the rest go another day',
  link_checks: 'Is a listed job still open?',
};

/** From here a limit is worth a look; at 100% it holds work back */
const NEAR = 0.8;
/** Limits an ordinary day reaches: nothing is wrong then, and no alert comes (app-alerts.yaml) */
const ROUTINE = new Set<CrawlLimitKey>(['notices']);
const TRAFFIC_NEAR = 0.7;
const CERT_SOON_MS = 14 * 86_400_000;
/** The host counts traffic in binary gigabytes, and so does its plan (1.5 TB is 1,536) */
const GB = 1024 ** 3;

export default function CrawlerSection({ crawl, now }: { crawl: CrawlToday; now: number }) {
  return (
    <Section
      title="Crawler"
      description="Every request leaves from the crawler's own server, never from this one. The limits start again at midnight (IST)."
      actions={
        <Link
          href={ROUTES.SUPER_ADMIN.XJ_REQUESTS}
          className="text-primary text-sm hover:underline"
        >
          Crawler log
        </Link>
      }
    >
      <ProxyLine proxy={crawl.proxy} now={now} />
      {crawl.limits && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {crawl.limits.map((limit) => (
            <LimitMeter key={limit.key} limit={limit} />
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-[var(--text-secondary)]">
        Discovery today: {fmtNum(crawl.websitesChecked)} of {fmtNum(crawl.websitesPerDay)} website
        checks
        {crawl.nameProbesPerDay > 0
          ? `, and up to ${fmtNum(crawl.nameProbesPerDay)} name probes for each ATS`
          : '; name probes are off'}
        .
      </p>
      {crawl.discoveryHeld && (
        <div className="mt-3">
          <Notice tone="warning">{crawl.discoveryHeld}. Boards are read as usual.</Notice>
        </div>
      )}
    </Section>
  );
}

function ProxyLine({ proxy, now }: { proxy: CrawlProxy | null; now: number }) {
  if (!proxy) {
    return (
      <Notice tone="error">
        The crawler&apos;s server wasn&apos;t checked in the last minutes: the ingest worker may not
        be running. The engine can&apos;t start until it is.
      </Notice>
    );
  }
  if (proxy.mode === 'direct') {
    return (
      <Notice tone="warning">
        No proxy is set on this machine, so requests go straight out. In production nothing would
        leave.
      </Notice>
    );
  }
  const used = proxy.monthAllowanceBytes > 0 ? proxy.monthBytes / proxy.monthAllowanceBytes : 0;
  const certSoon =
    proxy.certExpiresAt !== null && Date.parse(proxy.certExpiresAt) - now < CERT_SOON_MS;
  return (
    <div className="space-y-3">
      {!proxy.up && (
        <Notice tone="error">
          The crawler&apos;s server can&apos;t be used, so nothing is read and nothing new starts
          {proxy.problem ? `: ${proxy.problem}` : ''}. The website and the listed jobs aren&apos;t
          affected.
        </Notice>
      )}
      <KV
        cols={4}
        items={[
          [
            'Its server',
            <span key="up" className="flex flex-wrap items-center gap-x-2">
              <HealthDot
                light={proxy.up ? 'green' : 'red'}
                title={proxy.up ? 'Working' : "Can't be used"}
              />
              <span className="whitespace-nowrap">{proxy.up ? 'Working' : "Can't be used"}</span>
              <span className="text-xs text-[var(--text-muted)]">
                checked {fmtAgo(proxy.checkedAt)}
              </span>
            </span>,
          ],
          ['Address sites see', proxy.address ?? '—'],
          [
            'Traffic this month',
            <span key="traffic" className={used >= TRAFFIC_NEAR ? 'text-amber-700' : undefined}>
              {fmtNum(Math.round(proxy.monthBytes / GB))} of{' '}
              {fmtNum(Math.round(proxy.monthAllowanceBytes / GB))} GB ({Math.round(used * 100)}%)
            </span>,
          ],
          [
            'Certificate runs out',
            <span key="cert" className={certSoon ? 'text-red-600' : undefined}>
              {fmtDate(proxy.certExpiresAt)}
            </span>,
          ],
        ]}
      />
    </div>
  );
}

function LimitMeter({ limit }: { limit: CrawlLimit }) {
  const share = limit.max > 0 ? Math.min(1, limit.used / limit.max) : 0;
  const routine = ROUTINE.has(limit.key);
  const tone = routine || share < NEAR ? 'fine' : share < 1 ? 'near' : 'full';
  const reachedAgain = !routine && limit.daysReached > 1;
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-[var(--text-secondary)]">{LIMIT_LABEL[limit.key]}</span>
        <span className="whitespace-nowrap text-[var(--text)]">
          <strong>{fmtNum(limit.used)}</strong> of {fmtNum(limit.max)}
        </span>
      </div>
      <div
        role="meter"
        aria-label={LIMIT_LABEL[limit.key]}
        aria-valuenow={limit.used}
        aria-valuemin={0}
        aria-valuemax={Math.max(limit.max, limit.used)}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--bg-secondary)]"
      >
        <div
          className={cn(
            'h-full rounded-full',
            tone === 'full' ? 'bg-red-500' : tone === 'near' ? 'bg-amber-500' : 'bg-emerald-500',
          )}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
      <p
        className={cn('mt-1.5 text-xs', reachedAgain ? 'text-red-600' : 'text-[var(--text-muted)]')}
      >
        {limit.max === 0
          ? 'Switched off in Settings'
          : reachedAgain
            ? `Reached ${limit.daysReached} days running`
            : LIMIT_HINT[limit.key]}
      </p>
    </div>
  );
}
