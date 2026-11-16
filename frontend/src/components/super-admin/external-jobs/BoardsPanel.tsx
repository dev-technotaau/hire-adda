'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Check as CheckIcon,
  ExternalLink,
  Info,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  BoardActionName,
  BoardListItem,
  BoardStatus,
  BoardUpdate,
} from '@/types/external-jobs';
import {
  Check,
  Field,
  FilterSelect,
  Pager,
  SearchBox,
  SelectionBar,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  CountTabs,
  fmtAgo,
  fmtDate,
  fmtDateTime,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
  useCan,
  PAGER_SIZES,
  useRouteOptions,
  useSourceOptions,
} from './ui';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import {
  BOARD_STATUS_LABEL,
  LEGAL_BASIS_LABEL,
  NOTICE_STATUS_LABEL,
  OPERATION_LABEL,
  RUN_STATUS_LABEL,
} from './labels';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

/** How a board was found (JobSourceBoard.discoveredVia). */
const DISCOVERED_VIA_OPTIONS = [
  { value: 'workable-feed', label: 'Workable feed' },
  { value: 'fingerprint', label: 'Careers-page fingerprint' },
  { value: 'probe', label: 'Name probe' },
  { value: 'census', label: 'Census (22 Oct)' },
  { value: 'employer', label: 'Connect your ATS' },
  { value: 'admin', label: 'Added by hand' },
];

const STATUS_TABS: Array<{ key: BoardStatus | 'ALL'; label: string }> = [
  { key: 'CANDIDATE', label: 'To review' },
  { key: 'NOTICE_PERIOD', label: 'Notice period' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'PAUSED', label: 'Paused' },
  { key: 'OPTED_OUT', label: 'Opted out' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'DEAD', label: 'Dead' },
  { key: 'ALL', label: 'All' },
];
const STATUS_KEYS = STATUS_TABS.map((t) => t.key);

const APPROVE_MESSAGE =
  'Each board goes live at its next run (after the notice period, if its source sets one) and stays listed until the employer opts out. Employers of public careers API boards are sent the notice.';

/** The selection bar's actions (purge is one board at a time) */
type BulkAction = Exclude<BoardActionName, 'purge'>;

/** What the selection bar asks before each action (Reject asks for its reason instead) */
const BULK_CONFIRM: Record<Exclude<BulkAction, 'reject'>, { label: string; message: string }> = {
  approve: { label: 'Approve', message: APPROVE_MESSAGE },
  pause: {
    label: 'Pause',
    message:
      'Fetching stops for these boards. Their live jobs stay until the staleness fuse hides them.',
  },
  resume: { label: 'Resume', message: 'These boards are fetched again at their next run.' },
  run: { label: 'Run now', message: 'A run is queued for each of these boards that is active.' },
};

/** Boards "Approve all" sends per request */
const APPROVE_ALL_CHUNK = 100;

const ACTION_PERMISSION: Record<BoardActionName, string> = {
  approve: PERM.EXTERNAL_JOBS_BOARDS_APPROVE,
  reject: PERM.EXTERNAL_JOBS_BOARDS_APPROVE,
  pause: PERM.EXTERNAL_JOBS_BOARDS_EDIT,
  resume: PERM.EXTERNAL_JOBS_BOARDS_EDIT,
  run: PERM.EXTERNAL_JOBS_SOURCES_RUN,
  purge: PERM.EXTERNAL_JOBS_SOURCES_PURGE,
};

/**
 * Boards on multi-board providers (free-routes §4; master §9.1 "Boards"):
 * the candidate review (approve sends the employer's notice), pause, resume,
 * run, purge, and each board's contact, cadence and company.
 */
export function BoardsPanel({
  sourceId: fixedSourceId,
  initialStatus = 'CANDIDATE',
  canAdd,
  careersSites,
}: {
  /** Show one source's boards only */
  sourceId?: string;
  initialStatus?: BoardStatus | 'ALL';
  /** The source is multi-board (boards can be added by hand) */
  canAdd?: boolean;
  /** The source reads employers' own careers sites: a board is a site (D31) */
  careersSites?: boolean;
}) {
  // Kept in the address (?status=, which links already use), so a reload or
  // Back keeps the tab
  const [status, setStatus] = useUrlParam<BoardStatus | 'ALL'>(
    'status',
    initialStatus,
    STATUS_KEYS,
  );
  // The other filters, sort and page live in the address under "boards." (this
  // panel also sits in a source's page beside other tabs' lists)
  const [sourceId, setSourceId] = useUrlParam('boards.source', fixedSourceId ?? '');
  const [routeId, setRouteId] = useUrlParam('boards.route', '');
  const [discoveredVia, setDiscoveredVia] = useUrlParam('boards.via', '', [
    '',
    ...DISCOVERED_VIA_OPTIONS.map((o) => o.value),
  ]);
  const [consent, setConsent] = useUrlParam('boards.consent', '', ['', 'yes', 'no']);
  const [postsForOthers, setPostsForOthers] = useUrlParam('boards.others', '', ['', 'yes', 'no']);
  const [sort, setSort] = useUrlParam<'discovered' | 'name' | 'india' | 'lastRun'>(
    'boards.order',
    'discovered',
    ['discovered', 'name', 'india', 'lastRun'],
  );
  // A column picked in the table header; the sort menu clears it
  const [columnSort, setColumnSort] = useUrlServerSort('boards.sort');
  const [q, setQ, query] = useUrlSearch('boards.q', { delay: 350 });
  const [page, setPage] = useUrlNumber('boards.page', 1);
  const [limit, setLimit] = useUrlPageSize('boards.size', 50, PAGER_SIZES);
  const sel = useBulkSelect();
  const { act, busy } = useAct();
  const { can } = useCan();
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);
  const [editing, setEditing] = useState<BoardListItem | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const filter = {
    sourceId: fixedSourceId ?? (sourceId || undefined),
    routeId: fixedSourceId ? undefined : routeId || undefined,
    discoveredVia: discoveredVia || undefined,
    status: status === 'ALL' ? undefined : [status],
    consent: (consent || undefined) as 'yes' | 'no' | undefined,
    postsForOthers: (postsForOthers || undefined) as 'yes' | 'no' | undefined,
    q: query || undefined,
    sort,
    ...sortParams(columnSort),
  };
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'boards', filter, page, limit],
    queryFn: () => xjService.boards({ ...filter, page, limit }),
  });
  const rows = data?.items ?? [];
  const pageIds = rows.map((r) => r.id);
  const counts = data?.statusCounts ?? {};
  // "Approve all" on To review: the boards matching the filters
  const toReview = status === 'CANDIDATE' ? (data?.total ?? 0) : 0;
  const [approvingAll, setApprovingAll] = useState<{ done: number; total: number } | null>(null);

  const sourceColumn: DataTableColumn<BoardListItem> = {
    id: 'source',
    header: 'Source',
    sortKey: 'source',
    value: (b) => b.source.displayName,
    headerClassName: T.th,
    cellClassName: T.td,
    cell: (b) => (
      <Link href={R.XJ_SOURCE(b.source.id)} className="hover:underline">
        {b.source.displayName}
      </Link>
    ),
  };
  const columns: DataTableColumn<BoardListItem>[] = [
    {
      id: 'select',
      header: (
        <Check
          label="Select page"
          checked={sel.allOnPage(pageIds)}
          indeterminate={sel.someOnPage(pageIds)}
          onChange={(on) => sel.setPage(pageIds, on)}
        />
      ),
      label: 'Select',
      pin: 'start',
      headerClassName: 'w-10 px-3 py-2.5',
      cellClassName: 'px-3 py-2.5 align-top',
      cell: (b) => (
        <Check
          label={`Select ${b.boardKey}`}
          checked={sel.isSelected(b.id)}
          onChange={() => sel.toggle(b.id)}
        />
      ),
    },
    {
      id: 'board',
      header: 'Board',
      sortKey: 'board',
      value: (b) => b.displayName ?? b.boardKey,
      searchText: (b) => `${b.boardKey} ${b.primaryDomain ?? ''} ${b.company?.companyName ?? ''}`,
      exportValue: (b) =>
        [b.displayName ?? b.boardKey, b.boardKey, b.primaryDomain, b.company?.companyName]
          .filter(Boolean)
          .join(' · '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
            {b.displayName ?? b.boardKey}
            {(b.boardUrl || b.careersUrl) && (
              <Tooltip content="Open the board" inline>
                <a
                  href={b.boardUrl || b.careersUrl || undefined}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="text-[var(--text-muted)] hover:text-[var(--text)]"
                  aria-label="Open the board"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Tooltip>
            )}
          </div>
          <div className="font-mono text-xs text-[var(--text-muted)]">{b.boardKey}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {b.primaryDomain ?? '—'}
            {b.company && (
              <>
                {' · '}
                <Link href={R.XJ_COMPANY(b.company.id)} className="hover:underline">
                  {b.company.companyName}
                </Link>
              </>
            )}
          </div>
          {b.postsForOthers && (
            <div className="text-xs text-amber-700">Posts for other employers</div>
          )}
        </>
      ),
    },
    ...(fixedSourceId ? [] : [sourceColumn]),
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (b) => BOARD_STATUS_LABEL[b.status],
      exportValue: (b) =>
        `${BOARD_STATUS_LABEL[b.status]} (${LEGAL_BASIS_LABEL[b.effectiveLegalBasis]})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          <StatusBadge value={b.status} label={BOARD_STATUS_LABEL[b.status]} />
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
            {LEGAL_BASIS_LABEL[b.effectiveLegalBasis]}
          </div>
          {b.connectedBy && (
            <div className="text-xs text-emerald-700">Connected by the employer</div>
          )}
        </>
      ),
    },
    {
      id: 'india',
      header: 'India jobs',
      type: 'number',
      sortKey: 'india',
      value: (b) => b.lastIndiaCount,
      exportValue: (b) =>
        `${b.lastIndiaCount ?? 0} (${b.lastFreshIndiaCount ?? 0} fresh, ${b.lastJobCount ?? 0} total)`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          {fmtNum(b.lastIndiaCount)}
          <div className="text-xs text-[var(--text-muted)]">
            {fmtNum(b.lastFreshIndiaCount)} fresh · {fmtNum(b.lastJobCount)} total
          </div>
        </>
      ),
    },
    {
      id: 'live',
      header: 'Live',
      type: 'number',
      value: (b) => b.live,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => fmtNum(b.live),
    },
    {
      id: 'notice',
      header: 'Notice',
      sortKey: 'noticeSentAt',
      value: (b) => b.noticeContact,
      exportValue: (b) =>
        [
          b.noticeContact ?? 'No contact',
          b.noticePeriodEndsAt ? `ends ${fmtDate(b.noticePeriodEndsAt)}` : null,
        ]
          .filter(Boolean)
          .join(', '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          <div className="text-xs">
            {b.noticeContact ?? <span className="text-[var(--text-muted)]">No contact</span>}
          </div>
          {b.noticePeriodEndsAt && (
            <div className="text-xs text-[var(--text-muted)]">
              Ends {fmtDate(b.noticePeriodEndsAt)}
            </div>
          )}
          {b.status === 'NOTICE_PERIOD' || b.noticeSentAt ? (
            <Link
              href={`${R.XJ_NOTICES}?boardId=${b.id}`}
              className="text-primary text-xs hover:underline"
            >
              Notices
            </Link>
          ) : null}
        </>
      ),
    },
    {
      id: 'lastFetch',
      header: 'Last fetch',
      type: 'date',
      sortKey: 'lastFetchAt',
      value: (b) => b.lastFetchAt,
      exportValue: (b) => (b.lastError ? `${b.lastFetchAt ?? ''} — ${b.lastError}` : b.lastFetchAt),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          {fmtAgo(b.lastFetchAt)}
          {b.lastError && (
            <Tooltip content={b.lastError}>
              <div className="mt-0.5 line-clamp-2 max-w-[220px] text-xs text-red-600">
                {b.lastError}
              </div>
            </Tooltip>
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
      cell: (b) => (
        <div className="flex justify-end gap-1">
          {(b.status === 'CANDIDATE' || b.status === 'REJECTED') &&
            can(ACTION_PERMISSION.approve) && (
              <IconButton
                title="Approve"
                busy={busy === `approve-${b.id}`}
                onClick={() => run(b, 'approve')}
              >
                <CheckIcon className="h-4 w-4 text-emerald-600" />
              </IconButton>
            )}
          {b.status === 'CANDIDATE' && can(ACTION_PERMISSION.reject) && (
            <IconButton
              title="Reject"
              busy={busy === `reject-${b.id}`}
              onClick={() => run(b, 'reject')}
            >
              <X className="h-4 w-4 text-red-600" />
            </IconButton>
          )}
          {b.status === 'ACTIVE' && can(ACTION_PERMISSION.run) && (
            <IconButton title="Run now" busy={busy === `run-${b.id}`} onClick={() => run(b, 'run')}>
              <RefreshCw className="h-4 w-4" />
            </IconButton>
          )}
          {b.status === 'ACTIVE' && can(ACTION_PERMISSION.pause) && (
            <IconButton
              title="Pause"
              busy={busy === `pause-${b.id}`}
              onClick={() => run(b, 'pause')}
            >
              <Pause className="h-4 w-4" />
            </IconButton>
          )}
          {b.status === 'PAUSED' && can(ACTION_PERMISSION.resume) && (
            <IconButton
              title="Resume"
              busy={busy === `resume-${b.id}`}
              onClick={() => run(b, 'resume')}
            >
              <Play className="h-4 w-4" />
            </IconButton>
          )}
          <IconButton title="Details" onClick={() => setViewing(b.id)}>
            <Info className="h-4 w-4" />
          </IconButton>
          {can(PERM.EXTERNAL_JOBS_BOARDS_EDIT) && (
            <IconButton title="Edit" onClick={() => setEditing(b)}>
              <Pencil className="h-4 w-4" />
            </IconButton>
          )}
          {can(ACTION_PERMISSION.purge) && b.live > 0 && (
            <IconButton
              title="Purge its jobs"
              busy={busy === `purge-${b.id}`}
              onClick={() => run(b, 'purge')}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </IconButton>
          )}
        </div>
      ),
    },
  ];

  async function run(board: BoardListItem, action: BoardActionName) {
    let note: string | undefined;
    if (action === 'reject') {
      const r = await promptDialog({
        title: `Reject ${board.displayName ?? board.boardKey}`,
        message: 'A rejected board is remembered: discovery never brings it back.',
        label: 'Why (kept on the board)',
        confirmLabel: 'Reject',
        required: true,
        multiline: true,
      });
      if (r === null) return;
      note = r;
    }
    if (action === 'purge') {
      const ok = await promptDialog({
        title: `Purge ${board.displayName ?? board.boardKey}`,
        message:
          'Every job from this board is closed and its descriptions dropped. Type PURGE to confirm.',
        label: 'Confirmation',
        confirmLabel: 'Purge',
        required: true,
      });
      if (ok !== 'PURGE') return;
    }
    await act(`${action}-${board.id}`, () => xjService.boardAction(board.id, action, { note }), {
      confirm:
        action === 'approve'
          ? {
              title: `Approve ${board.displayName ?? board.boardKey}`,
              message:
                board.effectiveLegalBasis === 'PUBLIC_CAREERS_API'
                  ? 'The board goes live at its next run (after the notice period, if its source sets one) and stays listed until the employer opts out. The employer is sent the notice.'
                  : 'The board goes live at its next run.',
              confirmLabel: 'Approve',
            }
          : undefined,
      success:
        action === 'approve'
          ? 'Approved'
          : action === 'run'
            ? 'Run queued'
            : action === 'purge'
              ? 'Purged'
              : `Board ${action === 'resume' ? 'resumed' : action === 'pause' ? 'paused' : 'rejected'}`,
    });
  }

  async function bulk(action: BulkAction) {
    const boards = `${fmtNum(sel.count)} board${sel.count === 1 ? '' : 's'}`;
    let note: string | undefined;
    if (action === 'reject') {
      const r = await promptDialog({
        title: `Reject ${boards}`,
        label: 'Why',
        confirmLabel: 'Reject',
        required: true,
      });
      if (r === null) return;
      note = r;
    }
    const res = await act(`bulk-${action}`, () => xjService.bulkBoards(sel.ids, action, { note }), {
      confirm:
        action === 'reject'
          ? undefined
          : {
              title: `${BULK_CONFIRM[action].label} ${boards}`,
              message: BULK_CONFIRM[action].message,
              confirmLabel: BULK_CONFIRM[action].label,
              variant: 'warning',
            },
      success: (r) => `${r.succeeded} done${r.failed ? `, ${r.failed} failed` : ''}`,
    });
    if (res) sel.clear();
  }

  // Every board to review that matches the filters, a chunk per request
  async function approveAll() {
    const res = await act(
      'approve-all',
      async () => {
        const { ids, total } = await xjService.boardIds({ ...filter, status: ['CANDIDATE'] });
        let succeeded = 0;
        let failed = 0;
        for (let i = 0; i < ids.length; i += APPROVE_ALL_CHUNK) {
          setApprovingAll({ done: i, total: ids.length });
          const r = await xjService.bulkBoards(ids.slice(i, i + APPROVE_ALL_CHUNK), 'approve');
          succeeded += r.succeeded;
          failed += r.failed;
        }
        return { succeeded, failed, left: total - ids.length };
      },
      {
        confirm: {
          title: `Approve all ${fmtNum(toReview)} board${toReview === 1 ? '' : 's'} to review`,
          message: `Every board in To review that matches the filters is approved. ${APPROVE_MESSAGE}`,
          confirmLabel: 'Approve all',
          variant: 'warning',
        },
        success: (r) =>
          `${fmtNum(r.succeeded)} approved` +
          (r.failed ? `, ${fmtNum(r.failed)} failed` : '') +
          (r.left > 0 ? `. ${fmtNum(r.left)} more to review: run Approve all again` : ''),
      },
    );
    setApprovingAll(null);
    if (res) sel.clear();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={STATUS_TABS.map((t) => ({
            key: t.key,
            label: t.label,
            count: t.key === 'ALL' ? undefined : (counts[t.key] ?? 0),
          }))}
          value={status}
          onChange={(k) => {
            setStatus(k);
            setPage(1);
            sel.clear();
          }}
        />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {toReview > 0 && can(PERM.EXTERNAL_JOBS_BOARDS_APPROVE) && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<CheckIcon className="h-4 w-4" />}
              isLoading={busy === 'approve-all'}
              onClick={approveAll}
            >
              {approvingAll
                ? `Approving ${fmtNum(approvingAll.done)} of ${fmtNum(approvingAll.total)}…`
                : `Approve all ${fmtNum(toReview)}`}
            </Button>
          )}
          {canAdd && can(PERM.EXTERNAL_JOBS_BOARDS_EDIT) && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setAdding(true)}
            >
              Add board
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Board, name or domain…"
          className="w-64"
        />
        {!fixedSourceId && (
          <FilterSelect
            value={routeId}
            onChange={(v) => {
              setRouteId(v);
              setSourceId('');
              setPage(1);
            }}
            options={routeOptions}
            placeholder="All routes"
            className="w-52"
          />
        )}
        {!fixedSourceId && (
          <FilterSelect
            value={sourceId}
            onChange={(v) => {
              setSourceId(v);
              setPage(1);
            }}
            options={sourceOptions}
            placeholder="All sources"
            className="w-60"
          />
        )}
        <FilterSelect
          value={discoveredVia}
          onChange={(v) => {
            setDiscoveredVia(v);
            setPage(1);
          }}
          options={DISCOVERED_VIA_OPTIONS}
          placeholder="Found by: any"
          className="w-52"
        />
        <FilterSelect
          value={consent}
          onChange={(v) => {
            setConsent(v);
            setPage(1);
          }}
          options={[
            { value: 'yes', label: 'Employer consented' },
            { value: 'no', label: 'No consent' },
          ]}
          placeholder="Consent: any"
        />
        <FilterSelect
          value={postsForOthers}
          onChange={(v) => {
            setPostsForOthers(v);
            setPage(1);
          }}
          options={[
            { value: 'yes', label: 'Posts for others' },
            { value: 'no', label: 'Own jobs only' },
          ]}
          placeholder="Recruiter boards: any"
        />
        <div className="w-44">
          <Select
            size="sm"
            value={sort}
            onChange={(v) => {
              setSort(v as typeof sort);
              setColumnSort(null);
            }}
            options={[
              { value: 'discovered', label: 'Newest first' },
              { value: 'india', label: 'Most India jobs' },
              { value: 'lastRun', label: 'Last run' },
              { value: 'name', label: 'Name' },
            ]}
          />
        </div>
      </div>

      {sel.active && (
        <SelectionBar
          count={sel.count}
          allMatching={false}
          total={data?.total ?? 0}
          allOnPage={false}
          onSelectAll={() => {}}
          onClear={sel.clear}
        >
          {can(PERM.EXTERNAL_JOBS_BOARDS_APPROVE) && (
            <>
              <Button size="sm" isLoading={busy === 'bulk-approve'} onClick={() => bulk('approve')}>
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-reject'}
                onClick={() => bulk('reject')}
              >
                Reject
              </Button>
            </>
          )}
          {can(PERM.EXTERNAL_JOBS_BOARDS_EDIT) && (
            <>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-pause'}
                onClick={() => bulk('pause')}
              >
                Pause
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-resume'}
                onClick={() => bulk('resume')}
              >
                Resume
              </Button>
            </>
          )}
          {can(PERM.EXTERNAL_JOBS_SOURCES_RUN) && (
            <Button
              size="sm"
              variant="outline"
              isLoading={busy === 'bulk-run'}
              onClick={() => bulk('run')}
            >
              Run now
            </Button>
          )}
        </SelectionBar>
      )}

      <DataTable
        id="xj-boards"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(b) => b.id}
        serverSort={{
          value: columnSort,
          onChange: (next) => {
            setColumnSort(next);
            setPage(1);
          },
        }}
        exportCsv="ingest-boards"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1100px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No boards here."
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
          onPage={(p) => {
            setPage(p);
            sel.clear();
          }}
          onLimit={(l) => {
            setLimit(l);
            setPage(1);
          }}
        />
      )}
      {editing && <BoardEditModal board={editing} onClose={() => setEditing(null)} />}
      {viewing && <BoardDetailModal boardId={viewing} onClose={() => setViewing(null)} />}
      {adding && fixedSourceId && (
        <BoardAddModal
          sourceId={fixedSourceId}
          careersSites={careersSites}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-0.5 text-[var(--text)]">{children}</dd>
    </div>
  );
}

/** One board: its records by state, its recent runs, and its notices with their history. */
/** A careers-site board's settings and what discovery saw there (D31). */
function careersSiteOf(config: Record<string, unknown> | null) {
  const c = config ?? {};
  const found = c.discovery && typeof c.discovery === 'object' ? c.discovery : null;
  return {
    sitemapUrls: Array.isArray(c.sitemapUrls)
      ? c.sitemapUrls.filter((u): u is string => typeof u === 'string')
      : [],
    urlPattern: typeof c.urlPattern === 'string' ? c.urlPattern : null,
    discovery: found as {
      jobPages?: number;
      pagesRead?: number;
      withMarkup?: number;
      india?: number;
      employer?: string | null;
    } | null,
  };
}

function BoardDetailModal({ boardId, onClose }: { boardId: string; onClose: () => void }) {
  const {
    data: d,
    isLoading,
    error,
  } = useQuery({
    queryKey: [XJ, 'board', boardId],
    queryFn: () => xjService.board(boardId),
  });
  const site = d?.source.kind === 'JSONLD' ? careersSiteOf(d.config) : null;
  return (
    <Modal isOpen onClose={onClose} size="xl" title={d ? (d.displayName ?? d.boardKey) : 'Board'}>
      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : error || !d ? (
        <p className="text-sm text-red-600">The board could not be loaded.</p>
      ) : (
        <div className="space-y-6 text-sm">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <DetailRow label="Status">
              <StatusBadge value={d.status} label={BOARD_STATUS_LABEL[d.status]} />
              {d.postsForOthers && (
                <span className="ml-2 text-xs text-amber-700">Posts for other employers</span>
              )}
            </DetailRow>
            <DetailRow label="Legal basis">
              {LEGAL_BASIS_LABEL[d.effectiveLegalBasis]}
              {d.consentAt && (
                <span className="text-xs text-[var(--text-muted)]">
                  {' '}
                  · consent {fmtDate(d.consentAt)}
                </span>
              )}
            </DetailRow>
            <DetailRow label="Source">
              <Link href={R.XJ_SOURCE(d.source.id)} className="hover:underline">
                {d.source.displayName}
              </Link>
            </DetailRow>
            <DetailRow label="Company">
              {d.company ? (
                <Link href={R.XJ_COMPANY(d.company.id)} className="hover:underline">
                  {d.company.companyName}
                </Link>
              ) : (
                '—'
              )}
            </DetailRow>
            <DetailRow label="Board">
              <span className="font-mono text-xs">{d.boardKey}</span>
              {d.boardUrl && (
                <a
                  href={d.boardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-2 inline-flex items-center gap-1 text-xs hover:underline"
                >
                  Open <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </DetailRow>
            <DetailRow label="Discovered">
              {d.discoveredVia ?? 'By hand'} · {fmtDate(d.discoveredAt)}
            </DetailRow>
            {site && (
              <>
                <DetailRow label="Sitemaps">
                  {site.sitemapUrls.length > 0
                    ? site.sitemapUrls.map((u) => (
                        <div key={u} className="font-mono text-xs break-all">
                          {u}
                        </div>
                      ))
                    : "Its robots.txt's, else /sitemap.xml"}
                </DetailRow>
                <DetailRow label="Job pages">
                  {site.urlPattern ? (
                    <span className="font-mono text-xs break-all">{site.urlPattern}</span>
                  ) : (
                    'The usual job paths (/jobs/, /careers/…)'
                  )}
                </DetailRow>
                {site.discovery && (
                  <DetailRow label="Discovery found">
                    {fmtNum(site.discovery.jobPages ?? 0)} job pages · JobPosting markup on{' '}
                    {site.discovery.withMarkup ?? 0} of the {site.discovery.pagesRead ?? 0} read,
                    with {site.discovery.india ?? 0} India jobs
                    {site.discovery.employer ? ` · names ${site.discovery.employer}` : ''}
                  </DetailRow>
                )}
              </>
            )}
            <DetailRow label="Notice contact">{d.noticeContact ?? '—'}</DetailRow>
            <DetailRow label="Notice period ends">{fmtDate(d.noticePeriodEndsAt)}</DetailRow>
            {d.optedOutAt && (
              <DetailRow label="Opted out">
                {fmtDate(d.optedOutAt)}
                {d.optOutReason ? ` · ${d.optOutReason}` : ''}
              </DetailRow>
            )}
          </dl>

          <div>
            <h3 className="mb-2 font-semibold text-[var(--text)]">Records</h3>
            {Object.keys(d.records).length === 0 ? (
              <p className="text-[var(--text-muted)]">No records yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {Object.entries(d.records).map(([state, n]) => (
                  <Link
                    key={state}
                    href={`${R.XJ_WAREHOUSE}?boardId=${d.id}&state=${state}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs hover:bg-[var(--bg-secondary)]"
                  >
                    <StatusBadge value={state} /> {fmtNum(n)}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-2 font-semibold text-[var(--text)]">Recent runs</h3>
            {d.runs.length === 0 ? (
              <p className="text-[var(--text-muted)]">No runs yet.</p>
            ) : (
              <DataTable
                id="xj-board-runs"
                data={d.runs}
                rowKey={(r) => r.id}
                exportCsv="board-runs"
                search={false}
                {...T_DATA_TABLE}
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
                        {fmtDateTime(r.startedAt)}
                      </Link>
                    ),
                  },
                  {
                    id: 'operation',
                    header: 'Operation',
                    type: 'enum',
                    value: (r) => OPERATION_LABEL[r.operation],
                    headerClassName: T.th,
                    cellClassName: T.td,
                    cell: (r) => OPERATION_LABEL[r.operation],
                  },
                  {
                    id: 'status',
                    header: 'Status',
                    type: 'enum',
                    value: (r) => RUN_STATUS_LABEL[r.status],
                    headerClassName: T.th,
                    cellClassName: T.td,
                    cell: (r) => (
                      <StatusBadge value={r.status} label={RUN_STATUS_LABEL[r.status]} />
                    ),
                  },
                  {
                    id: 'fetched',
                    header: 'Fetched',
                    type: 'number',
                    value: (r) => r.fetched,
                    headerClassName: T.th,
                    cellClassName: T.td,
                    cell: (r) => fmtNum(r.fetched),
                  },
                  {
                    id: 'changes',
                    header: 'New / updated / closed',
                    type: 'number',
                    value: (r) => r.created,
                    exportValue: (r) => `${r.created} / ${r.updated} / ${r.closed}`,
                    headerClassName: T.th,
                    cellClassName: T.td,
                    cell: (r) => (
                      <>
                        {fmtNum(r.created)} / {fmtNum(r.updated)} / {fmtNum(r.closed)}
                      </>
                    ),
                  },
                ]}
              />
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-[var(--text)]">Employer notices</h3>
              <Link href={`${R.XJ_NOTICES}?boardId=${d.id}`} className="text-xs hover:underline">
                Open in Employer notices
              </Link>
            </div>
            {d.notices.length === 0 ? (
              <p className="text-[var(--text-muted)]">No notice sent.</p>
            ) : (
              <ul className="space-y-1.5">
                {d.notices.map((n) => (
                  <li key={n.id} className="flex flex-wrap items-center gap-2">
                    <StatusBadge value={n.status} label={NOTICE_STATUS_LABEL[n.status]} />
                    <span>{n.recipient}</span>
                    <span className="text-xs text-[var(--text-muted)]">
                      {n.sentAt ? `sent ${fmtDateTime(n.sentAt)}` : 'not sent yet'}
                      {n.templateVersion ? ` · template v${n.templateVersion}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {d.noticeEvents.length > 0 && (
              <ol className="mt-3 space-y-1 border-l border-[var(--border)] pl-3 text-xs">
                {d.noticeEvents.map((e) => (
                  <li key={e.id}>
                    <span className="text-[var(--text-muted)]">{fmtDateTime(e.createdAt)}</span> ·{' '}
                    {e.type.replace(/_/g, ' ').toLowerCase()} ({e.channel.toLowerCase()})
                    {e.reason ? ` · ${e.reason}` : ''}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function IconButton({
  title,
  onClick,
  busy,
  children,
}: {
  title: string;
  onClick: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip content={title} inline>
      <button
        type="button"
        aria-label={title}
        disabled={busy}
        onClick={onClick}
        className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"
      >
        {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : children}
      </button>
    </Tooltip>
  );
}

function BoardEditModal({ board, onClose }: { board: BoardListItem; onClose: () => void }) {
  const { act, busy } = useAct();
  const site = board.source.kind === 'JSONLD' ? careersSiteOf(board.config) : null;
  const [form, setForm] = useState({
    displayName: board.displayName ?? '',
    careersUrl: board.careersUrl ?? '',
    primaryDomain: board.primaryDomain ?? '',
    noticeContact: board.noticeContact ?? '',
    cadenceMinutes: board.cadenceMinutes?.toString() ?? '',
    postsForOthers: board.postsForOthers,
    reviewNote: board.reviewNote ?? '',
    sitemapUrls: site?.sitemapUrls.join('\n') ?? '',
    urlPattern: site?.urlPattern ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    const body: BoardUpdate = {
      displayName: form.displayName.trim() || null,
      careersUrl: form.careersUrl.trim() || null,
      primaryDomain: form.primaryDomain.trim() || null,
      noticeContact: form.noticeContact.trim() || null,
      cadenceMinutes: form.cadenceMinutes ? Number(form.cadenceMinutes) : null,
      postsForOthers: form.postsForOthers,
      reviewNote: form.reviewNote.trim() || null,
      ...(site
        ? {
            sitemapUrls: form.sitemapUrls
              .split('\n')
              .map((u) => u.trim())
              .filter(Boolean),
            urlPattern: form.urlPattern.trim() || null,
          }
        : {}),
    };
    const done = await act('save', () => xjService.updateBoard(board.id, body), {
      success: 'Board saved',
    });
    if (done) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Edit ${board.displayName ?? board.boardKey}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy === 'save'} onClick={save}>
            Save
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Display name">
          <input
            className={inputCls}
            value={form.displayName}
            onChange={(e) => set('displayName', e.target.value)}
          />
        </Field>
        <Field label="Notice contact" hint="Where the employer's notice goes.">
          <input
            type="email"
            className={inputCls}
            value={form.noticeContact}
            onChange={(e) => set('noticeContact', e.target.value)}
          />
        </Field>
        <Field label="Careers page">
          <input
            className={inputCls}
            value={form.careersUrl}
            onChange={(e) => set('careersUrl', e.target.value)}
          />
        </Field>
        <Field label="Employer domain">
          <input
            className={inputCls}
            value={form.primaryDomain}
            onChange={(e) => set('primaryDomain', e.target.value)}
          />
        </Field>
        <Field label="Cadence (minutes)" hint="Empty: the source's schedule. At least 30.">
          <input
            type="number"
            min={30}
            className={inputCls}
            value={form.cadenceMinutes}
            onChange={(e) => set('cadenceMinutes', e.target.value)}
          />
        </Field>
        <Field
          label="Posts for other employers"
          hint="A recruiter or staffing board: jobs name their real employer."
        >
          <Select
            value={form.postsForOthers ? 'yes' : 'no'}
            onChange={(v) => set('postsForOthers', v === 'yes')}
            options={[
              { value: 'no', label: 'No — its own jobs' },
              { value: 'yes', label: 'Yes' },
            ]}
          />
        </Field>
        {site && (
          <>
            <Field
              label="Sitemaps"
              hint="One per line, on the site's domain. Empty: its robots.txt's, else /sitemap.xml."
              className="sm:col-span-2"
            >
              <textarea
                rows={2}
                className={`${textareaCls} font-mono`}
                value={form.sitemapUrls}
                onChange={(e) => set('sitemapUrls', e.target.value)}
              />
            </Field>
            <Field
              label="Job page pattern"
              hint="A regular expression the job pages' URLs match. Empty: the usual job paths."
              className="sm:col-span-2"
            >
              <input
                className={`${inputCls} font-mono`}
                value={form.urlPattern}
                onChange={(e) => set('urlPattern', e.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="Review note" className="sm:col-span-2">
          <textarea
            rows={2}
            className={textareaCls}
            value={form.reviewNote}
            onChange={(e) => set('reviewNote', e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function BoardAddModal({
  sourceId,
  careersSites,
  onClose,
}: {
  sourceId: string;
  careersSites?: boolean;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [boardKey, setBoardKey] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [careersUrl, setCareersUrl] = useState('');
  const [sitemapUrl, setSitemapUrl] = useState('');
  const [urlPattern, setUrlPattern] = useState('');
  const [approve, setApprove] = useState(false);

  async function save() {
    const done = await act(
      'add',
      () =>
        xjService.createBoard({
          sourceId,
          boardKey: boardKey.trim(),
          displayName: displayName.trim() || undefined,
          careersUrl: careersUrl.trim() || undefined,
          ...(careersSites
            ? {
                sitemapUrl: sitemapUrl.trim() || undefined,
                urlPattern: urlPattern.trim() || undefined,
              }
            : {}),
          approve,
        }),
      { success: approve ? 'Board added and approved' : 'Board added for review' },
    );
    if (done) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add a board"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy === 'add'} disabled={!boardKey.trim()} onClick={save}>
            Add board
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field
          label={careersSites ? 'Careers site' : 'Board key'}
          hint={
            careersSites
              ? "The employer's site, like acme.com: its job pages carry JobPosting markup."
              : "The employer's account on the provider, as it appears in its board URL."
          }
        >
          <input
            className={`${inputCls} font-mono`}
            value={boardKey}
            onChange={(e) => setBoardKey(e.target.value)}
          />
        </Field>
        {careersSites && (
          <>
            <Field
              label="Sitemap"
              hint="Optional: where its job pages are listed. Empty: its robots.txt's, else /sitemap.xml."
            >
              <input
                className={`${inputCls} font-mono`}
                value={sitemapUrl}
                onChange={(e) => setSitemapUrl(e.target.value)}
              />
            </Field>
            <Field
              label="Job page pattern"
              hint="Optional: a regular expression the job pages' URLs match. Empty: the usual job paths."
            >
              <input
                className={`${inputCls} font-mono`}
                value={urlPattern}
                onChange={(e) => setUrlPattern(e.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="Display name">
          <input
            className={inputCls}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </Field>
        <Field label="Careers page">
          <input
            className={inputCls}
            value={careersUrl}
            onChange={(e) => setCareersUrl(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={approve}
            onChange={(e) => setApprove(e.target.checked)}
            className="accent-primary h-4 w-4"
          />
          Approve now (a public careers API board&apos;s employer is sent the notice)
        </label>
      </div>
    </Modal>
  );
}
