import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';

/** The value behind a cell: what the table sorts, filters, searches and exports by. */
export type CellValue = string | number | boolean | Date | null | undefined;

/**
 * What kind of value a column holds. It picks the filter control, the first
 * sort direction (numbers and dates start descending) and whether the search
 * box looks at the column (text and enum do).
 */
export type ColumnType = 'text' | 'enum' | 'number' | 'date' | 'boolean';

export interface FilterOption {
  value: string;
  label: string;
}

export type FilterValue =
  | { kind: 'enum'; values: string[] }
  | { kind: 'text'; query: string }
  | { kind: 'number'; min?: number; max?: number }
  | { kind: 'date'; from?: string; to?: string }
  | { kind: 'boolean'; value: boolean };

export type FilterState = Record<string, FilterValue>;

/** One column of a sort, by column id. The first entry sorts first. */
export interface ColumnSort {
  id: string;
  desc: boolean;
}

/** A sort the server applies: spread it into the list request's params. */
export interface ServerSort {
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

export interface HeaderContext<T> {
  /** The rows on screen: after search, filters, sorting and paging. */
  rows: T[];
}

export interface DataTableColumn<T> {
  /** Stable id. Saved column layouts are keyed by it, so keep it fixed. */
  id: string;
  /** Header content. As a function it gets the rows on screen (for select-all). */
  header: ReactNode | ((ctx: HeaderContext<T>) => ReactNode);
  /** Plain-text name for menus, chips and the CSV header (defaults to a string header). */
  label?: string;
  cell: (row: T, index: number) => ReactNode;
  /** The value behind the cell, for sorting, filtering, search and export. */
  value?: (row: T) => CellValue;
  /** Defaults to 'text'. */
  type?: ColumnType;
  /**
   * Client tables: sortable when the column has a value (default).
   * Server tables: sortable only with a `sortKey`.
   */
  sortable?: boolean;
  /** The field the server sorts by (server tables). */
  sortKey?: string;
  /** Start descending on the first click (default for number and date columns). */
  sortDescFirst?: boolean;
  /** Whether the search box looks at this column (default: text and enum columns). */
  searchable?: boolean;
  /** More text the search box matches for this row (a company under a name, say). */
  searchText?: (row: T) => string | null | undefined;
  /** Offer a filter for this column; `true` picks the control from `type`. */
  filter?: boolean | ColumnType;
  /** The choices of an enum filter (default: the values in the data). */
  filterOptions?: FilterOption[];
  /** How an enum value reads in the filter and its chip (default: the value). */
  formatValue?: (value: string) => string;
  /** What the CSV gets for this column (default: `value`). */
  exportValue?: (row: T) => CellValue;
  /** Leave the column out of the CSV (default: included when it has a value). */
  exportable?: boolean;
  /** Can be hidden in the columns menu (default true). */
  hideable?: boolean;
  /** Hidden until someone turns it on in the columns menu. */
  defaultHidden?: boolean;
  /** Keep the column first or last; it can't be moved or hidden. */
  pin?: 'start' | 'end';
  headerClassName?: string;
  cellClassName?: string | ((row: T) => string | undefined);
  headerProps?: ThHTMLAttributes<HTMLTableCellElement>;
  cellProps?: (row: T) => TdHTMLAttributes<HTMLTableCellElement>;
  /** A totals cell under the column. Gets every row that passes search and filters. */
  footer?: (rows: T[]) => ReactNode;
  footerClassName?: string;
}

export interface DataTableProps<T> {
  /**
   * Names the table. Column order, hidden columns, density and page size are
   * saved in this browser under it, so it must be unique and stay fixed.
   */
  id: string;
  data: readonly T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T, index: number) => string;

  /**
   * `client` (default): every row is loaded, so search, filters, sorting and
   * paging happen here. `server`: the rows are one page of a longer list, so
   * sorting goes to the server (`serverSort`) and search and filters stay with
   * the page's own controls.
   */
  mode?: 'client' | 'server';
  /** Server tables: the sort the request uses, and the setter (reset the page there). */
  serverSort?: {
    value: ServerSort | null;
    onChange: (next: ServerSort | null) => void;
  };
  /** Client tables: the sort before anyone clicks a header. */
  defaultSort?: ColumnSort[];

  // ── Toolbar ──
  /** Show the toolbar (default true). */
  toolbar?: boolean;
  /** Client tables: the search box (default true). */
  search?: boolean;
  searchPlaceholder?: string;
  /** Client tables: the filters menu (default true when a column has a filter). */
  filters?: boolean;
  /** The columns menu: show, hide and reorder (default true). */
  columnsMenu?: boolean;
  /** The CSV export button (default true). A string names the file. */
  exportCsv?: boolean | string;
  /** Things to put at the start and end of the toolbar row. */
  toolbarStart?: ReactNode;
  toolbarEnd?: ReactNode;

  /** Client tables: rows per page; leave unset to show every row. */
  pageSize?: number;
  pageSizeOptions?: number[];

  // ── Look (defaults match the usual admin table) ──
  /** The scrolling wrapper around the table. */
  className?: string;
  tableClassName?: string;
  headClassName?: string;
  headRowClassName?: string;
  bodyClassName?: string;
  rowClassName?: string | ((row: T, index: number) => string | undefined);
  rowProps?: (row: T, index: number) => HTMLAttributes<HTMLTableRowElement>;
  onRowClick?: (row: T, index: number) => void;
  /** Extra rows after a row (expanded details). Gets the number of columns on screen. */
  renderAfterRow?: (row: T, index: number, colSpan: number) => ReactNode;
  /** `<tfoot>` rows of your own. Gets the number of columns on screen. */
  footer?: (colSpan: number) => ReactNode;
  /** The `<tr>` of the column totals row (columns with a `footer`). */
  footerRowClassName?: string;
  /** An accessible name for the table. */
  caption?: string;

  // ── States ──
  /** Shown across the table instead of rows (loading, an error, an empty list). */
  bodyState?: ReactNode;
  /** Like `bodyState`, but returns its own `<tr>` rows; null shows the data. */
  renderBodyState?: (colSpan: number) => ReactNode;
  /** Shown when there are no rows at all (default: "No rows."). */
  emptyText?: ReactNode;
}
