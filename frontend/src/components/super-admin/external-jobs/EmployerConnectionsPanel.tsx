'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Pause, Play, RefreshCw, Unplug } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { promptDialog } from '@/components/ui/dialog-service';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { EmployerConnection, EmployerConnectionState } from '@/types/external-jobs';
import {
  CountTabs,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  fmtAgo,
  fmtDateTime,
  fmtNum,
  useAct,
  useCan,
} from './ui';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

/** The tabs: the states staff act on, then the rest together. */
type Tab = 'all' | 'syncing' | 'paused' | 'awaiting activation' | 'disconnected' | 'other';
const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'syncing', label: 'Syncing' },
  { key: 'paused', label: 'Paused' },
  { key: 'awaiting activation', label: 'Awaiting activation' },
  { key: 'disconnected', label: 'Disconnected' },
  { key: 'other', label: 'Other' },
];
const TAB_KEYS = TABS.map((t) => t.key);
const MAIN: EmployerConnectionState[] = [
  'syncing',
  'paused',
  'awaiting activation',
  'disconnected',
];
const tabOf = (s: EmployerConnectionState): Tab =>
  (MAIN as string[]).includes(s) ? (s as Tab) : 'other';

const STATE_VARIANT: Record<
  EmployerConnectionState,
  'success' | 'warning' | 'neutral' | 'error' | 'info'
> = {
  syncing: 'success',
  paused: 'warning',
  'awaiting activation': 'info',
  disconnected: 'neutral',
  'board not found': 'error',
  'opted out': 'neutral',
  rejected: 'error',
  pending: 'info',
  removed: 'neutral',
  failing: 'error',
};

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Connect your ATS, every employer's side (backend ingest/admin/connections.ts):
 * each board or feed a registered employer connected, how it was shown to be
 * theirs, how it syncs, and Hire Adda's actions on it. Run, pause and resume
 * are the board's usual actions; Disconnect stops it and closes the jobs it
 * brought, as the employer's own Disconnect does, emails them the reason, and
 * stops an earlier approval from connecting it again at once. Requests that
 * still wait are on Connection requests.
 */
export function EmployerConnectionsPanel({
  companyId,
}: {
  /** One company's connections only (its page in Companies) */
  companyId?: string;
} = {}) {
  const [tab, setTab] = useUrlParam<Tab>('connections.tab', 'all', TAB_KEYS);
  const { act, busy } = useAct();
  const { can } = useCan();
  const canDisconnect = can(PERM.EXTERNAL_JOBS_BOARDS_APPROVE);
  const canPause = can(PERM.EXTERNAL_JOBS_BOARDS_EDIT);
  const canRun = can(PERM.EXTERNAL_JOBS_SOURCES_RUN);

  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'employer-connections', companyId ?? 'all'],
    queryFn: () => xjService.employerConnections({ companyId }),
  });
  const all = useMemo(() => data?.items ?? [], [data]);
  const rows = useMemo(
    () => (tab === 'all' ? all : all.filter((c) => tabOf(c.state) === tab)),
    [all, tab],
  );
  const tabCount = (t: Tab) =>
    t === 'all' ? all.length : all.filter((c) => tabOf(c.state) === t).length;

  async function disconnect(c: EmployerConnection) {
    const reason = await promptDialog({
      title: `Disconnect ${c.company?.companyName ?? 'this employer'}'s ${c.ats}?`,
      message: `It stops syncing and the ${fmtNum(c.liveJobs)} live ${c.liveJobs === 1 ? 'job' : 'jobs'} it brought close. The employer is emailed your reason, and connecting it again needs fresh proof or a new review.`,
      label: 'Reason (sent to the employer)',
      confirmLabel: 'Disconnect',
      multiline: true,
      required: true,
    });
    if (!reason?.trim()) return;
    await act(
      `disconnect-${c.id}`,
      () =>
        c.kind === 'board'
          ? xjService.staffDisconnectBoard(c.id, reason.trim())
          : xjService.staffDisconnectFeed(c.id, reason.trim()),
      {
        success: (r) =>
          `Disconnected${r.closed ? `: ${fmtNum(r.closed)} ${r.closed === 1 ? 'job' : 'jobs'} closed` : ''}`,
      },
    );
  }

  const columns: DataTableColumn<EmployerConnection>[] = [
    ...(companyId
      ? []
      : [
          {
            id: 'company',
            header: 'Company',
            value: (c: EmployerConnection) => c.company?.companyName ?? null,
            searchText: (c: EmployerConnection) =>
              `${c.company?.primaryDomain ?? ''} ${c.connectedBy?.email ?? ''}`,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (c: EmployerConnection) =>
              c.company ? (
                <>
                  <Link
                    href={R.XJ_COMPANY(c.company.id)}
                    className="font-medium text-[var(--text)] hover:underline"
                  >
                    {c.company.companyName}
                  </Link>
                  {c.company.isVerified && (
                    <Badge variant="success" size="sm" className="ml-1.5">
                      Verified
                    </Badge>
                  )}
                  <div className="text-xs text-[var(--text-muted)]">
                    {c.company.primaryDomain ?? '—'}
                  </div>
                </>
              ) : (
                <span className="text-[var(--text-muted)]">—</span>
              ),
          } satisfies DataTableColumn<EmployerConnection>,
        ]),
    {
      id: 'connection',
      header: 'Connection',
      value: (c) => `${c.ats} ${c.value}`,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-xs`,
      cell: (c) => (
        <>
          <div className="text-xs text-[var(--text-muted)]">
            {c.ats} · {c.kind === 'board' ? 'board' : 'feed'}
          </div>
          <div className="flex items-center gap-1 font-mono text-xs break-all text-[var(--text)]">
            {c.value}
            {c.url && (
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label="Open it"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <div className="mt-0.5 text-xs">
            {c.kind === 'board' ? (
              <Link
                href={`${R.XJ_BOARDS}?status=ALL&boards.q=${encodeURIComponent(c.value)}`}
                className="text-primary hover:underline"
              >
                Board
              </Link>
            ) : (
              <Link href={R.XJ_SOURCE(c.source.id)} className="text-primary hover:underline">
                Source
              </Link>
            )}
          </div>
        </>
      ),
    },
    {
      id: 'state',
      header: 'State',
      type: 'enum',
      value: (c) => label(c.state),
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-xs`,
      cell: (c) => (
        <>
          <Badge variant={STATE_VARIANT[c.state]} size="sm">
            {label(c.state)}
          </Badge>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">{c.how}</div>
          {c.pauseReason && c.state !== 'syncing' && (
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">{c.pauseReason}</div>
          )}
        </>
      ),
    },
    {
      id: 'connectedAt',
      header: 'Connected',
      type: 'date',
      value: (c) => c.connectedAt,
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (c) => (
        <>
          <Tooltip content={fmtDateTime(c.connectedAt)} inline>
            <span>{fmtAgo(c.connectedAt)}</span>
          </Tooltip>
          {c.connectedBy && (
            <div className="text-xs text-[var(--text-muted)]">{c.connectedBy.name}</div>
          )}
        </>
      ),
    },
    {
      id: 'lastSuccessAt',
      header: 'Last sync',
      type: 'date',
      value: (c) => c.lastSuccessAt,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-xs`,
      cell: (c) => (
        <>
          <Tooltip content={fmtDateTime(c.lastSuccessAt)} inline>
            <span>{fmtAgo(c.lastSuccessAt)}</span>
          </Tooltip>
          {c.lastError && (
            <Tooltip content={c.lastError}>
              <div className="mt-0.5 line-clamp-2 text-xs text-red-700">{c.lastError}</div>
            </Tooltip>
          )}
        </>
      ),
    },
    {
      id: 'liveJobs',
      header: 'Live jobs',
      type: 'number',
      value: (c) => c.liveJobs,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (c) => fmtNum(c.liveJobs),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (c) => (
        <div className="flex justify-end gap-1">
          {c.kind === 'board' && c.status === 'ACTIVE' && canRun && (
            <IconButton
              title="Run now"
              busy={busy === `run-${c.id}`}
              onClick={() =>
                act(`run-${c.id}`, () => xjService.boardAction(c.id, 'run'), {
                  success: 'Run queued',
                })
              }
            >
              <RefreshCw className="h-4 w-4" />
            </IconButton>
          )}
          {c.kind === 'board' && c.status === 'ACTIVE' && canPause && (
            <IconButton
              title="Pause (it keeps the employer's consent)"
              busy={busy === `pause-${c.id}`}
              onClick={() =>
                act(`pause-${c.id}`, () => xjService.boardAction(c.id, 'pause'), {
                  confirm: {
                    title: `Pause ${c.value}?`,
                    message:
                      'Fetching stops. Its live jobs stay until the staleness fuse hides them. The employer stays connected.',
                    confirmLabel: 'Pause',
                  },
                  success: 'Paused',
                })
              }
            >
              <Pause className="h-4 w-4" />
            </IconButton>
          )}
          {c.kind === 'board' && c.state === 'paused' && canPause && (
            <IconButton
              title="Resume"
              busy={busy === `resume-${c.id}`}
              onClick={() =>
                act(`resume-${c.id}`, () => xjService.boardAction(c.id, 'resume'), {
                  success: 'Resumed',
                })
              }
            >
              <Play className="h-4 w-4" />
            </IconButton>
          )}
          {canDisconnect &&
            !['disconnected', 'removed', 'opted out', 'rejected'].includes(c.state) && (
              <IconButton
                title="Disconnect (the employer is emailed why)"
                danger
                busy={busy === `disconnect-${c.id}`}
                onClick={() => disconnect(c)}
              >
                <Unplug className="h-4 w-4" />
              </IconButton>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {!companyId && (
        <p className="text-sm text-[var(--text-secondary)]">
          Every board and feed a registered employer connected with &quot;Connect your ATS&quot;:
          how it was shown to be theirs, how it syncs, and the jobs it brought. Disconnect stops it
          and closes those jobs, as the employer&apos;s own Disconnect does, and emails them your
          reason. Asks that still wait are on Connection requests.
        </p>
      )}
      <CountTabs
        tabs={TABS.map((t) => ({ ...t, count: tabCount(t.key) }))}
        value={tab}
        onChange={setTab}
      />
      {data?.capped && (
        <p className="text-xs text-amber-700">
          Showing the newest {fmtNum(data.total)} connections; older ones aren&apos;t listed.
        </p>
      )}
      <DataTable
        id={companyId ? 'xj-company-connections' : 'xj-employer-connections'}
        data={rows}
        columns={columns}
        rowKey={(c) => `${c.kind}-${c.id}`}
        defaultSort={[{ id: 'connectedAt', desc: true }]}
        pageSize={companyId ? undefined : 50}
        exportCsv="ats-employer-connections"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[960px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText={
                companyId
                  ? 'This company hasn’t connected an ATS.'
                  : 'No employer has connected an ATS here yet.'
              }
            />
          )
        }
      />
    </div>
  );
}

function IconButton({
  title,
  busy,
  danger,
  onClick,
  children,
}: {
  title: string;
  busy?: boolean;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip content={title} inline>
      <button
        type="button"
        aria-label={title}
        disabled={busy}
        onClick={onClick}
        className={`rounded p-1.5 hover:bg-[var(--bg-tertiary)] disabled:opacity-50 ${
          danger ? 'text-red-600' : 'text-[var(--text-secondary)]'
        }`}
      >
        {children}
      </button>
    </Tooltip>
  );
}
