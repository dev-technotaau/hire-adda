'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Check as CheckIcon, ExternalLink, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { promptDialog } from '@/components/ui/dialog-service';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  ConnectRequestItem,
  ConnectRequestReason,
  ConnectRequestStatus,
} from '@/types/external-jobs';
import {
  CountTabs,
  Pager,
  PAGER_SIZES,
  SearchBox,
  StatusBadge,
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
import { BOARD_STATUS_LABEL } from './labels';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

const STATUS_TABS: Array<{ key: ConnectRequestStatus | 'ALL'; label: string }> = [
  { key: 'PENDING', label: 'Waiting' },
  { key: 'APPROVED', label: 'Connected' },
  { key: 'DECLINED', label: 'Declined' },
  { key: 'WITHDRAWN', label: 'Withdrawn' },
  { key: 'REVOKED', label: 'Disconnected by us' },
  { key: 'ALL', label: 'All' },
];
const STATUS_KEYS = STATUS_TABS.map((t) => t.key);

const REASON: Record<
  ConnectRequestReason,
  { label: string; variant: 'info' | 'warning' | 'error' }
> = {
  CHECKING: { label: 'Reading their website', variant: 'info' },
  NOT_PROVEN: { label: 'Not shown to be theirs', variant: 'warning' },
  LINKED_ELSEWHERE: { label: 'Listed under another company', variant: 'error' },
};

const STATUS_VARIANT: Record<ConnectRequestStatus, 'warning' | 'success' | 'error' | 'neutral'> = {
  PENDING: 'warning',
  APPROVED: 'success',
  DECLINED: 'error',
  WITHDRAWN: 'neutral',
  REVOKED: 'neutral',
};

/**
 * Connect your ATS requests that weren't applied at once (backend
 * ingest/connect-ownership.ts): nothing showed the board is the company's
 * (its address isn't on a domain someone on their account verified by
 * email, and their website doesn't link to it), or another company has the
 * board. Approving applies the connection (it is refused while another
 * company has the board: merge the companies or move the board first);
 * declining sends the employer the reason.
 */
export function ConnectRequestsPanel({
  companyId,
}: {
  /** One company's requests only (its page in Companies) */
  companyId?: string;
} = {}) {
  const [status, setStatus] = useUrlParam<ConnectRequestStatus | 'ALL'>(
    'connect.status',
    // On a company's page its whole history is what matters
    companyId ? 'ALL' : 'PENDING',
    STATUS_KEYS,
  );
  const [q, setQ, query] = useUrlSearch('connect.q', { delay: 350 });
  const [page, setPage] = useUrlNumber('connect.page', 1);
  const [limit, setLimit] = useUrlPageSize('connect.size', 50, PAGER_SIZES);
  const [sort, setSort] = useUrlServerSort('connect.sort');
  const { act, busy } = useAct();
  const { can } = useCan();
  const canDecide = can(PERM.EXTERNAL_JOBS_BOARDS_APPROVE);

  const filter = {
    status: status === 'ALL' ? undefined : status,
    q: query || undefined,
    companyId,
    ...sortParams(sort),
  };
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'connect-requests', filter, page, limit],
    queryFn: () => xjService.connectRequests({ ...filter, page, limit }),
  });
  const rows = data?.items ?? [];
  const counts = data?.statusCounts ?? {};

  async function approve(r: ConnectRequestItem) {
    const note = await promptDialog({
      title: `Connect ${r.boardKey} to ${r.company.companyName}?`,
      message:
        'Its jobs are listed as theirs from the next run, and they can disconnect it (which closes those jobs).',
      label: 'Note (optional, kept with the request)',
      confirmLabel: 'Connect',
      multiline: true,
    });
    if (note === null) return;
    await act(`approve-${r.id}`, () => xjService.approveConnectRequest(r.id, note || undefined), {
      success: 'Connected: the employer has been told',
    });
  }

  async function decline(r: ConnectRequestItem) {
    const note = await promptDialog({
      title: `Decline ${r.company.companyName}'s request?`,
      message: 'The employer is emailed this reason.',
      label: 'Reason',
      placeholder: 'e.g. This board belongs to Acme Corporation (acme.com), not your company.',
      confirmLabel: 'Decline',
      multiline: true,
      required: true,
    });
    if (!note?.trim()) return;
    await act(`decline-${r.id}`, () => xjService.declineConnectRequest(r.id, note.trim()), {
      success: 'Declined: the employer has been told',
    });
  }

  const columns: DataTableColumn<ConnectRequestItem>[] = [
    {
      id: 'company',
      header: 'Company',
      sortKey: 'company',
      value: (r) => r.company.companyName,
      searchText: (r) => `${r.company.primaryDomain ?? ''} ${r.requester?.email ?? ''}`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <div className="font-medium text-[var(--text)]">
            <Link href={R.XJ_COMPANY(r.company.id)} className="hover:underline">
              {r.company.companyName}
            </Link>
            {r.company.isVerified && (
              <Badge variant="success" size="sm" className="ml-1.5">
                Verified
              </Badge>
            )}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {r.company.primaryDomain ?? r.company.website ?? 'No website'}
          </div>
          {r.requester && (
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              {r.requester.name ?? r.requester.email}
              {r.requester.name ? ` · ${r.requester.email}` : ''}
              {!r.requester.isEmailVerified && ' (email not verified)'}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'board',
      header: 'Board',
      sortKey: 'board',
      value: (r) => `${r.source.displayName} ${r.boardKey}`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <div className="text-xs text-[var(--text-muted)]">{r.source.displayName}</div>
          <div className="flex items-center gap-1 font-mono text-xs text-[var(--text)]">
            {r.boardKey}
            {r.boardUrl && (
              <a
                href={r.boardUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label="Open the board"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          {r.board ? (
            <div className="mt-1 space-y-0.5 text-xs text-[var(--text-secondary)]">
              <div>
                {BOARD_STATUS_LABEL[r.board.status] ?? r.board.status} · {fmtNum(r.board.liveJobs)}{' '}
                live
                {r.board.discoveredVia ? ` · found by ${r.board.discoveredVia}` : ''}
              </div>
              {r.board.company && (
                <div className={r.board.company.id === r.company.id ? '' : 'text-red-700'}>
                  Listed under{' '}
                  <Link href={R.XJ_COMPANY(r.board.company.id)} className="hover:underline">
                    {r.board.company.companyName}
                  </Link>
                  {r.board.company.unclaimed ? ' (unclaimed page)' : ''}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-1 text-xs text-[var(--text-muted)]">New board</div>
          )}
        </>
      ),
    },
    {
      id: 'why',
      header: 'Why it waits',
      value: (r) => (r.status === 'PENDING' ? REASON[r.reason]?.label : r.status),
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (r) => <Evidence r={r} />,
    },
    {
      id: 'createdAt',
      header: 'Asked',
      type: 'date',
      sortKey: 'createdAt',
      value: (r) => r.createdAt,
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) => (
        <Tooltip content={fmtDateTime(r.createdAt)} inline>
          <span>{fmtAgo(r.createdAt)}</span>
        </Tooltip>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortKey: 'status',
      value: (r) => r.status,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Badge variant={STATUS_VARIANT[r.status]} size="sm">
            {STATUS_TABS.find((t) => t.key === r.status)?.label ?? r.status}
          </Badge>
          {r.decidedAt && (
            <div className="mt-1 text-xs text-[var(--text-muted)]">
              {r.decidedByName ?? 'Someone'} · {fmtAgo(r.decidedAt)}
            </div>
          )}
          {r.decisionNote && (
            <div className="mt-1 max-w-xs text-xs text-[var(--text-secondary)]">
              {r.decisionNote}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (r) =>
        r.status === 'PENDING' &&
        canDecide && (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              leftIcon={<CheckIcon className="h-4 w-4" />}
              isLoading={busy === `approve-${r.id}`}
              disabled={r.reason === 'CHECKING'}
              tooltip={
                r.reason === 'CHECKING'
                  ? 'The website check runs first (a few minutes)'
                  : 'Connect it to this company'
              }
              onClick={() => approve(r)}
            >
              Connect
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<X className="h-4 w-4" />}
              isLoading={busy === `decline-${r.id}`}
              onClick={() => decline(r)}
            >
              Decline
            </Button>
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      {!companyId && (
        <p className="text-sm text-[var(--text-secondary)]">
          &quot;Connect your ATS&quot; asks that weren&apos;t connected at once. A board connects by
          itself when its address is on a domain someone on the company&apos;s account verified by
          email, or when their own website links to it. These didn&apos;t show that, or another
          company has the board. Until you decide, the board is left as it is.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={STATUS_TABS.map((t) => ({
            ...t,
            count:
              t.key === 'ALL'
                ? Object.values(counts).reduce((a, b) => a + b, 0)
                : (counts[t.key] ?? 0),
          }))}
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Company or board…"
          className="w-60"
        />
      </div>
      <DataTable
        id="xj-connect-requests"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="ats-connect-requests"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText={
                status === 'PENDING' ? 'No connection request is waiting.' : 'No requests here.'
              }
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={setPage}
          onLimit={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

/** What the checks found, for the reviewer. */
function Evidence({ r }: { r: ConnectRequestItem }) {
  const checks = r.checks ?? {};
  const verified = checks.verifiedDomains ?? [];
  const site = checks.website;
  return (
    <div className="space-y-1 text-xs text-[var(--text-secondary)]">
      {r.status === 'PENDING' && REASON[r.reason] && (
        <Badge variant={REASON[r.reason].variant} size="sm">
          {REASON[r.reason].label}
        </Badge>
      )}
      {r.proof && (
        <div className="text-emerald-700">
          {r.proof === 'DOMAIN'
            ? `On their verified domain${checks.proofDomain ? ` ${checks.proofDomain}` : ''}`
            : 'Linked from their own website'}
        </div>
      )}
      <div>
        Verified domains:{' '}
        {verified.length ? (
          <span className="font-mono">{verified.join(', ')}</span>
        ) : (
          <span className="text-amber-700">none (no verified work email on the account)</span>
        )}
      </div>
      {checks.listedUnder && (
        <div className="text-red-700">
          Listed under {checks.listedUnder.companyName}
          {checks.listedUnder.unclaimed ? ' (an unclaimed page: merge it from Companies)' : ''}
        </div>
      )}
      {site &&
        (site.found ? (
          <div>
            Found on{' '}
            <a
              href={site.found.page}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-primary hover:underline"
            >
              {site.found.page}
            </a>
          </div>
        ) : (
          <div>
            Website read, no link to the board
            {site.pagesRead.length
              ? `: ${site.pagesRead.map((p) => `${p.start} (${p.status})`).join(', ')}`
              : ' (no page on a verified domain to read)'}
          </div>
        ))}
      {checks.boardStatus && (
        <div>
          Board when asked: <StatusBadge value={checks.boardStatus} />
        </div>
      )}
    </div>
  );
}
