'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Ban, Download, EyeOff, Pin, PinOff, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import DatePicker from '@/components/ui/DatePicker';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import {
  useUrlDate,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
} from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { FUNCTIONAL_AREA_LABELS } from '@/constants/enums';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  BulkAction,
  BulkFailure,
  BulkRequest,
  ChangeType,
  EditableField,
  LiveBlocklistType,
  LiveJobRow,
  RecordRow,
  RecordState,
  WarehouseFilter,
  WarehouseSort,
} from '@/types/external-jobs';
import { EDITABLE_FIELDS } from '@/types/external-jobs';
import {
  Check,
  CountTabs,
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
  fmtAgo,
  fmtDate,
  fmtDateTime,
  fmtNum,
  inputCls,
  filterInputCls,
  jobHref,
  useWatchBulkJob,
  useAct,
  useCan,
  useDebounced,
  PAGER_SIZES,
  useRouteOptions,
  useSourceOptions,
  RECORD_STATE_LABEL,
} from './ui';
import {
  CHANGE_TYPE_LABEL,
  RECORD_STATES,
  SEO_MODE_LABEL,
  STAGED_REASON_LABEL,
  optionsOf,
} from './labels';
import { DataTable, type DataTableColumn, type ServerSort } from '@/components/ui/data-table';
import { FIELD_SPECS, FieldInput, fieldValue } from './RecordFields';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

const AREAS = Object.entries(FUNCTIONAL_AREA_LABELS).map(([value, label]) => ({ value, label }));

/**
 * Warehouse records (free-routes §3.14) or live external jobs (master §9.12):
 * filter by anything, select rows or everything matching the filter, and
 * act on them in bulk. Large selections run as background jobs with progress.
 */

const LIVE_STATE_TABS: readonly (RecordState | 'ALL')[] = ['ACTIVE', 'HIDDEN_TEMP', 'ALL'];
const WAREHOUSE_STATE_TABS: readonly (RecordState | 'ALL')[] = ['ALL', ...RECORD_STATES];

export function RecordsPanel({ mode }: { mode: 'warehouse' | 'live' }) {
  const params = useSearchParams();
  const live = mode === 'live';
  // ?state= (linked from the overview, companies, sources and boards) and
  // every tab picked here stay in the address, so a reload or Back keeps it
  const [state, setState] = useUrlParam<RecordState | 'ALL'>(
    'state',
    live ? 'ACTIVE' : 'ALL',
    live ? LIVE_STATE_TABS : WAREHOUSE_STATE_TABS,
  );
  // Every filter, the sort and the page live in the address (?q=, ?routeId=,
  // ?sourceId= and ?pending= are linked from elsewhere), so a reload or coming
  // back from a record finds the list as it was left; typed boxes are written
  // after a pause
  const [q, setQ, query] = useUrlSearch('q', { delay: 350 });
  const [routeId, setRouteId] = useUrlParam('routeId', '');
  const [sourceId, setSourceId] = useUrlParam('sourceId', '');
  const boardId = params.get('boardId') ?? undefined;
  const companyId = params.get('companyId') ?? undefined;
  const [city, setCity, cityQ] = useUrlSearch('city', { delay: 350 });
  const [area, setArea] = useUrlParam('area', '', ['', ...AREAS.map((a) => a.value)]);
  const [changeType, setChangeType] = useUrlParam('change', '', [
    '',
    ...Object.keys(CHANGE_TYPE_LABEL),
  ]);
  const [stagedReason, setStagedReason] = useUrlParam('staged', '', [
    '',
    ...Object.keys(STAGED_REASON_LABEL),
  ]);
  const [duplicate, setDuplicate] = useUrlParam('duplicate', '', ['', 'yes', 'no']);
  const [minQuality, setMinQuality] = useUrlSearch('minQuality');
  const [maxQuality, setMaxQuality] = useUrlSearch('maxQuality');
  const [minScam, setMinScam] = useUrlSearch('minScam');
  const [pinned, setPinned] = useUrlParam('pinned', '', ['', 'yes']);
  const [pending, setPending] = useUrlParam('pending', '', ['', 'yes', 'no']);
  const [flag, setFlag, flagQ] = useUrlSearch('flag', { delay: 350 });
  const [rejectCode, setRejectCode, rejectQ] = useUrlSearch('reject', { delay: 350 });
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  const [more, setMore] = useState(false);
  const [sort, setSort] = useUrlParam<WarehouseSort>('order', live ? 'posted' : 'changed', [
    'changed',
    'seen',
    'quality',
    'posted',
    'title',
    'created',
  ]);
  const [dir, setDir] = useUrlParam<'asc' | 'desc'>('dir', 'desc', ['asc', 'desc']);
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const sel = useBulkSelect();
  const { act, busy } = useAct();
  const watchBulkJob = useWatchBulkJob();
  const { can } = useCan();
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);
  const [modal, setModal] = useState<null | 'edit' | 'move' | 'pin' | 'export'>(null);
  const [blocklisting, setBlocklisting] = useState<RecordRow | null>(null);

  /** The filter without the state tab (for counts). */
  const base: WarehouseFilter = useMemo(
    () => ({
      q: query || undefined,
      routeId: routeId || undefined,
      sourceId: sourceId || undefined,
      boardId,
      companyId,
      city: cityQ || undefined,
      functionalArea: area || undefined,
      changeType: changeType ? [changeType as ChangeType] : undefined,
      stagedReason: stagedReason || undefined,
      duplicate: (duplicate || undefined) as 'yes' | 'no' | undefined,
      minQuality: minQuality ? Number(minQuality) : undefined,
      maxQuality: maxQuality ? Number(maxQuality) : undefined,
      minScam: minScam ? Number(minScam) : undefined,
      pinned: (pinned || undefined) as 'yes' | 'no' | undefined,
      pending: (pending || undefined) as 'yes' | 'no' | undefined,
      flag: flagQ || undefined,
      rejectCode: rejectQ || undefined,
      from: from ? new Date(`${from}T00:00:00+05:30`).toISOString() : undefined,
      to: to ? new Date(`${to}T23:59:59+05:30`).toISOString() : undefined,
    }),
    [
      query,
      routeId,
      sourceId,
      boardId,
      companyId,
      cityQ,
      area,
      changeType,
      stagedReason,
      duplicate,
      minQuality,
      maxQuality,
      minScam,
      pinned,
      pending,
      flagQ,
      rejectQ,
      from,
      to,
    ],
  );
  const filter: WarehouseFilter = {
    ...base,
    state: state === 'ALL' ? (live ? ['ACTIVE', 'HIDDEN_TEMP'] : undefined) : [state],
  };

  const list = useQuery({
    queryKey: [XJ, live ? 'live-jobs' : 'records', filter, sort, dir, page, limit],
    queryFn: () =>
      live
        ? xjService.liveJobs({ ...filter, sort, dir, page, limit })
        : xjService.records({ ...filter, sort, dir, page, limit }),
  });
  const counts = useQuery({
    queryKey: [XJ, 'record-counts', base],
    queryFn: () => xjService.recordCounts(base),
    enabled: can(PERM.EXTERNAL_JOBS_WAREHOUSE_VIEW),
  });
  const rows = (list.data?.items ?? []) as Array<RecordRow & Partial<Pick<LiveJobRow, 'job'>>>;
  const pageIds = rows.map((r) => r.id);
  const total = list.data?.total ?? 0;
  const byState = counts.data?.byState ?? {};

  const resetPage = () => {
    setPage(1);
    sel.clear();
  };

  // The header sorts with the list's own sort and direction: the menu and
  // the arrow stay in step with it. The usual order shows no "Sorted by".
  const usualSort: WarehouseSort = live ? 'posted' : 'changed';
  const headerSort: ServerSort | null =
    sort === usualSort && dir === 'desc' ? null : { sortBy: sort, sortOrder: dir };
  const onHeaderSort = (next: ServerSort | null) => {
    setSort((next?.sortBy as WarehouseSort | undefined) ?? usualSort);
    setDir(next?.sortOrder ?? 'desc');
    resetPage();
  };

  type Row = (typeof rows)[number];
  const columns: DataTableColumn<Row>[] = [
    {
      id: 'select',
      header: (
        <Check
          label="Select page"
          checked={sel.allMatching || sel.allOnPage(pageIds)}
          indeterminate={sel.someOnPage(pageIds)}
          onChange={(on) => sel.setPage(pageIds, on)}
        />
      ),
      label: 'Select',
      pin: 'start',
      headerClassName: 'w-10 px-3 py-2.5',
      cellClassName: 'px-3 py-2.5 align-top',
      cell: (r) => (
        <Check
          label={`Select ${r.displayTitle ?? r.title}`}
          checked={sel.isSelected(r.id)}
          onChange={() => sel.toggle(r.id)}
        />
      ),
    },
    {
      id: 'job',
      header: 'Job',
      sortKey: 'title',
      value: (r) => r.displayTitle ?? r.title,
      exportValue: (r) =>
        `${r.displayTitle ?? r.title} (${r.company?.companyName ?? r.companyName}, ${r.isRemote ? 'Remote' : (r.city ?? r.locationText ?? '—')})`,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (r) => (
        <>
          {/* The title as shown; the source's own on hover. */}
          <Tooltip
            content={
              r.displayTitle && r.displayTitle !== r.title ? `Source title: ${r.title}` : undefined
            }
            inline
          >
            <Link href={R.XJ_RECORD(r.id)} className={T.link}>
              {r.displayTitle ?? r.title}
            </Link>
          </Tooltip>
          <div className="text-xs text-[var(--text-secondary)]">
            {r.company ? (
              <span>
                {r.company.companyName}
                {r.company.claimStatus === 'UNCLAIMED' ? ' (unclaimed)' : ''}
              </span>
            ) : (
              <span>{r.companyName}</span>
            )}
            {' · '}
            {r.isRemote ? 'Remote' : (r.city ?? r.locationText ?? '—')}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-1">
            {r.pinned && <Tag tone="blue">Pinned</Tag>}
            {r.lockedFields.length > 0 && <Tag>Locked: {r.lockedFields.length}</Tag>}
            {r.pendingRunId && <Tag tone="amber">Held by a suspect run</Tag>}
            {r.clusterId && <Tag>Duplicate cluster</Tag>}
            {r.flags.slice(0, 3).map((f) => (
              <Tag key={f} tone="amber">
                {f}
              </Tag>
            ))}
          </div>
        </>
      ),
    },
    {
      id: 'source',
      header: 'Source',
      value: (r) => r.source.displayName,
      exportValue: (r) =>
        r.board
          ? `${r.source.displayName} / ${r.board.displayName ?? r.board.boardKey}`
          : r.source.displayName,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          {r.source.displayName}
          {r.board && (
            <div className="text-xs text-[var(--text-muted)]">
              {r.board.displayName ?? r.board.boardKey}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'state',
      header: 'State',
      value: (r) => r.state,
      exportValue: (r) =>
        [r.state, CHANGE_TYPE_LABEL[r.changeType], r.hiddenReason, r.rejectCode]
          .filter(Boolean)
          .join(' · '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <StatusBadge value={r.state} />
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
            {CHANGE_TYPE_LABEL[r.changeType]}
          </div>
          {r.state === 'STAGED' && typeof r.decisions?.stagedReason === 'string' && (
            <div className="text-xs text-[var(--text-secondary)]">
              {STAGED_REASON_LABEL[r.decisions.stagedReason] ?? r.decisions.stagedReason}
            </div>
          )}
          {r.hiddenReason && <div className="text-xs text-amber-700">{r.hiddenReason}</div>}
          {r.rejectCode && <div className="text-xs text-red-600">{r.rejectCode}</div>}
        </>
      ),
    },
    {
      id: 'quality',
      header: 'Quality',
      type: 'number',
      sortKey: 'quality',
      value: (r) => r.qualityScore,
      exportValue: (r) =>
        r.scamScore > 0 ? `${r.qualityScore} (scam ${r.scamScore})` : r.qualityScore,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          {r.qualityScore}
          {r.scamScore > 0 && <div className="text-xs text-red-600">Scam {r.scamScore}</div>}
        </>
      ),
    },
    live
      ? {
          id: 'reach',
          header: 'Reach (7 d clicks)',
          type: 'number',
          value: (r) => r.job?.clicks7d ?? null,
          exportValue: (r) =>
            r.job
              ? `${r.job.views} visits, ${r.job.saves} saves, ${r.job.shares ?? 0} shares, ${r.job.clicks7d} clicks, ${r.job.reports} reports`
              : null,
          headerClassName: T.th,
          cellClassName: `${T.td} text-xs`,
          cell: (r) =>
            r.job ? (
              <>
                <div>
                  {fmtNum(r.job.views)} visits · {fmtNum(r.job.saves)} saves ·{' '}
                  {fmtNum(r.job.shares ?? 0)} shares
                </div>
                <div>
                  {fmtNum(r.job.clicks7d)} clicks
                  {r.job.reports > 0 && r.jobPostId ? (
                    <>
                      {' · '}
                      <Link
                        href={`${R.XJ_REPORTS}?jobPostId=${r.jobPostId}`}
                        className="hover:underline"
                      >
                        {fmtNum(r.job.reports)} reports
                      </Link>
                    </>
                  ) : null}
                </div>
                <div className="text-[var(--text-muted)]">{SEO_MODE_LABEL[r.job.seoMode]}</div>
              </>
            ) : (
              '—'
            ),
        }
      : {
          id: 'posted',
          header: 'Posted',
          type: 'date',
          sortKey: 'posted',
          value: (r) => r.sourcePostedAt ?? r.firstSeenAt,
          headerClassName: T.th,
          cellClassName: T.td,
          cell: (r) => fmtDate(r.sourcePostedAt ?? r.firstSeenAt),
        },
    {
      id: 'changed',
      header: 'Changed',
      type: 'date',
      sortKey: 'changed',
      value: (r) => r.lastChangedAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Tooltip content={fmtDateTime(r.lastChangedAt)} inline>
            <span>{fmtAgo(r.lastChangedAt)}</span>
          </Tooltip>
          {r.jobPostId && (
            <div>
              <a
                href={jobHref(r.job?.slug ?? r.jobPost?.slug, r.jobPostId)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary text-xs hover:underline"
              >
                Open job
              </a>
            </div>
          )}
        </>
      ),
    },
    ...(live
      ? [
          {
            id: 'actions',
            header: '',
            label: 'Actions',
            pin: 'end',
            headerClassName: T.th,
            cellClassName: `${T.td} text-right whitespace-nowrap`,
            cell: (r) => (
              <div className="flex justify-end gap-1">
                {can(PERM.EXTERNAL_JOBS_JOBS_PIN) &&
                  (r.pinned ? (
                    <RowIcon
                      title="Unpin"
                      busy={busy === `unpin-${r.id}`}
                      onClick={() => rowAction(r, 'unpin')}
                    >
                      <PinOff className="h-4 w-4" />
                    </RowIcon>
                  ) : (
                    <RowIcon
                      title="Pin"
                      busy={busy === `pin-${r.id}`}
                      onClick={() => rowAction(r, 'pin')}
                    >
                      <Pin className="h-4 w-4" />
                    </RowIcon>
                  ))}
                {can(PERM.EXTERNAL_JOBS_JOBS_RECHECK) && (
                  <RowIcon
                    title="Re-check the link"
                    busy={busy === `recheck-${r.id}`}
                    onClick={() => rowAction(r, 'recheck')}
                  >
                    <RefreshCw className="h-4 w-4" />
                  </RowIcon>
                )}
                {can(PERM.EXTERNAL_JOBS_JOBS_HIDE) && (
                  <>
                    <RowIcon
                      title="Hide"
                      busy={busy === `close-${r.id}`}
                      onClick={() => rowAction(r, 'close')}
                    >
                      <EyeOff className="h-4 w-4" />
                    </RowIcon>
                    <RowIcon title="Blocklist and hide" onClick={() => setBlocklisting(r)}>
                      <Ban className="h-4 w-4 text-red-600" />
                    </RowIcon>
                  </>
                )}
              </div>
            ),
          } satisfies DataTableColumn<Row>,
        ]
      : []),
  ];

  const selection = (): BulkRequest['selection'] =>
    sel.allMatching ? { filter } : { ids: sel.ids };
  const selectedCount = sel.allMatching ? total : sel.count;

  async function bulk(
    action: BulkAction,
    params: BulkRequest['params'] = {},
    confirmText?: string,
  ) {
    const request: BulkRequest = { action, selection: selection(), params };
    const res = await act(
      `bulk-${action}`,
      () => (live ? xjService.bulkLive(request) : xjService.bulk(request)),
      {
        confirm: confirmText
          ? {
              title: `${action === 'purge' ? 'Purge' : 'Apply to'} ${fmtNum(selectedCount)} record(s)`,
              message: confirmText,
              confirmLabel: 'Go ahead',
              variant: action === 'purge' || action === 'close' ? 'danger' : undefined,
            }
          : undefined,
        success: (r) => {
          if (r.jobId) {
            return `Running in the background on ${fmtNum(r.total)} record(s); progress is under Bulk jobs`;
          }
          const failed = r.done?.failed ?? 0;
          // The first reason, so a failure says why ("1 failed: The board is opted out").
          const why = r.done?.failures?.[0]?.reason;
          return `${fmtNum(r.done?.succeeded ?? 0)} done${failed ? `, ${fmtNum(failed)} failed${why ? `: ${why}` : ''}` : ''}`;
        },
      },
    );
    if (res) {
      sel.clear();
      setModal(null);
      if (res.jobId) watchBulkJob(res.jobId);
    }
  }

  async function bulkWithNote(action: 'hold' | 'reject' | 'close', title: string) {
    const note = await promptDialog({
      title,
      label: 'Note (kept on each record)',
      confirmLabel: 'Continue',
      multiline: true,
    });
    if (note === null) return;
    await bulk(action, { note: note || undefined });
  }

  async function rowAction(r: RecordRow, action: 'close' | 'recheck' | 'pin' | 'unpin') {
    let note: string | undefined;
    if (action === 'close') {
      const n = await promptDialog({
        title: `Hide “${r.displayTitle ?? r.title}”`,
        message:
          'The job leaves the site and stays hidden (a person decided, so syncs do not bring it back).',
        label: 'Why',
        confirmLabel: 'Hide',
        required: true,
      });
      if (n === null) return;
      note = n;
    }
    await act(`${action}-${r.id}`, () => xjService.recordAction(r.id, { action, note }), {
      success:
        action === 'recheck'
          ? 'Liveness check queued'
          : action === 'close'
            ? 'Hidden'
            : action === 'pin'
              ? 'Pinned'
              : 'Unpinned',
    });
  }

  const canBulk = can(live ? PERM.EXTERNAL_JOBS_JOBS_BULK : PERM.EXTERNAL_JOBS_WAREHOUSE_BULK);
  const stateTabs: Array<{ key: RecordState | 'ALL'; label: string; count?: number }> = live
    ? [
        { key: 'ACTIVE', label: 'Live', count: byState.ACTIVE ?? 0 },
        { key: 'HIDDEN_TEMP', label: 'Soft-hidden', count: byState.HIDDEN_TEMP ?? 0 },
        { key: 'ALL', label: 'Both', count: (byState.ACTIVE ?? 0) + (byState.HIDDEN_TEMP ?? 0) },
      ]
    : [
        { key: 'ALL', label: 'All', count: Object.values(byState).reduce((n, v) => n + v, 0) },
        ...RECORD_STATES.map((s) => ({
          key: s,
          label: RECORD_STATE_LABEL[s],
          count: byState[s] ?? 0,
        })),
      ];

  return (
    <div className="space-y-3">
      <CountTabs
        tabs={stateTabs}
        value={state}
        onChange={(k) => {
          setState(k);
          resetPage();
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            resetPage();
          }}
          placeholder="Title, company or exact id…"
          className="w-64"
        />
        <FilterSelect
          value={routeId}
          onChange={(v) => {
            setRouteId(v);
            setSourceId('');
            resetPage();
          }}
          options={routeOptions}
          placeholder="All routes"
          className="w-52"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            resetPage();
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-60"
        />
        {!live && (
          <FilterSelect
            value={changeType}
            onChange={(v) => {
              setChangeType(v);
              resetPage();
            }}
            options={optionsOf(CHANGE_TYPE_LABEL).map((o) => ({
              ...o,
              label: `${o.label} (${fmtNum(counts.data?.byChangeType[o.value] ?? 0)})`,
            }))}
            placeholder="Any change"
            className="w-48"
          />
        )}
        {(state === 'STAGED' || state === 'ALL') && !live && (
          <FilterSelect
            value={stagedReason}
            onChange={(v) => {
              setStagedReason(v);
              resetPage();
            }}
            options={Object.entries(STAGED_REASON_LABEL).map(([value, label]) => ({
              value,
              label,
            }))}
            placeholder="Any staged reason"
            className="w-56"
          />
        )}
        <div className="flex items-center gap-1">
          <div className="w-40">
            <Select
              size="sm"
              value={sort}
              onChange={(v) => {
                setSort(v as WarehouseSort);
                resetPage();
              }}
              options={[
                { value: 'changed', label: 'Last changed' },
                { value: 'posted', label: 'Posted' },
                { value: 'seen', label: 'Last seen' },
                { value: 'created', label: 'First seen' },
                { value: 'quality', label: 'Quality' },
                { value: 'title', label: 'Title' },
              ]}
            />
          </div>
          <button
            type="button"
            className="h-8 rounded-md border border-[var(--border)] px-2 text-xs"
            onClick={() => setDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            aria-label="Sort direction"
          >
            {dir === 'asc' ? '↑' : '↓'}
          </button>
        </div>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<SlidersHorizontal className="h-4 w-4" />}
          onClick={() => setMore((m) => !m)}
        >
          {more ? 'Fewer filters' : 'More filters'}
        </Button>
      </div>
      {more && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-white p-3">
          {/* A place: its spellings and, for a district or state, its towns (backend services/places) */}
          <input
            aria-label="City, district or state"
            placeholder="City, district or state"
            className={filterInputCls('w-48')}
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              resetPage();
            }}
          />
          <FilterSelect
            value={area}
            onChange={(v) => {
              setArea(v);
              resetPage();
            }}
            options={AREAS}
            placeholder="Any category"
            className="w-52"
          />
          <FilterSelect
            value={duplicate}
            onChange={(v) => {
              setDuplicate(v);
              resetPage();
            }}
            options={[
              { value: 'yes', label: 'In a duplicate cluster' },
              { value: 'no', label: 'Not clustered' },
            ]}
            placeholder="Duplicates: any"
            className="w-48"
          />
          <FilterSelect
            value={pinned}
            onChange={(v) => {
              setPinned(v);
              resetPage();
            }}
            options={[{ value: 'yes', label: 'Pinned only' }]}
            placeholder="Pinned: any"
            className="w-40"
          />
          {!live && (
            <FilterSelect
              value={pending}
              onChange={(v) => {
                setPending(v);
                resetPage();
              }}
              options={[
                { value: 'yes', label: 'Held by a suspect run' },
                { value: 'no', label: 'Not held' },
              ]}
              placeholder="Suspect hold: any"
              className="w-48"
            />
          )}
          <input
            type="number"
            min={0}
            max={100}
            aria-label="Minimum quality"
            placeholder="Quality ≥"
            className={filterInputCls('w-28')}
            value={minQuality}
            onChange={(e) => {
              setMinQuality(e.target.value);
              resetPage();
            }}
          />
          <input
            type="number"
            min={0}
            max={100}
            aria-label="Maximum quality"
            placeholder="Quality ≤"
            className={filterInputCls('w-28')}
            value={maxQuality}
            onChange={(e) => {
              setMaxQuality(e.target.value);
              resetPage();
            }}
          />
          <input
            type="number"
            min={0}
            max={100}
            aria-label="Minimum scam score"
            placeholder="Scam ≥"
            className={filterInputCls('w-28')}
            value={minScam}
            onChange={(e) => {
              setMinScam(e.target.value);
              resetPage();
            }}
          />
          <input
            aria-label="Flag"
            placeholder="Flag"
            className={filterInputCls('w-36')}
            value={flag}
            onChange={(e) => {
              setFlag(e.target.value);
              resetPage();
            }}
          />
          {!live && (
            <input
              aria-label="Reject code"
              placeholder="Reject code"
              className={filterInputCls('w-40')}
              value={rejectCode}
              onChange={(e) => {
                setRejectCode(e.target.value);
                resetPage();
              }}
            />
          )}
          <DateRangeFilter
            label="Changed"
            from={from}
            to={to}
            onFromChange={(v) => {
              setFrom(v);
              resetPage();
            }}
            onToChange={(v) => {
              setTo(v);
              resetPage();
            }}
          />
        </div>
      )}
      {(boardId || companyId) && (
        <p className="text-sm text-[var(--text-secondary)]">
          Showing one {boardId ? 'board' : 'company'} only.{' '}
          <Link href={live ? R.XJ_JOBS : R.XJ_WAREHOUSE} className="text-primary underline">
            Show everything
          </Link>
        </p>
      )}

      {sel.active && (
        <SelectionBar
          count={sel.count}
          allMatching={sel.allMatching}
          total={total}
          allOnPage={sel.allOnPage(pageIds)}
          onSelectAll={sel.selectAllMatching}
          onClear={sel.clear}
        >
          {canBulk && can(PERM.EXTERNAL_JOBS_WAREHOUSE_PUBLISH) && !live && (
            <>
              <Button
                size="sm"
                isLoading={busy === 'bulk-publish'}
                onClick={() =>
                  bulk(
                    'publish',
                    {},
                    'Each record is published if it passes the caps; the rest stay staged.',
                  )
                }
              >
                Publish
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-hold'}
                onClick={() => bulkWithNote('hold', 'Hold the selected records')}
              >
                Hold
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-reject'}
                onClick={() => bulkWithNote('reject', 'Reject the selected records')}
              >
                Reject
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-restore'}
                onClick={() => bulk('restore', {}, 'Held and rejected records go back to staged.')}
              >
                Restore
              </Button>
            </>
          )}
          {canBulk && (
            <>
              <Button size="sm" variant="outline" onClick={() => setModal('edit')}>
                Edit a field
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-remoderate'}
                onClick={() =>
                  bulk(
                    'remoderate',
                    {},
                    'They run through mapping and moderation again with the current rules.',
                  )
                }
              >
                Re-moderate
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-recheck'}
                onClick={() => bulk('recheck')}
              >
                Re-check links
              </Button>
              <Button size="sm" variant="outline" onClick={() => setModal('move')}>
                Move company
              </Button>
              <Button size="sm" variant="outline" onClick={() => setModal('pin')}>
                Pin
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-unpin'}
                onClick={() => bulk('unpin')}
              >
                Unpin
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === 'bulk-close'}
                onClick={() => bulkWithNote('close', 'Hide the selected jobs')}
              >
                Hide
              </Button>
            </>
          )}
          {canBulk && can(PERM.EXTERNAL_JOBS_SOURCES_PURGE) && (
            <Button
              size="sm"
              variant="destructive"
              isLoading={busy === 'bulk-purge'}
              onClick={() =>
                bulk(
                  'purge',
                  {},
                  'Each job is closed and its description dropped. This cannot be undone.',
                )
              }
            >
              Purge
            </Button>
          )}
          {can(PERM.EXTERNAL_JOBS_WAREHOUSE_EXPORT) && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => setModal('export')}
            >
              Export
            </Button>
          )}
        </SelectionBar>
      )}

      <DataTable
        id="xj-records"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        serverSort={{
          value: headerSort,
          onChange: (next) => {
            onHeaderSort(next);
          },
        }}
        exportCsv="warehouse-records-page"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1200px]`}
        renderBodyState={(colSpan) =>
          (list.isLoading || list.error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={list.isLoading}
              error={list.error}
              empty={!rows.length}
              emptyText="No records match."
            />
          )
        }
      />
      {list.data && (
        <Pager
          page={list.data.page}
          pages={list.data.pages}
          total={list.data.total}
          limit={list.data.limit}
          onPage={(p) => {
            setPage(p);
            if (!sel.allMatching) sel.clear();
          }}
          onLimit={(l) => {
            setLimit(l);
            resetPage();
          }}
        />
      )}

      <BulkJobsPanel />

      {modal === 'edit' && (
        <BulkEditModal
          count={selectedCount}
          busy={busy === 'bulk-edit'}
          onClose={() => setModal(null)}
          onApply={(field, value) => bulk('edit', { field, value })}
        />
      )}
      {modal === 'move' && (
        <MoveCompanyModal
          count={selectedCount}
          busy={busy === 'bulk-move-company'}
          onClose={() => setModal(null)}
          onApply={(companyId) => bulk('move-company', { companyId })}
        />
      )}
      {modal === 'pin' && (
        <PinModal
          count={selectedCount}
          busy={busy === 'bulk-pin'}
          onClose={() => setModal(null)}
          onApply={(weight, until) => bulk('pin', { weight, until })}
        />
      )}
      {modal === 'export' && (
        <ExportModal
          count={selectedCount}
          busy={busy === 'bulk-export'}
          onClose={() => setModal(null)}
          onApply={(format) => bulk('export', { format })}
        />
      )}
      {blocklisting && (
        <BlocklistModal record={blocklisting} onClose={() => setBlocklisting(null)} />
      )}
    </div>
  );
}

function Tag({ children, tone }: { children: ReactNode; tone?: 'amber' | 'blue' }) {
  return (
    <span
      className={
        tone === 'amber'
          ? 'rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800'
          : tone === 'blue'
            ? 'rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-800'
            : 'rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]'
      }
    >
      {children}
    </span>
  );
}

function RowIcon({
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

// ── Bulk modals ──────────────────────────────────────────────────────────

function ModalFooter({
  onClose,
  onApply,
  busy,
  disabled,
  label = 'Apply',
}: {
  onClose: () => void;
  onApply: () => void;
  busy?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button isLoading={busy} disabled={disabled} onClick={onApply}>
        {label}
      </Button>
    </div>
  );
}

function BulkEditModal({
  count,
  busy,
  onClose,
  onApply,
}: {
  count: number;
  busy: boolean;
  onClose: () => void;
  onApply: (field: EditableField, value: unknown) => void;
}) {
  const [field, setField] = useState<EditableField>('title');
  const [text, setText] = useState('');
  const value = fieldValue(field, text);
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Edit a field on ${fmtNum(count)} record(s)`}
      size="lg"
      footer={
        <ModalFooter
          onClose={onClose}
          busy={busy}
          disabled={value === undefined}
          onApply={() => onApply(field, value)}
        />
      }
    >
      <div className="space-y-4">
        <Field label="Field" hint="Edited fields are locked: syncs never overwrite them.">
          <Select
            value={field}
            onChange={(v) => {
              setField(v as EditableField);
              setText('');
            }}
            options={EDITABLE_FIELDS.map((f) => ({ value: f, label: FIELD_SPECS[f].label }))}
          />
        </Field>
        <Field label="New value">
          <FieldInput field={field} text={text} onChange={setText} />
        </Field>
      </div>
    </Modal>
  );
}

/** Pick a company: search the console's companies, or paste an id. */
export function CompanyPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const { data } = useQuery({
    queryKey: [XJ, 'company-picker', query],
    queryFn: () => xjService.companies({ q: query || undefined, limit: 20, sort: 'jobs' }),
  });
  return (
    <div className="space-y-2">
      <SearchBox value={q} onChange={setQ} placeholder="Search companies…" />
      <div className="max-h-56 overflow-auto rounded-lg border border-[var(--border)]">
        {(data?.items ?? []).map((c) => (
          <button
            type="button"
            key={c.id}
            onClick={() => onChange(c.id)}
            className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[var(--bg-secondary)] ${value === c.id ? 'bg-primary/10' : ''}`}
          >
            <span>
              {c.companyName}
              <span className="ml-2 text-xs text-[var(--text-muted)]">{c.primaryDomain ?? ''}</span>
            </span>
            <span className="text-xs text-[var(--text-muted)]">{fmtNum(c.liveJobs)} live</span>
          </button>
        ))}
        {data && data.items.length === 0 && (
          <p className="p-3 text-sm text-[var(--text-muted)]">No companies match.</p>
        )}
      </div>
      <Field label="Or the company id">
        <input
          className={`${inputCls} font-mono`}
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
        />
      </Field>
    </div>
  );
}

function MoveCompanyModal({
  count,
  busy,
  onClose,
  onApply,
}: {
  count: number;
  busy: boolean;
  onClose: () => void;
  onApply: (companyId: string) => void;
}) {
  const [companyId, setCompanyId] = useState('');
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Move ${fmtNum(count)} record(s) to a company`}
      footer={
        <ModalFooter
          onClose={onClose}
          busy={busy}
          disabled={!/^[0-9a-f-]{36}$/i.test(companyId)}
          onApply={() => onApply(companyId)}
        />
      }
    >
      <CompanyPicker value={companyId} onChange={setCompanyId} />
    </Modal>
  );
}

function PinModal({
  count,
  busy,
  onClose,
  onApply,
}: {
  count: number;
  busy: boolean;
  onClose: () => void;
  onApply: (weight: number | undefined, until: string | undefined) => void;
}) {
  const [weight, setWeight] = useState('');
  const [until, setUntil] = useState('');
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Pin ${fmtNum(count)} job(s)`}
      footer={
        <ModalFooter
          onClose={onClose}
          busy={busy}
          onApply={() =>
            onApply(
              weight ? Number(weight) : undefined,
              until ? new Date(`${until}T23:59:59+05:30`).toISOString() : undefined,
            )
          }
        />
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          A pinned job is never trimmed by a cap and ranks with the weight below.
        </p>
        <Field label="Search weight (0.1–5)" hint="Empty: the source's weight.">
          <input
            type="number"
            min={0.1}
            max={5}
            step={0.1}
            className={inputCls}
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
          />
        </Field>
        <Field label="Pinned until" hint="Empty: until unpinned.">
          <DatePicker
            value={until}
            onChange={setUntil}
            clearable
            ariaLabel="Pinned until"
            placeholder="Until unpinned"
            inputSize="sm"
            className="h-9"
          />
        </Field>
      </div>
    </Modal>
  );
}

function ExportModal({
  count,
  busy,
  onClose,
  onApply,
}: {
  count: number;
  busy: boolean;
  onClose: () => void;
  onApply: (format: 'csv' | 'xlsx') => void;
}) {
  const [format, setFormat] = useState<'csv' | 'xlsx'>('csv');
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Export ${fmtNum(count)} record(s)`}
      footer={
        <ModalFooter onClose={onClose} busy={busy} label="Export" onApply={() => onApply(format)} />
      }
    >
      <div className="space-y-3">
        <Field label="Format">
          <Select
            value={format}
            onChange={(v) => setFormat(v as 'csv' | 'xlsx')}
            options={[
              { value: 'csv', label: 'CSV' },
              { value: 'xlsx', label: 'Excel (XLSX)' },
            ]}
          />
        </Field>
        <p className="text-xs text-[var(--text-muted)]">
          The file is built in the background; download it from Bulk jobs when it is ready.
        </p>
      </div>
    </Modal>
  );
}

const BLOCKLIST_TYPES: Array<{ value: LiveBlocklistType; label: string }> = [
  { value: 'COMPANY_DOMAIN', label: "The employer's domain (every source)" },
  { value: 'COMPANY_NAME', label: "The employer's name (every source)" },
  { value: 'APPLY_HOST', label: 'The apply host (every source)' },
  { value: 'EXTERNAL_ID', label: 'This record only' },
];

function BlocklistModal({ record, onClose }: { record: RecordRow; onClose: () => void }) {
  const { act, busy } = useAct();
  const [type, setType] = useState<LiveBlocklistType>('COMPANY_DOMAIN');
  const [reason, setReason] = useState('');
  async function save() {
    const res = await act(
      'blocklist',
      () => xjService.blocklistLiveJob(record.id, type, reason.trim()),
      {
        success: (r) => `Blocklisted; ${fmtNum(r.applied)} other record(s) closed or rejected`,
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Blocklist “${record.displayTitle ?? record.title}”`}
      footer={
        <ModalFooter
          onClose={onClose}
          busy={busy === 'blocklist'}
          disabled={reason.trim().length < 3}
          label="Blocklist and hide"
          onApply={save}
        />
      }
    >
      <div className="space-y-4">
        <Field label="Block">
          <Select
            value={type}
            onChange={(v) => setType(v as LiveBlocklistType)}
            options={BLOCKLIST_TYPES}
          />
        </Field>
        <Field label="Reason">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

// ── Bulk jobs ────────────────────────────────────────────────────────────

/** Why a bulk job's records failed: each reason once, with the records it stopped. */
function BulkFailures({ failures, failed }: { failures: BulkFailure[]; failed: number }) {
  const byReason = new Map<string, BulkFailure[]>();
  for (const f of failures) byReason.set(f.reason, [...(byReason.get(f.reason) ?? []), f]);
  return (
    <details className="mt-1 max-w-sm text-xs">
      <summary className="cursor-pointer text-red-600 hover:underline">
        Why {failed === 1 ? 'it' : 'they'} failed
      </summary>
      <ul className="mt-1.5 space-y-2">
        {[...byReason].map(([reason, items]) => (
          <li key={reason}>
            <div className="break-words text-[var(--text)]">
              {reason}
              {items.length > 1 && (
                <span className="text-[var(--text-muted)]"> · {fmtNum(items.length)}</span>
              )}
            </div>
            {items.slice(0, 5).map((f) => (
              <Tooltip key={f.id} content={f.title || undefined}>
                <Link
                  href={R.XJ_RECORD(f.id)}
                  className={`${T.link} block max-w-xs truncate font-normal`}
                >
                  {f.title || 'Open the record'}
                </Link>
              </Tooltip>
            ))}
            {items.length > 5 && (
              <div className="text-[var(--text-muted)]">and {fmtNum(items.length - 5)} more</div>
            )}
          </li>
        ))}
      </ul>
      {failed > failures.length && (
        <p className="mt-1.5 text-[var(--text-muted)]">
          The first {fmtNum(failures.length)} of {fmtNum(failed)} are listed.
        </p>
      )}
    </details>
  );
}

/** Background bulk jobs (progress, cancel, download). */
export function BulkJobsPanel() {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: [XJ, 'bulk-jobs'],
    queryFn: () => xjService.bulkJobs(),
    refetchInterval: (q) => {
      const items = q.state.data;
      return items?.some((j) => j.status === 'QUEUED' || j.status === 'RUNNING') ? 3_000 : 30_000;
    },
  });
  const jobs = data ?? [];
  const running = jobs.filter((j) => j.status === 'QUEUED' || j.status === 'RUNNING').length;
  if (jobs.length === 0) return null;

  async function download(id: string) {
    const res = await act(`dl-${id}`, () => xjService.bulkJobDownload(id), { refresh: false });
    if (res?.url) window.open(res.url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="rounded-xl border border-[var(--border)] bg-white">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold"
        onClick={() => setOpen((o) => !o)}
      >
        <span>
          Bulk jobs{' '}
          {running > 0 && (
            <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
              {running} running
            </span>
          )}
        </span>
        <span className="text-xs font-normal text-[var(--text-muted)]">
          {open ? 'Hide' : 'Show'}
        </span>
      </button>
      {open && (
        // The toolbar renders outside the table's own box, so the padding is
        // here, around both; the table scrolls sideways in its own box.
        <div className="border-t border-[var(--border)] p-3">
          <DataTable
            id="xj-bulk-jobs"
            data={jobs}
            rowKey={(j) => j.id}
            exportCsv="bulk-jobs"
            search={false}
            {...T_DATA_TABLE}
            columns={[
              {
                id: 'started',
                header: 'Started',
                type: 'date',
                value: (j) => j.createdAt,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (j) => fmtDateTime(j.createdAt),
              },
              {
                id: 'action',
                header: 'Action',
                type: 'enum',
                value: (j) => j.action,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (j) => j.action,
              },
              {
                id: 'status',
                header: 'Status',
                type: 'enum',
                filter: true,
                value: (j) => j.status,
                exportValue: (j) => (j.error ? `${j.status}: ${j.error}` : j.status),
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (j) => (
                  <>
                    <StatusBadge value={j.status} />
                    {j.error && (
                      <div className="mt-1 max-w-xs text-xs break-words text-red-600">
                        {j.error}
                      </div>
                    )}
                  </>
                ),
              },
              {
                id: 'progress',
                header: 'Progress',
                type: 'number',
                value: (j) => (j.total ? j.processed / j.total : 0),
                exportValue: (j) =>
                  `${j.processed} / ${j.total}, ${j.succeeded} done${j.failed ? `, ${j.failed} failed` : ''}`,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (j) => (
                  <>
                    <div className="h-1.5 w-40 rounded-full bg-[var(--bg-tertiary)]">
                      <div
                        className="bg-primary h-1.5 rounded-full"
                        style={{
                          width: `${j.total ? Math.min(100, Math.round((j.processed / j.total) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-muted)]">
                      {fmtNum(j.processed)} / {fmtNum(j.total)} · {fmtNum(j.succeeded)} done
                      {j.failed ? ` · ${fmtNum(j.failed)} failed` : ''}
                    </div>
                    {j.failed > 0 && j.failures && j.failures.length > 0 && (
                      <BulkFailures failures={j.failures} failed={j.failed} />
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
                cell: (j) => (
                  <>
                    {(j.status === 'QUEUED' || j.status === 'RUNNING') && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<X className="h-3.5 w-3.5" />}
                        isLoading={busy === `cancel-${j.id}`}
                        onClick={() =>
                          act(`cancel-${j.id}`, () => xjService.cancelBulkJob(j.id), {
                            success: 'Cancelled',
                          })
                        }
                      >
                        Cancel
                      </Button>
                    )}
                    {j.status === 'DONE' && j.resultKey && (
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Download className="h-3.5 w-3.5" />}
                        isLoading={busy === `dl-${j.id}`}
                        onClick={() => download(j.id)}
                      >
                        Download
                      </Button>
                    )}
                  </>
                ),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}
