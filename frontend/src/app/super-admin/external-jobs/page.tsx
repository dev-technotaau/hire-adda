'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { EyeOff, Eye, Pause, Play, Power, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { DataTable } from '@/components/ui/data-table';
import {
  ErrorBox,
  HealthDot,
  Kpi,
  Loading,
  Notice,
  Section,
  StatusBadge,
  T,
  XJ,
  XjPage,
  fmtAgo,
  fmtDateTime,
  fmtNum,
  fmtPct,
  humanise,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import Tooltip from '@/components/ui/Tooltip';
import CrawlerSection from '@/components/super-admin/external-jobs/CrawlerSection';
import { RequirementsCoverageSection } from '@/components/super-admin/external-jobs/DescriptionReading';

const R = ROUTES.SUPER_ADMIN;

/** The console's home (free-routes §3.10, §3.13): engine state and controls, KPIs, health, queues, today's runs. */
export default function ExternalJobsOverviewPage() {
  const { data, isLoading, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: [XJ, 'overview'],
    queryFn: () => xjService.overview(),
    refetchInterval: 30_000,
  });
  const { act, busy } = useAct();
  const { can, isSuperAdmin } = useCan();
  const canEngine = isSuperAdmin && can(PERM.EXTERNAL_JOBS_ENGINE);

  async function engine(action: 'start' | 'pause' | 'resume' | 'stop') {
    let reason: string | undefined;
    if (action === 'pause' || action === 'stop') {
      const r = await promptDialog({
        title: action === 'stop' ? 'Stop the engine' : 'Pause the engine',
        message:
          action === 'stop'
            ? 'Nothing more is asked of any site, at once: requests on their way are cut off, runs in progress end as cancelled, and nothing starts. Live jobs stay up unless you also hide them.'
            : 'Nothing new starts; runs in progress finish. Live jobs stay up, and none closes as unseen while nothing is read.',
        label: 'Reason (kept in the audit log)',
        confirmLabel: action === 'stop' ? 'Stop' : 'Pause',
        required: true,
      });
      if (r === null) return;
      reason = r;
    }
    const limits = data?.crawl;
    await act(`engine-${action}`, () => xjService.engine(action, reason), {
      confirm:
        action === 'start'
          ? {
              title: 'Start the engine',
              message: `It reads the boards that are due first, then goes on by their schedules. Discovery checks ${fmtNum(limits?.websitesPerDay)} websites a day${limits?.nameProbesPerDay ? ` and tries ${fmtNum(limits.nameProbesPerDay)} names a day on each ATS` : ' and tries no names'}. You can change that in Settings, and stop everything here at any time.`,
              confirmLabel: 'Start',
            }
          : undefined,
      success: (r) => `Engine ${r.state.toLowerCase()}`,
    });
  }

  async function hideAll(active: boolean) {
    await act('hide-all', () => xjService.hideAll(active), {
      confirm: active
        ? {
            title: 'Hide all external jobs',
            message:
              'Every live external job is soft-hidden at once and nothing new is published. Turning this off restores exactly the jobs it hid.',
            confirmLabel: 'Hide all',
            variant: 'danger',
          }
        : {
            title: 'Show external jobs again',
            message: 'The jobs this hid are restored, and publishing resumes.',
            confirmLabel: 'Restore',
          },
      success: (r) =>
        r.active ? `${fmtNum(r.changed)} job(s) hidden` : `${fmtNum(r.changed)} job(s) restored`,
    });
  }

  const d = data;
  // Requests leave from the crawler's own server or not at all: Start waits for it.
  // It was hidden from 20 Nov 2026 until that server existed.
  const wayOut = d?.crawl?.proxy?.up === true;
  return (
    <XjPage
      title="External jobs"
      description="The engine that reads jobs from the routes and sources below, keeps them in the warehouse, and publishes them under each source's rules."
      permission={PERM.EXTERNAL_JOBS_OVERVIEW_VIEW}
      actions={
        <Button
          variant="outline"
          size="sm"
          leftIcon={<RefreshCw className={isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />}
          onClick={() => refetch()}
        >
          Refresh
        </Button>
      }
    >
      {isLoading && <Loading />}
      {error && <ErrorBox error={error} onRetry={() => refetch()} />}
      {d && (
        <>
          {/* ── Engine ── */}
          <Section
            title="Engine"
            actions={
              canEngine ? (
                <>
                  {wayOut && d.engine.state === 'STOPPED' && (
                    <Button
                      size="sm"
                      leftIcon={<Play className="h-4 w-4" />}
                      isLoading={busy === 'engine-start'}
                      onClick={() => engine('start')}
                    >
                      Start
                    </Button>
                  )}
                  {d.engine.state === 'PAUSED' && (
                    <Button
                      size="sm"
                      leftIcon={<Play className="h-4 w-4" />}
                      isLoading={busy === 'engine-resume'}
                      onClick={() => engine('resume')}
                    >
                      Resume
                    </Button>
                  )}
                  {d.engine.state === 'RUNNING' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Pause className="h-4 w-4" />}
                      isLoading={busy === 'engine-pause'}
                      onClick={() => engine('pause')}
                    >
                      Pause
                    </Button>
                  )}
                  {d.engine.state !== 'STOPPED' && (
                    <Button
                      size="sm"
                      variant="destructive"
                      leftIcon={<Power className="h-4 w-4" />}
                      isLoading={busy === 'engine-stop'}
                      onClick={() => engine('stop')}
                    >
                      Stop
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={d.engine.hideAll.active ? 'primary' : 'outline'}
                    leftIcon={
                      d.engine.hideAll.active ? (
                        <Eye className="h-4 w-4" />
                      ) : (
                        <EyeOff className="h-4 w-4" />
                      )
                    }
                    isLoading={busy === 'hide-all'}
                    onClick={() => hideAll(!d.engine.hideAll.active)}
                  >
                    {d.engine.hideAll.active ? 'Show external jobs' : 'Hide all external jobs'}
                  </Button>
                </>
              ) : null
            }
          >
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              <span className="flex items-center gap-2">
                State <StatusBadge value={d.engine.state} />
              </span>
              <span className="text-[var(--text-secondary)]">
                Changed {fmtAgo(d.engine.changedAt)}
                {d.engine.reason ? ` — “${d.engine.reason}”` : ''}
              </span>
              <span className="text-[var(--text-secondary)]">
                Go-live share{' '}
                <strong className="text-[var(--text)]">{d.engine.publishSharePct}%</strong>
              </span>
              <span className="text-[var(--text-secondary)]">
                Global cap{' '}
                <strong className="text-[var(--text)]">{fmtNum(d.engine.globalMaxActive)}</strong>
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {!d.engine.codeSwitchOn && (
                <Notice tone="warning">
                  The engineering switch (Remote Config <code>enableJobIngestion</code>) is off, so
                  nothing runs whatever the state above says.
                </Notice>
              )}
              {!d.engine.counselCleared && (
                <Notice tone="warning">
                  The counsel gate is closed: no external job is published until counsel&apos;s
                  written opinion is recorded in{' '}
                  <Link href={R.XJ_SETTINGS} className="font-medium underline">
                    Settings
                  </Link>{' '}
                  (D13). Runs still fill the warehouse.
                </Notice>
              )}
              {d.engine.hideAll.active && (
                <Notice tone="error">
                  Every external job is hidden (since {fmtDateTime(d.engine.hideAll.at)}). Nothing
                  is published until this is turned off.
                </Notice>
              )}
            </div>
          </Section>

          {/* ── The crawler's server and its daily limits ── */}
          {d.crawl && <CrawlerSection crawl={d.crawl} now={dataUpdatedAt} />}

          {/* ── KPIs ── */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <Kpi label="Live" value={fmtNum(d.kpis.live)} href={R.XJ_JOBS} />
            <Kpi
              label="Soft-hidden"
              value={fmtNum(d.kpis.softHidden)}
              tone={d.kpis.softHidden ? 'warning' : undefined}
              href={`${R.XJ_WAREHOUSE}?state=HIDDEN_TEMP`}
            />
            <Kpi
              label="Staged"
              value={fmtNum(d.kpis.staged)}
              href={`${R.XJ_WAREHOUSE}?state=STAGED`}
            />
            <Kpi label="Held" value={fmtNum(d.kpis.held)} href={`${R.XJ_WAREHOUSE}?state=HELD`} />
            <Kpi
              label="Quarantined"
              value={fmtNum(d.kpis.quarantined)}
              tone={d.kpis.quarantined ? 'warning' : undefined}
              href={R.XJ_REVIEW}
            />
            <Kpi label="Duplicates" value={fmtNum(d.kpis.duplicates)} href={R.XJ_DUPLICATES} />
            <Kpi
              label="External share"
              value={fmtPct(d.kpis.externalShare)}
              hint={
                d.kpis.pageOne?.sharePct != null
                  ? `of all live jobs · employers' jobs on page one: ${fmtPct(d.kpis.pageOne.sharePct)} (weekly audit, target ${d.kpis.pageOne.targetPct}%)`
                  : 'of all live jobs'
              }
              tone={
                d.kpis.pageOne?.sharePct != null &&
                d.kpis.pageOne.sharePct < d.kpis.pageOne.targetPct
                  ? 'warning'
                  : undefined
              }
            />
            <Kpi
              label="Global cap used"
              value={fmtPct(d.kpis.capUsedPct)}
              tone={
                d.kpis.capUsedPct >= 95 ? 'error' : d.kpis.capUsedPct >= 80 ? 'warning' : undefined
              }
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Today (IST)">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Kpi label="New in the warehouse" value={fmtNum(d.kpis.today.fetchedNew)} />
                <Kpi label="Published" value={fmtNum(d.kpis.today.published)} />
                <Kpi label="Closed" value={fmtNum(d.kpis.today.closed)} />
                <Kpi
                  label="Automatic changes"
                  value={fmtNum(d.kpis.today.changes)}
                  href={R.XJ_CHANGES}
                />
                <Kpi label="Apply clicks" value={fmtNum(d.kpis.today.applyClicks)} />
                <Kpi
                  label="Runs"
                  value={fmtNum(Object.values(d.kpis.today.runs).reduce((n, v) => n + v, 0))}
                  hint={
                    Object.entries(d.kpis.today.runs)
                      .map(([s, n]) => `${humanise(s)} ${n}`)
                      .join(' · ') || 'None yet'
                  }
                  href={R.XJ_RUNS}
                />
              </div>
            </Section>

            <Section title="Needs attention">
              <ul className="divide-y divide-[var(--border)] text-sm">
                <AttentionRow
                  label="Suspect runs to confirm or ignore"
                  count={d.attention.suspectRuns}
                  href={`${R.XJ_RUNS}?suspect=open`}
                />
                <AttentionRow
                  label="Quarantined records"
                  count={d.attention.quarantine}
                  href={R.XJ_REVIEW}
                />
                <AttentionRow
                  label="Candidate boards to review"
                  count={d.attention.boardsToReview}
                  href={`${R.XJ_BOARDS}?status=CANDIDATE`}
                />
                <AttentionRow
                  label="Job reports and takedowns"
                  count={d.attention.reports.open}
                  overdue={d.attention.reports.overdue}
                  href={R.XJ_REPORTS}
                />
                <AttentionRow
                  label="Employer opt-out and consent requests"
                  count={d.attention.optOutRequests.open}
                  overdue={d.attention.optOutRequests.overdue}
                  href={`${R.XJ_NOTICES}?tab=requests`}
                />
                <AttentionRow
                  label="Boards in their notice period"
                  count={d.attention.boards.NOTICE_PERIOD ?? 0}
                  href={`${R.XJ_NOTICES}?boardStatus=NOTICE_PERIOD`}
                  neutral
                />
              </ul>
            </Section>
          </div>

          {/* ── Health ── */}
          <Section
            title="Health"
            description="One light per route and source: red means it needs someone now; amber, soon."
            bodyClassName="p-0"
          >
            <div className="overflow-x-auto">
              <table className={T.table}>
                <thead className={T.head}>
                  <tr>
                    <th className={T.th}>Route / source</th>
                    <th className={T.th}>Status</th>
                    <th className={T.th}>Publish mode</th>
                    <th className={T.th}>Live</th>
                    <th className={T.th}>Last success</th>
                    <th className={T.th}>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {d.health.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                        No routes yet.
                      </td>
                    </tr>
                  )}
                  {d.health.flatMap((route) => [
                    <tr
                      key={route.id}
                      className="border-b border-[var(--border)] bg-[var(--bg-secondary)]"
                    >
                      <td className={T.td}>
                        <span className="flex items-center gap-2 font-semibold">
                          <HealthDot light={route.health} />
                          <Link href={R.XJ_ROUTE(route.id)} className="hover:underline">
                            {route.key} — {route.name}
                          </Link>
                        </span>
                      </td>
                      <td className={T.td}>
                        <StatusBadge value={route.status} />
                      </td>
                      <td className={T.td}>{humanise(route.publishMode)}</td>
                      <td className={T.td}>{fmtNum(route.live)}</td>
                      <td className={T.td} />
                      <td className={T.td} />
                    </tr>,
                    ...route.sources.map((s) => (
                      <tr key={s.id} className={T.row}>
                        <td className={`${T.td} pl-8`}>
                          <span className="flex items-center gap-2">
                            <HealthDot light={s.health.light} title={s.health.reason} />
                            <Link href={R.XJ_SOURCE(s.id)} className={T.link}>
                              {s.displayName}
                            </Link>
                            <span className="text-xs text-[var(--text-muted)]">
                              {humanise(s.medium)}
                            </span>
                          </span>
                        </td>
                        <td className={T.td}>
                          <StatusBadge value={s.status} />
                        </td>
                        <td className={T.td}>{humanise(s.publishMode)}</td>
                        <td className={T.td}>{fmtNum(s.live)}</td>
                        <td className={T.td}>{fmtAgo(s.lastSuccessAt)}</td>
                        <td className={`${T.td} text-xs text-[var(--text-secondary)]`}>
                          {s.health.reason}
                          {s.lastError && s.health.light !== 'green' ? (
                            <Tooltip content={s.lastError}>
                              <div className="mt-0.5 line-clamp-2 text-red-600">{s.lastError}</div>
                            </Tooltip>
                          ) : null}
                        </td>
                      </tr>
                    )),
                  ])}
                </tbody>
              </table>
            </div>
          </Section>

          <div className="grid gap-4 lg:grid-cols-3">
            <Section title="Queues" bodyClassName="p-0" className="lg:col-span-1">
              <div className="p-3">
                <DataTable
                  id="xj-overview-queues"
                  data={d.queues}
                  rowKey={(q) => q.name}
                  exportCsv="ingest-queues"
                  search={false}
                  className={T.wrap}
                  tableClassName={T.table}
                  headClassName={T.head}
                  rowClassName={T.row}
                  columns={[
                    {
                      id: 'queue',
                      header: 'Queue',
                      value: (q) => q.name,
                      headerClassName: T.th,
                      cellClassName: `${T.td} font-mono text-xs`,
                      cell: (q) => q.name,
                    },
                    ...(
                      [
                        ['waiting', 'Waiting'],
                        ['active', 'Active'],
                        ['delayed', 'Delayed'],
                      ] as const
                    ).map(([key, label]) => ({
                      id: key,
                      header: label,
                      type: 'number' as const,
                      value: (q: (typeof d.queues)[number]) => q[key],
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (q: (typeof d.queues)[number]) => fmtNum(q[key]),
                    })),
                    {
                      id: 'failed',
                      header: 'Failed',
                      type: 'number',
                      value: (q) => q.failed,
                      headerClassName: T.th,
                      cellClassName: (q) =>
                        `${T.td} ${q.failed ? 'font-semibold text-red-600' : ''}`,
                      cell: (q) => fmtNum(q.failed),
                    },
                  ]}
                />
              </div>
            </Section>

            <Section
              title="Today's runs"
              actions={
                <Link href={R.XJ_RUNS} className="text-primary text-sm hover:underline">
                  All runs
                </Link>
              }
              bodyClassName="p-0"
              className="lg:col-span-2"
            >
              <div className="p-3">
                <DataTable
                  id="xj-overview-runs"
                  data={d.recentRuns}
                  rowKey={(r) => r.id}
                  exportCsv="todays-runs"
                  searchPlaceholder="Search runs…"
                  pageSize={25}
                  className={T.wrap}
                  tableClassName={T.table}
                  headClassName={T.head}
                  rowClassName={T.row}
                  emptyText="No runs today."
                  columns={[
                    {
                      id: 'started',
                      header: 'Started',
                      type: 'date',
                      value: (r) => r.startedAt,
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (r) => (
                        <Link href={R.XJ_RUN(r.id)} className={T.link}>
                          {fmtAgo(r.startedAt)}
                        </Link>
                      ),
                    },
                    {
                      id: 'source',
                      header: 'Source / board',
                      value: (r) => r.source.displayName,
                      searchText: (r) => r.board?.displayName ?? r.board?.boardKey,
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (r) => (
                        <>
                          {r.source.displayName}
                          {r.board && (
                            <span className="text-xs text-[var(--text-muted)]">
                              {' '}
                              / {r.board.displayName ?? r.board.boardKey}
                            </span>
                          )}
                        </>
                      ),
                    },
                    {
                      id: 'operation',
                      header: 'Operation',
                      type: 'enum',
                      filter: true,
                      value: (r) => humanise(r.operation),
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (r) => (
                        <>
                          {humanise(r.operation)}
                          {r.dryRun && (
                            <span className="ml-1 text-xs text-[var(--text-muted)]">(dry run)</span>
                          )}
                        </>
                      ),
                    },
                    {
                      id: 'status',
                      header: 'Status',
                      type: 'enum',
                      filter: true,
                      value: (r) => r.status,
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (r) => <StatusBadge value={r.status} />,
                    },
                    ...(
                      [
                        ['fetched', 'Fetched'],
                        ['created', 'New'],
                        ['published', 'Published'],
                        ['closed', 'Closed'],
                      ] as const
                    ).map(([key, label]) => ({
                      id: key,
                      header: label,
                      type: 'number' as const,
                      value: (r: (typeof d.recentRuns)[number]) => r[key],
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (r: (typeof d.recentRuns)[number]) => fmtNum(r[key]),
                    })),
                  ]}
                />
              </div>
            </Section>
          </div>

          {/* ── What descriptions say (STAGE-FEATURES §9.2) ── */}
          <RequirementsCoverageSection />
        </>
      )}
    </XjPage>
  );
}

function AttentionRow({
  label,
  count,
  overdue,
  href,
  neutral,
}: {
  label: string;
  count: number;
  overdue?: number;
  href: string;
  neutral?: boolean;
}) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between gap-3 py-2.5 hover:underline">
        <span className="text-[var(--text)]">{label}</span>
        <span className="flex items-center gap-2">
          {overdue ? (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
              {fmtNum(overdue)} overdue
            </span>
          ) : null}
          <span
            className={
              count && !neutral
                ? 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800'
                : 'text-xs text-[var(--text-muted)]'
            }
          >
            {fmtNum(count)}
          </span>
        </span>
      </Link>
    </li>
  );
}
