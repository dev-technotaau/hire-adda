export { default as DataTable, TableSearch } from './DataTable';
export { useTablePrefs, type TablePrefs } from './use-table-prefs';
export { STANDARD_TABLE, TD, TH, standardColumns } from './look';
export type {
  CellValue,
  ColumnSort,
  ColumnType,
  DataTableColumn,
  DataTableProps,
  FilterOption,
  ServerSort,
} from './types';
import type { ServerSort } from './types';

/** The list request's sort params: `{ sortBy, sortOrder }`, or nothing for the usual order. */
export function sortParams(sort: ServerSort | null | undefined): Partial<ServerSort> {
  return sort ? { sortBy: sort.sortBy, sortOrder: sort.sortOrder } : {};
}
