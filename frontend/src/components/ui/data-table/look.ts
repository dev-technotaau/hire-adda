import { cn } from '@/lib/utils';
import type { DataTableColumn } from './types';

/**
 * The usual admin table's look (Super Admin → Users, the verification
 * queue…). DataTable leaves cell padding and row lines to each table, and a
 * table that sets neither runs its columns together. Opt in with:
 *
 *   <Card padding="sm">
 *     <DataTable columns={standardColumns(columns)} {...STANDARD_TABLE} … />
 *   </Card>
 */

/** A header cell. */
export const TH = 'px-4 py-3 text-left font-medium text-[var(--text-secondary)]';
/** A body cell. */
export const TD = 'px-4 py-3';

/** The header row's line, the lines between rows, and the hover. */
export const STANDARD_TABLE = {
  headRowClassName: 'border-b border-[var(--border)]',
  bodyClassName: 'divide-y divide-[var(--border)]',
  rowClassName: 'transition-colors hover:bg-[var(--bg-secondary)]',
} as const;

/**
 * Columns with the standard header and cell padding. A column's own classes
 * come after, so they win where they differ (a narrower checkbox column, a
 * cell that mustn't wrap).
 */
export function standardColumns<T>(columns: DataTableColumn<T>[]): DataTableColumn<T>[] {
  return columns.map((col) => {
    const own = col.cellClassName;
    return {
      ...col,
      headerClassName: cn(TH, col.headerClassName),
      cellClassName: typeof own === 'function' ? (row: T) => cn(TD, own(row)) : cn(TD, own),
    };
  });
}
