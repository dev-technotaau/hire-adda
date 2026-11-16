'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  Eye,
  GitMerge,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Dropdown, { type DropdownItem } from '@/components/ui/Dropdown';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import {
  DataTable,
  STANDARD_TABLE,
  sortParams,
  standardColumns,
  type DataTableColumn,
} from '@/components/ui/data-table';
import {
  BulkBar,
  BulkButton,
  HeaderCheckbox,
  RowCheckbox,
} from '@/components/super-admin/email/bulk-ui';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import { usePermissions } from '@/hooks/use-permissions';
import {
  useUrlList,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { suggestionsAdminService as svc } from '@/services/suggestions-admin.service';
import type {
  BulkAction,
  BulkResult,
  EntryFilter,
  ExistingEntry,
  SuggestionEntryRow,
  SuggestionListStats,
  SuggestionStatus,
} from '@/types/suggestions-admin';
import { EditEntryDialog, MergeDialog, NoteDialog } from './Dialogs';
import type { PickedEntry } from './EntryPicker';
import {
  SOURCE_LABEL,
  SOURCE_OPTIONS,
  STATUS_BADGE,
  STATUS_LABEL,
  STATUS_OPTIONS,
  errorOf,
  fmtDate,
  fmtNum,
  offeredBecause,
  plural,
} from './labels';
import SearchField from '@/components/ui/SearchField';

const STATUSES = STATUS_OPTIONS.map((o) => o.value);
const REVIEW_FROM = [
  { value: 'people', label: 'Added by people' },
  { value: 'feeds', label: 'From job feeds' },
  { value: 'all', label: 'Both' },
];
const LIVE_OPTIONS = [
  { value: 'yes', label: 'Offered to everyone' },
  { value: 'no', label: 'Not offered' },
];
const USED_OPTIONS = [
  { value: 'people', label: 'Used by people' },
  { value: 'jobs', label: 'Used by open jobs' },
  { value: 'any', label: 'Used by anyone' },
  { value: 'none', label: 'Used by no one' },
];
const PINNED_OPTIONS = [
  { value: 'yes', label: 'Pinned' },
  { value: 'no', label: 'Not pinned' },
];

const BULK_DONE: Record<BulkAction, string> = {
  approve: 'approved',
  reject: 'rejected',
  review: 'sent back to review',
  pin: 'pinned',
  unpin: 'unpinned',
  merge: 'merged',
  delete: 'deleted',
};

interface EntriesPanelProps {
  /** The review queue, or every entry */
  mode: 'review' | 'all';
  lists: SuggestionListStats[];
  /** How many people make a waiting entry live */
  livePeople: number;
  /** After any change: the page refreshes its numbers */
  onChanged: () => void;
}

/**
 * The entries of the suggestion lists in the site's admin table: filtered,
 * sorted and paged on the server, with each entry's actions and actions on
 * a selection or on everything the filter matches.
 */
export default function EntriesPanel({ mode, lists, livePeople, onChanged }: EntriesPanelProps) {
  const p = mode === 'review' ? 'review' : 'entries';
  const qc = useQueryClient();
  const router = useRouter();
  const { can } = usePermissions();
  const canReview = can(PERM.SUGGESTIONS_REVIEW);
  const canEdit = can(PERM.SUGGESTIONS_EDIT);
  const canDelete = can(PERM.SUGGESTIONS_DELETE);
  const canRecords = can(PERM.SUGGESTIONS_RECORDS);

  const [search, setSearch, q] = useUrlSearch(`${p}.q`, { resetKeys: [`${p}.page`] });
  const [list, setList] = useUrlParam(`${p}.list`, '');
  const [from, setFrom] = useUrlParam(`${p}.from`, 'people', ['people', 'feeds', 'all']);
  const [statuses, setStatuses] = useUrlList<SuggestionStatus>(`${p}.status`, STATUSES);
  const [source, setSource] = useUrlParam(`${p}.source`, '');
  const [live, setLive] = useUrlParam(`${p}.live`, '');
  const [used, setUsed] = useUrlParam(`${p}.used`, '');
  const [pinned, setPinned] = useUrlParam(`${p}.pinned`, '');
  const [page, setPage] = useUrlNumber(`${p}.page`, 1);
  const [pageSize, setPageSize] = useUrlPageSize(`${p}.size`, 50);
  const [sort, setSort] = useUrlServerSort(`${p}.sort`);
  const sel = useBulkSelect();

  const filter: EntryFilter =
    mode === 'review'
      ? {
          review: from as EntryFilter['review'],
          list: list || undefined,
          q: q || undefined,
        }
      : {
          list: list || undefined,
          status: statuses.length > 0 ? statuses.join(',') : undefined,
          source: source || undefined,
          live: (live || undefined) as EntryFilter['live'],
          used: (used || undefined) as EntryFilter['used'],
          pinned: (pinned || undefined) as EntryFilter['pinned'],
          q: q || undefined,
        };
  const query = { ...filter, page, pageSize, ...sortParams(sort) };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['suggestions-admin', 'entries', query],
    queryFn: () => svc.entries(query),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageIds = rows.map((r) => r.id);

  // Dialogs
  const [editing, setEditing] = useState<SuggestionEntryRow | null>(null);
  const [merging, setMerging] = useState<{
    entries: SuggestionEntryRow[];
    list: string;
    all: boolean;
    target?: PickedEntry | null;
  } | null>(null);
  const [noting, setNoting] = useState<{
    action: 'approve' | 'reject';
    ids: string[];
    all: boolean;
  } | null>(null);
  const [deleting, setDeleting] = useState<{ ids: string[]; all: boolean } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['suggestions-admin'] });
    onChanged();
  };
  const reset = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
    sel.clear();
  };

  /** The selection, or everything the filter matches. */
  const scope = (ids: string[], all: boolean) => (all ? { filter } : { ids });

  async function runBulk(
    action: BulkAction,
    ids: string[],
    all: boolean,
    extra: { note?: string | null; targetId?: string; updateRecords?: boolean } = {},
  ): Promise<BulkResult | null> {
    try {
      const r = await svc.bulk({ action, ...scope(ids, all), ...extra });
      const skipped =
        r.skipped > 0
          ? ` ${plural(r.skipped, 'entry was', 'entries were')} left as they were${
              action === 'delete' ? ': records or lists use them, reject them instead' : ''
            }.`
          : '';
      showToast.success(`${plural(r.changed, 'entry', 'entries')} ${BULK_DONE[action]}.${skipped}`);
      if (r.rewrite?.queued) {
        showToast.success('The records that hold the old spellings are being changed.');
      }
      sel.clear();
      refresh();
      return r;
    } catch (err) {
      showToast.error(errorOf(err).message);
      return null;
    }
  }

  async function reviewOne(entry: SuggestionEntryRow, action: 'approve' | 'reject' | 'review') {
    try {
      await svc.review(entry.id, action);
      showToast.success(
        action === 'approve'
          ? `“${entry.text}” approved: offered to everyone`
          : action === 'reject'
            ? `“${entry.text}” rejected: offered to no one`
            : `“${entry.text}” is waiting for review again`,
      );
      refresh();
    } catch (err) {
      showToast.error(errorOf(err).message);
    }
  }

  async function pinOne(entry: SuggestionEntryRow, on: boolean) {
    try {
      await svc.pin(entry.id, on);
      showToast.success(on ? `“${entry.text}” pinned` : `“${entry.text}” unpinned`);
      refresh();
    } catch (err) {
      showToast.error(errorOf(err).message);
    }
  }

  const rowMenu = (r: SuggestionEntryRow): DropdownItem[] => {
    const items: DropdownItem[] = [
      {
        label: 'Open',
        icon: Eye,
        onClick: () => router.push(ROUTES.SUPER_ADMIN.SUGGESTION(r.id)),
      },
    ];
    if (canEdit && r.status !== 'MERGED') {
      items.push({ label: 'Edit…', icon: Pencil, onClick: () => setEditing(r) });
      items.push({
        label: 'Merge into…',
        icon: GitMerge,
        onClick: () => setMerging({ entries: [r], list: r.category, all: false }),
      });
      if (r.status !== 'REJECTED') {
        items.push(
          r.pinned
            ? { label: 'Unpin', icon: PinOff, onClick: () => pinOne(r, false) }
            : { label: 'Pin', icon: Pin, onClick: () => pinOne(r, true) },
        );
      }
    }
    if (canReview && r.status !== 'MERGED') {
      if (r.status !== 'APPROVED') {
        items.push({ label: 'Approve', icon: Check, onClick: () => reviewOne(r, 'approve') });
      }
      if (r.status !== 'REJECTED') {
        items.push({
          label: 'Reject…',
          icon: X,
          onClick: () => setNoting({ action: 'reject', ids: [r.id], all: false }),
        });
      }
      if (r.status !== 'PENDING') {
        items.push({
          label: 'Back to review',
          icon: RotateCcw,
          onClick: () => reviewOne(r, 'review'),
        });
      }
    }
    if (canDelete) {
      items.push({ label: '', separator: true, onClick: () => undefined });
      items.push({
        label: 'Delete…',
        icon: Trash2,
        destructive: true,
        onClick: () => setDeleting({ ids: [r.id], all: false }),
      });
    }
    return items;
  };

  const columns: DataTableColumn<SuggestionEntryRow>[] = [
    {
      id: 'select',
      header: (
        <HeaderCheckbox
          checked={sel.allMatching || sel.allOnPage(pageIds)}
          indeterminate={sel.someOnPage(pageIds)}
          onChange={(on) => sel.setPage(pageIds, on)}
          title="Select the entries on this page"
        />
      ),
      label: 'Select',
      pin: 'start',
      hideable: false,
      exportable: false,
      headerClassName: 'w-10',
      cell: (r) => <RowCheckbox checked={sel.isSelected(r.id)} onChange={() => sel.toggle(r.id)} />,
    },
    {
      id: 'text',
      header: 'Entry',
      sortKey: 'text',
      value: (r) => r.text,
      cell: (r) => (
        <div className="max-w-[22rem] min-w-[12rem]">
          <div className="flex items-center gap-1.5">
            <Link
              href={ROUTES.SUPER_ADMIN.SUGGESTION(r.id)}
              className="hover:text-primary font-medium break-words text-[var(--text)]"
            >
              {r.text}
            </Link>
            {r.pinned && <Pin className="text-primary h-3.5 w-3.5 shrink-0" aria-label="Pinned" />}
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {r.listLabel}
            {r.mergedInto && (
              <>
                {' · '}
                <ArrowRight className="inline h-3 w-3" aria-hidden /> {r.mergedInto.text}
              </>
            )}
            {r.spellingCount > 0 &&
              ` · ${plural(r.spellingCount, 'other spelling', 'other spellings')}`}
            {r.parent && ` · ${r.parent}`}
          </p>
        </div>
      ),
    },
    {
      id: 'list',
      header: 'List',
      sortKey: 'list',
      defaultHidden: true,
      value: (r) => r.listLabel,
      cell: (r) => r.listLabel,
    },
    {
      id: 'status',
      header: 'Status',
      sortKey: 'status',
      type: 'enum',
      value: (r) => STATUS_LABEL[r.status],
      cell: (r) => (
        <div className="space-y-1 whitespace-nowrap">
          <Badge variant={STATUS_BADGE[r.status]} size="sm">
            {STATUS_LABEL[r.status]}
          </Badge>
          <Tooltip content={offeredBecause(r, livePeople)}>
            <p
              className={
                r.live ? 'text-xs font-medium text-emerald-700' : 'text-xs text-[var(--text-muted)]'
              }
            >
              {r.live ? 'Offered to everyone' : 'Not offered'}
            </p>
          </Tooltip>
        </div>
      ),
    },
    {
      id: 'source',
      header: 'Came from',
      sortKey: 'source',
      value: (r) => SOURCE_LABEL[r.source],
      cell: (r) => <span className="whitespace-nowrap">{SOURCE_LABEL[r.source]}</span>,
    },
    {
      id: 'people',
      header: 'People',
      type: 'number',
      sortKey: 'people',
      value: (r) => r.peopleCount,
      cell: (r) => (
        <Tooltip
          content={`${plural(r.candidateCount, 'candidate', 'candidates')}, ${plural(
            r.companyCount,
            'company',
            'companies',
          )}`}
        >
          <span className="tabular-nums">{fmtNum(r.peopleCount)}</span>
        </Tooltip>
      ),
    },
    {
      id: 'jobs',
      header: 'Open jobs',
      type: 'number',
      sortKey: 'jobs',
      value: (r) => r.jobCount,
      cell: (r) => <span className="tabular-nums">{fmtNum(r.jobCount)}</span>,
    },
    {
      id: 'uses',
      header: 'All uses',
      type: 'number',
      sortKey: 'uses',
      defaultHidden: true,
      value: (r) => r.useCount,
      cell: (r) => <span className="tabular-nums">{fmtNum(r.useCount)}</span>,
    },
    {
      id: 'createdAt',
      header: 'Added',
      type: 'date',
      sortKey: 'createdAt',
      value: (r) => r.createdAt,
      cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.createdAt)}</span>,
    },
    {
      id: 'lastUsedAt',
      header: 'Last used',
      type: 'date',
      sortKey: 'lastUsedAt',
      value: (r) => r.lastUsedAt ?? '',
      cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.lastUsedAt)}</span>,
    },
    {
      id: 'reviewedAt',
      header: 'Reviewed',
      type: 'date',
      sortKey: 'reviewedAt',
      defaultHidden: true,
      value: (r) => r.reviewedAt ?? '',
      cell: (r) =>
        r.reviewedAt ? (
          <div className="whitespace-nowrap">
            <p>{fmtDate(r.reviewedAt)}</p>
            {r.reviewedBy?.name && (
              <p className="text-xs text-[var(--text-muted)]">{r.reviewedBy.name}</p>
            )}
          </div>
        ) : (
          '—'
        ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      label: 'Actions',
      pin: 'end',
      hideable: false,
      exportable: false,
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          {canReview && r.status === 'PENDING' && (
            <>
              <Tooltip content="Approve: offer it to everyone" inline>
                <button
                  type="button"
                  onClick={() => reviewOne(r, 'approve')}
                  className="rounded-md p-1.5 text-emerald-700 hover:bg-emerald-50"
                  aria-label={`Approve “${r.text}”`}
                >
                  <Check className="h-4 w-4" aria-hidden />
                </button>
              </Tooltip>
              <Tooltip content="Reject: offer it to no one" inline>
                <button
                  type="button"
                  onClick={() => setNoting({ action: 'reject', ids: [r.id], all: false })}
                  className="rounded-md p-1.5 text-red-600 hover:bg-red-50"
                  aria-label={`Reject “${r.text}”`}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </Tooltip>
            </>
          )}
          <Dropdown
            align="right"
            trigger={
              <Tooltip content="More actions" inline>
                <span
                  className="inline-flex rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                  aria-label={`More actions for “${r.text}”`}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden />
                </span>
              </Tooltip>
            }
            items={rowMenu(r)}
          />
        </div>
      ),
    },
  ];

  const selectedRows = rows.filter((r) => sel.idSet.has(r.id));
  const selectionLists = new Set(selectedRows.map((r) => r.category));
  // Merging needs one list: the selection's, or the filter's
  const mergeList = sel.allMatching
    ? list
    : selectionLists.size === 1
      ? [...selectionLists][0]
      : '';
  // Each list with how many entries the tab would show from it
  const countOf = (l: SuggestionListStats) =>
    mode === 'all'
      ? l.total
      : from === 'feeds'
        ? l.waitingFromFeeds
        : from === 'all'
          ? l.waiting
          : l.waitingFromPeople;
  const listOptions = lists.map((l) => ({
    value: l.list,
    label: `${l.label} (${fmtNum(countOf(l))})`,
  }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden
          />
          <SearchField
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              sel.clear();
            }}
            placeholder="Search entries and their spellings"
            aria-label="Search entries"
            className="focus:border-primary h-10 w-full rounded-lg border border-[var(--border)] bg-white pr-3 pl-9 text-sm text-[var(--text)] focus:outline-none"
          />
        </div>
        <Select
          options={listOptions}
          value={list}
          onChange={reset(setList)}
          placeholder="Every list"
          searchable
          className="w-full sm:w-64"
        />
        {mode === 'review' ? (
          <Select
            options={REVIEW_FROM}
            value={from}
            onChange={reset((v) => setFrom(v as 'people' | 'feeds' | 'all'))}
            clearable={false}
            className="w-full sm:w-48"
          />
        ) : (
          <>
            <Select
              multiple
              options={STATUS_OPTIONS}
              value={statuses}
              onChange={(v) => {
                setStatuses(v as SuggestionStatus[]);
                setPage(1);
                sel.clear();
              }}
              placeholder="Any status"
              className="w-full sm:w-56"
            />
            <Select
              options={SOURCE_OPTIONS}
              value={source}
              onChange={reset(setSource)}
              placeholder="Came from anywhere"
              className="w-full sm:w-48"
            />
            <Select
              options={LIVE_OPTIONS}
              value={live}
              onChange={reset(setLive)}
              placeholder="Offered or not"
              className="w-full sm:w-48"
            />
            <Select
              options={USED_OPTIONS}
              value={used}
              onChange={reset(setUsed)}
              placeholder="Used by anyone or no one"
              className="w-full sm:w-52"
            />
            <Select
              options={PINNED_OPTIONS}
              value={pinned}
              onChange={reset(setPinned)}
              placeholder="Pinned or not"
              className="w-full sm:w-40"
            />
          </>
        )}
      </div>

      {sel.active && (
        <BulkBar
          count={sel.count}
          allMatching={sel.allMatching}
          totalMatching={total}
          allOnPage={sel.allOnPage(pageIds)}
          entity="entries"
          onSelectAllMatching={sel.selectAllMatching}
          onClear={sel.clear}
        >
          {canReview && (
            <>
              <BulkButton icon={Check} onClick={() => runBulk('approve', sel.ids, sel.allMatching)}>
                Approve
              </BulkButton>
              <BulkButton
                icon={X}
                onClick={() => setNoting({ action: 'reject', ids: sel.ids, all: sel.allMatching })}
              >
                Reject
              </BulkButton>
              {mode === 'all' && (
                <BulkButton
                  icon={RotateCcw}
                  onClick={() => runBulk('review', sel.ids, sel.allMatching)}
                >
                  Back to review
                </BulkButton>
              )}
            </>
          )}
          {canEdit && (
            <>
              <BulkButton icon={Pin} onClick={() => runBulk('pin', sel.ids, sel.allMatching)}>
                Pin
              </BulkButton>
              <BulkButton icon={PinOff} onClick={() => runBulk('unpin', sel.ids, sel.allMatching)}>
                Unpin
              </BulkButton>
              <BulkButton
                icon={GitMerge}
                disabled={!mergeList}
                onClick={() =>
                  setMerging({
                    entries: sel.allMatching ? [] : selectedRows,
                    list: mergeList,
                    all: sel.allMatching,
                  })
                }
              >
                {mergeList ? 'Merge into…' : 'Merge (one list at a time)'}
              </BulkButton>
            </>
          )}
          {canDelete && (
            <BulkButton
              icon={Trash2}
              danger
              onClick={() => setDeleting({ ids: sel.ids, all: sel.allMatching })}
            >
              Delete
            </BulkButton>
          )}
        </BulkBar>
      )}

      <Card padding="sm">
        <DataTable<SuggestionEntryRow>
          id={mode === 'review' ? 'sa-suggestions-review' : 'sa-suggestions-entries'}
          mode="server"
          data={rows}
          columns={standardColumns(columns)}
          rowKey={(r) => r.id}
          {...STANDARD_TABLE}
          serverSort={{
            value: sort,
            onChange: (next) => {
              setSort(next);
              setPage(1);
            },
          }}
          exportCsv={mode === 'review' ? 'suggestions-to-review' : 'suggestion-entries'}
          renderBodyState={(colSpan) =>
            isLoading ? (
              <tr>
                <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--text-muted)]">
                  Loading…
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--error)]">
                  The entries couldn’t be loaded. Refresh the page to try again.
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="px-4 py-10 text-center text-[var(--text-muted)]">
                  {mode === 'review'
                    ? 'Nothing is waiting for review.'
                    : 'No entries match these filters.'}
                </td>
              </tr>
            ) : null
          }
        />
        <Pagination
          currentPage={page}
          totalPages={Math.max(1, Math.ceil(total / pageSize))}
          onPageChange={(n) => {
            setPage(n);
            sel.clear();
          }}
          totalItems={total}
          pageSize={pageSize}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
            sel.clear();
          }}
          className="mt-3"
        />
      </Card>

      <EditEntryDialog
        entry={editing}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSaved={refresh}
        canChangeRecords={canRecords}
        onMergeInstead={(existing: ExistingEntry) => {
          const source = editing;
          setEditing(null);
          if (source) {
            setMerging({
              entries: [source],
              list: source.category,
              all: false,
              target: {
                id: existing.id,
                text: existing.text,
                status: existing.status,
                useCount: 0,
              },
            });
          }
        }}
      />
      <MergeDialog
        entries={merging?.entries ?? []}
        list={merging?.list ?? ''}
        isOpen={merging !== null}
        onClose={() => setMerging(null)}
        presetTarget={merging?.target ?? null}
        canChangeRecords={canRecords}
        filterCount={merging?.all ? total : undefined}
        onDone={async (targetId, updateRecords) => {
          if (!merging) return;
          await runBulk(
            'merge',
            merging.entries.map((e) => e.id),
            merging.all,
            { targetId, updateRecords },
          );
        }}
      />
      <NoteDialog
        isOpen={noting !== null}
        onClose={() => setNoting(null)}
        title={noting?.action === 'reject' ? 'Reject' : 'Approve'}
        message={
          noting?.action === 'reject'
            ? `${
                noting.all
                  ? plural(total, 'entry', 'entries')
                  : plural(noting.ids.length, 'entry', 'entries')
              } will be offered to no one. What people already saved stays on their records; you can approve them again later.`
            : ''
        }
        confirmLabel={noting?.action === 'reject' ? 'Reject' : 'Approve'}
        danger={noting?.action === 'reject'}
        onConfirm={async (note) => {
          if (!noting) return;
          await runBulk(noting.action, noting.ids, noting.all, { note });
        }}
      />
      <ConfirmDialog
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await runBulk('delete', deleting.ids, deleting.all);
          setDeleting(null);
        }}
        title="Delete entries"
        message={`Delete ${
          deleting?.all
            ? plural(total, 'entry', 'entries')
            : plural(deleting?.ids.length ?? 0, 'entry', 'entries')
        } for good? Only entries nothing uses are deleted: no record holds them, no other spelling or contextual list points at them. The rest are left; reject those instead. A deleted starter entry doesn't come back.`}
        confirmLabel="Delete"
        variant="danger"
      />
    </div>
  );
}
