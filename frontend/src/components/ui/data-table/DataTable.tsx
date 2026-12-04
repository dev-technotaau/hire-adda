'use client';

import { Fragment, useCallback, useMemo, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Pagination from '@/components/ui/Pagination';
import { downloadBlob } from '@/hooks/use-bulk-select';
import { reportTableExport } from '@/services/audit.service';
import { useUrlNumber, useUrlSearch, useUrlState, type UrlPatch } from '@/hooks/use-url-state';
import ToolbarPopover, { toolbarButtonClass } from './ToolbarPopover';
import ColumnsMenu from './ColumnsMenu';
import { FilterChips, FiltersPanel } from './Filters';
import { useTablePrefs } from './use-table-prefs';
import { readFilters, readSort, sortParam, writeFilters } from './url-state';
import {
  columnLabel,
  columnType,
  csvCell,
  filterKind,
  isFilterActive,
  isSearchable,
  isSortable,
  matchesFilter,
  resolveHidden,
  resolveOrder,
  searchHaystack,
  searchTerms,
  sortRows,
  startsDescending,
  toCsv,
  todayStamp,
  type Indexed,
} from './logic';
import type {
  ColumnSort,
  DataTableColumn,
  DataTableProps,
  FilterState,
  FilterValue,
} from './types';
import Tooltip from '@/components/ui/Tooltip';

const DEFAULT_PAGE_SIZES = [10, 25, 50, 100];
const count = new Intl.NumberFormat('en-IN');

function hasContent(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== true && node !== '';
}

/**
 * The table's search box. Server tables put their own (server-side) search in
 * the toolbar with it, through `toolbarStart`.
 */
export function TableSearch({
  value,
  onChange,
  placeholder = 'Search…',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="focus:border-primary h-8 w-full rounded-md border border-[var(--border)] bg-white pr-8 pl-8 text-sm text-[var(--text)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

function SortButton({
  label,
  dir,
  rank,
  multi,
  onSort,
  children,
}: {
  label: string;
  dir: 'asc' | 'desc' | null;
  rank: number;
  multi: boolean;
  onSort: (multi: boolean) => void;
  children: ReactNode;
}) {
  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown;
  return (
    <Tooltip
      content={`Sort by ${label}${multi ? ' (Shift-click to add a column to the sort)' : ''}`}
      inline
      className="max-w-full"
    >
      <button
        type="button"
        onClick={(e) => onSort(multi && e.shiftKey)}
        className="group/sort focus-visible:outline-primary inline-flex max-w-full items-center gap-1 rounded-sm text-left [letter-spacing:inherit] [color:inherit] [text-transform:inherit] [font:inherit] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <span className="min-w-0">{children}</span>
        <Icon
          aria-hidden
          className={cn(
            'h-3.5 w-3.5 shrink-0',
            dir ? 'text-primary' : 'opacity-35 group-hover/sort:opacity-80',
          )}
        />
        {dir && rank > 0 && (
          <span className="text-primary text-[10px] leading-none tabular-nums">{rank + 1}</span>
        )}
      </button>
    </Tooltip>
  );
}

/**
 * The admin data table: column sorting, a search box, column filters, a
 * columns menu (show, hide, reorder; saved in this browser), compact rows and
 * CSV export, around whatever cells the page renders.
 *
 * Client tables hold every row, so all of that happens here. Server tables
 * show one page of a longer list: sorting goes to the server, and search and
 * filters stay with the page's own controls.
 */
export default function DataTable<T>({
  id,
  data,
  columns,
  rowKey,
  mode = 'client',
  serverSort,
  defaultSort,
  toolbar = true,
  search = true,
  searchPlaceholder = 'Search this table…',
  filters: filtersOption,
  columnsMenu = true,
  exportCsv = true,
  toolbarStart,
  toolbarEnd,
  pageSize: pageSizeOption,
  pageSizeOptions = DEFAULT_PAGE_SIZES,
  className = 'overflow-x-auto',
  tableClassName = 'w-full text-sm',
  headClassName,
  headRowClassName,
  bodyClassName,
  rowClassName,
  rowProps,
  onRowClick,
  renderAfterRow,
  footer,
  footerRowClassName,
  caption,
  bodyState,
  renderBodyState,
  emptyText = 'No rows.',
}: DataTableProps<T>) {
  const server = mode === 'server';
  const [prefs, setPrefs] = useTablePrefs(id);
  const initialSort = defaultSort ?? [];

  const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const filterable = useMemo(
    () => (server ? [] : columns.filter((c) => filterKind(c) !== null)),
    [columns, server],
  );

  // A client table's search, filters, sort and page live in the page address
  // under its id (see ./url-state), so a reload or coming back to the page
  // finds the table as it was left. A server table's page owns those.
  const sortKey = `${id}.sort`;
  const filterPrefix = `${id}.f.`;
  const initialSortParam = sortParam(initialSort);
  const writeSort = useCallback(
    (value: ColumnSort[]): UrlPatch => {
      const param = sortParam(value);
      return { [sortKey]: param === initialSortParam ? null : param };
    },
    [sortKey, initialSortParam],
  );
  const [sorting, setSorting] = useUrlState<ColumnSort[]>({
    read: (params) =>
      readSort(params.get(sortKey), initialSort, (cid) => {
        const col = byId.get(cid);
        return col !== undefined && isSortable(col, false);
      }),
    write: writeSort,
  });
  const [query, setQuery] = useUrlSearch(`${id}.q`, { delay: 300 });
  const writeFilterState = useCallback(
    (value: FilterState): UrlPatch => writeFilters(filterPrefix, value),
    [filterPrefix],
  );
  const [filters, setFilters] = useUrlState<FilterState>({
    read: (params) => readFilters(params, filterPrefix, filterable),
    write: writeFilterState,
    dropPrefix: filterPrefix,
    delay: 300,
  });
  const [pageState, setPageState] = useUrlNumber(`${id}.page`, 1);

  const order = useMemo(() => resolveOrder(columns, prefs.order), [columns, prefs.order]);
  const hidden = useMemo(() => resolveHidden(columns, prefs), [columns, prefs]);
  const visible = useMemo(
    () =>
      order
        .map((cid) => byId.get(cid))
        .filter((c): c is DataTableColumn<T> => c !== undefined && !hidden.has(c.id)),
    [order, byId, hidden],
  );
  const colSpan = Math.max(1, visible.length);
  const compact = prefs.compact === true;

  const searchOn = !server && search && columns.some(isSearchable);
  const filtersOn = !server && (filtersOption ?? true) && filterable.length > 0;
  const exportOn = exportCsv !== false;

  const indexed = useMemo<Indexed<T>[]>(() => data.map((row, index) => ({ row, index })), [data]);
  const terms = useMemo(() => searchTerms(query), [query]);
  const activeFilters = useMemo(
    () =>
      Object.entries(filters).filter(
        ([cid, f]) => byId.get(cid)?.value !== undefined && isFilterActive(f),
      ),
    [filters, byId],
  );

  const filtered = useMemo(() => {
    if (server || (terms.length === 0 && activeFilters.length === 0)) return indexed;
    return indexed.filter(({ row }) => {
      for (const [cid, f] of activeFilters) {
        const value = byId.get(cid)?.value;
        if (value && !matchesFilter(value(row), f)) return false;
      }
      if (terms.length === 0) return true;
      const haystack = searchHaystack(row, columns);
      return terms.every((t) => haystack.includes(t));
    });
  }, [server, indexed, terms, activeFilters, byId, columns]);

  const sorted = useMemo(
    () => (server ? filtered : sortRows(filtered, sorting, byId)),
    [server, filtered, sorting, byId],
  );

  const pageSize = !server && pageSizeOption ? (prefs.pageSize ?? pageSizeOption) : undefined;
  const pageCount = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const page = Math.min(pageState, pageCount);
  const shown = pageSize ? sorted.slice((page - 1) * pageSize, page * pageSize) : sorted;
  const shownRows = shown.map((x) => x.row);

  // ── Sorting ──
  const sortOf = (col: DataTableColumn<T>): { dir: 'asc' | 'desc'; rank: number } | null => {
    if (server) {
      const s = serverSort?.value;
      return s && col.sortKey === s.sortBy ? { dir: s.sortOrder, rank: 0 } : null;
    }
    const i = sorting.findIndex((s) => s.id === col.id);
    return i === -1 ? null : { dir: sorting[i].desc ? 'desc' : 'asc', rank: i };
  };

  const onSort = (col: DataTableColumn<T>, multi: boolean) => {
    const first = startsDescending(col) ? 'desc' : 'asc';
    const current = sortOf(col);
    // First click: the column's natural direction; second: the other; third: off
    const next: 'asc' | 'desc' | null = !current
      ? first
      : current.dir === first
        ? first === 'asc'
          ? 'desc'
          : 'asc'
        : null;
    if (server) {
      if (serverSort && col.sortKey) {
        serverSort.onChange(next ? { sortBy: col.sortKey, sortOrder: next } : null);
      }
      return;
    }
    setSorting((prev) => {
      const entry = next ? { id: col.id, desc: next === 'desc' } : null;
      if (!multi) return entry ? [entry] : [];
      const at = prev.findIndex((s) => s.id === col.id);
      if (!entry) return prev.filter((s) => s.id !== col.id);
      if (at === -1) return [...prev, entry];
      return prev.map((s, i) => (i === at ? entry : s));
    });
    setPageState(1);
  };

  const sortChanged = server
    ? Boolean(serverSort?.value)
    : JSON.stringify(sorting) !== JSON.stringify(initialSort);
  const sortSummary = server
    ? (() => {
        const s = serverSort?.value;
        const col = s ? columns.find((c) => c.sortKey === s.sortBy) : undefined;
        return s
          ? [{ label: col ? columnLabel(col) : s.sortBy, desc: s.sortOrder === 'desc' }]
          : [];
      })()
    : sorting
        .map((s) => {
          const col = byId.get(s.id);
          return col ? { label: columnLabel(col), desc: s.desc } : null;
        })
        .filter((s): s is { label: string; desc: boolean } => s !== null);
  const resetSort = () => {
    if (server) serverSort?.onChange(null);
    else {
      setSorting(initialSort);
      setPageState(1);
    }
  };

  // ── Search and filters ──
  const onQuery = (value: string) => {
    setQuery(value);
    setPageState(1);
  };
  const setFilter = (cid: string, value: FilterValue | undefined) => {
    setFilters((prev) => {
      const next = { ...prev };
      // A half-typed filter stays (it holds the input) but filters nothing yet
      if (value) next[cid] = value;
      else delete next[cid];
      return next;
    });
    setPageState(1);
  };
  const clearFilters = () => {
    setFilters({});
    setPageState(1);
  };
  const clearAll = () => {
    setQuery('');
    clearFilters();
  };
  const filterCount = activeFilters.length;
  const narrowed = terms.length > 0 || filterCount > 0;

  // ── Export ──
  const exportCols = visible.filter(
    (c) => c.exportable !== false && (c.exportValue !== undefined || c.value !== undefined),
  );
  const doExport = () => {
    const header = exportCols.map((c) => columnLabel(c));
    const body = sorted.map(({ row }) =>
      exportCols.map((c) => {
        if (c.exportValue) {
          const v = c.exportValue(row);
          return csvCell(v, v instanceof Date ? 'date' : 'text');
        }
        return csvCell(c.value!(row), columnType(c));
      }),
    );
    const base = typeof exportCsv === 'string' ? exportCsv : id;
    downloadBlob(
      new Blob([toCsv(header, body)], { type: 'text/csv;charset=utf-8' }),
      `${base}-${todayStamp()}${server ? '-page' : ''}.csv`,
    );
    // Staff exports of people's data are audited (only on the staff consoles)
    reportTableExport({ table: base, rows: body.length, columns: header.map(String) });
  };

  // ── Body ──
  const ownState = renderBodyState?.(colSpan);
  let body: ReactNode;
  if (hasContent(bodyState)) {
    body = (
      <tr>
        <td colSpan={colSpan}>{bodyState}</td>
      </tr>
    );
  } else if (hasContent(ownState)) {
    body = ownState;
  } else if (data.length === 0) {
    body = (
      <tr>
        <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          {emptyText}
        </td>
      </tr>
    );
  } else if (shown.length === 0) {
    body = (
      <tr>
        <td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          No rows match{' '}
          {terms.length > 0 && filterCount > 0
            ? 'the search and filters'
            : terms.length > 0
              ? 'the search'
              : 'the filters'}
          .{' '}
          <button
            type="button"
            onClick={clearAll}
            className="text-primary font-medium hover:underline"
          >
            Clear{' '}
            {terms.length > 0 && filterCount > 0 ? 'both' : terms.length > 0 ? 'search' : 'filters'}
          </button>
        </td>
      </tr>
    );
  } else {
    body = shown.map(({ row, index }) => {
      const extra = rowProps?.(row, index);
      const ownClass = typeof rowClassName === 'function' ? rowClassName(row, index) : rowClassName;
      return (
        <Fragment key={rowKey(row, index)}>
          <tr
            {...extra}
            className={cn(ownClass, extra?.className) || undefined}
            onClick={
              onRowClick
                ? (e) => {
                    extra?.onClick?.(e);
                    onRowClick(row, index);
                  }
                : extra?.onClick
            }
          >
            {visible.map((col) => {
              const props = col.cellProps?.(row);
              const own =
                typeof col.cellClassName === 'function'
                  ? col.cellClassName(row)
                  : col.cellClassName;
              return (
                <td key={col.id} {...props} className={cn(own, props?.className) || undefined}>
                  {col.cell(row, index)}
                </td>
              );
            })}
          </tr>
          {renderAfterRow?.(row, index, colSpan)}
        </Fragment>
      );
    });
  }

  const totals = visible.some((c) => c.footer);
  const footRows = totals ? filtered.map((x) => x.row) : [];
  const ownFooter = footer?.(colSpan);
  const showPager =
    pageSize !== undefined && sorted.length > Math.min(pageSize, ...pageSizeOptions);

  const showToolbar =
    toolbar && (searchOn || filtersOn || columnsMenu || exportOn || toolbarStart || toolbarEnd);

  return (
    <>
      {showToolbar && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {toolbarStart}
          {searchOn && (
            <TableSearch value={query} onChange={onQuery} placeholder={searchPlaceholder} />
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {!server && data.length > 0 && (
              <span
                className="text-xs text-[var(--text-secondary)] tabular-nums"
                aria-live="polite"
              >
                {narrowed
                  ? `${count.format(sorted.length)} of ${count.format(data.length)}`
                  : `${count.format(data.length)} ${data.length === 1 ? 'row' : 'rows'}`}
              </span>
            )}
            {sortChanged && sortSummary.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] py-0.5 pr-1 pl-2.5 text-xs text-[var(--text-secondary)]">
                Sorted by{' '}
                {sortSummary.map((s, i) => (
                  <span key={s.label} className="font-medium text-[var(--text)]">
                    {i > 0 && ', '}
                    {s.label} {s.desc ? '↓' : '↑'}
                  </span>
                ))}
                <Tooltip content="Back to the usual order" inline>
                  <button
                    type="button"
                    onClick={resetSort}
                    aria-label="Back to the usual order"
                    className="tap-area rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text)]"
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </Tooltip>
              </span>
            )}
            {filtersOn && (
              <ToolbarPopover
                label="Filters"
                icon={<SlidersHorizontal className="h-4 w-4" aria-hidden />}
                active={filterCount > 0}
                badge={
                  filterCount > 0 ? (
                    <span className="bg-primary rounded-full px-1.5 text-xs text-white">
                      {filterCount}
                    </span>
                  ) : null
                }
                width={320}
              >
                {() => (
                  <FiltersPanel
                    columns={filterable}
                    rows={data}
                    filters={filters}
                    onChange={setFilter}
                    onClear={clearFilters}
                  />
                )}
              </ToolbarPopover>
            )}
            {columnsMenu && (
              <ColumnsMenu
                columns={columns}
                order={order}
                hidden={hidden}
                compact={compact}
                onChange={setPrefs}
              />
            )}
            {exportOn && (
              <Tooltip
                content={
                  server
                    ? 'Download the rows on this page as CSV'
                    : narrowed
                      ? 'Download the rows that match as CSV'
                      : 'Download every row as CSV'
                }
                inline
              >
                <button
                  type="button"
                  onClick={doExport}
                  disabled={sorted.length === 0 || exportCols.length === 0}
                  className={toolbarButtonClass}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  {server ? 'Export page' : 'Export'}
                </button>
              </Tooltip>
            )}
            {toolbarEnd}
          </div>
        </div>
      )}
      {filtersOn && (
        <FilterChips
          columns={filterable}
          filters={filters}
          onRemove={(cid) => setFilter(cid, undefined)}
          onClear={clearFilters}
        />
      )}
      {/* `relative`, so words for screen readers in a far column scroll with
          the table. They're absolute, so otherwise they're outside this box,
          and a wide table makes the whole page scroll sideways. */}
      <div className={cn('relative', className)}>
        <table className={cn(tableClassName, compact && '[&_td]:py-1 [&_th]:py-1.5')}>
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className={headClassName}>
            <tr className={headRowClassName}>
              {visible.map((col) => {
                const content =
                  typeof col.header === 'function' ? col.header({ rows: shownRows }) : col.header;
                const sortable = isSortable(col, server) && (!server || serverSort !== undefined);
                const s = sortable ? sortOf(col) : null;
                return (
                  <th
                    key={col.id}
                    scope="col"
                    {...col.headerProps}
                    className={cn(col.headerClassName, col.headerProps?.className) || undefined}
                    aria-sort={
                      s && s.rank === 0 ? (s.dir === 'asc' ? 'ascending' : 'descending') : undefined
                    }
                  >
                    {sortable ? (
                      <SortButton
                        label={columnLabel(col)}
                        dir={s?.dir ?? null}
                        rank={s?.rank ?? 0}
                        multi={!server}
                        onSort={(multi) => onSort(col, multi)}
                      >
                        {content}
                      </SortButton>
                    ) : (
                      content
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={bodyClassName}>{body}</tbody>
          {(totals || hasContent(ownFooter)) && (
            <tfoot>
              {totals && (
                <tr className={footerRowClassName}>
                  {visible.map((col) => (
                    <td key={col.id} className={col.footerClassName}>
                      {col.footer?.(footRows)}
                    </td>
                  ))}
                </tr>
              )}
              {ownFooter}
            </tfoot>
          )}
        </table>
      </div>
      {showPager && pageSize !== undefined && (
        <Pagination
          currentPage={page}
          totalPages={pageCount}
          onPageChange={setPageState}
          totalItems={sorted.length}
          pageSize={pageSize}
          onPageSizeChange={(size) => {
            setPrefs({ pageSize: size });
            setPageState(1);
          }}
          pageSizeOptions={pageSizeOptions}
          className="mt-3"
        />
      )}
    </>
  );
}
