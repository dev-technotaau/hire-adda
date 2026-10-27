/**
 * Column sorting for admin lists: `?sortBy=<column>&sortOrder=asc|desc`.
 *
 * Each list names the columns it can sort by and how each one orders in
 * Prisma. No `sortBy`, a column the list doesn't name, or a repeated param
 * leaves the list in its usual order, so callers that don't sort see no
 * change. Ties fall back to the row id, so paging through a sorted list
 * never repeats or skips a row.
 */
export type SortOrder = 'asc' | 'desc';

export interface ListSort {
  sortBy: string;
  sortOrder: SortOrder;
}

/** The sort a request asked for; each list checks the column against its own. */
export function readListSort(query: Record<string, unknown> | undefined): ListSort | undefined {
  const by = query?.sortBy;
  if (typeof by !== 'string' || !/^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(by)) return undefined;
  return { sortBy: by, sortOrder: query?.sortOrder === 'desc' ? 'desc' : 'asc' };
}

/**
 * A list's Prisma `orderBy`: the asked-for column then the tie-breaker, or
 * the list's usual order.
 */
export function listOrderBy<O>(
  sort: ListSort | undefined,
  // A column can order by several fields (a name by first then last name)
  columns: Record<string, (order: SortOrder) => O | O[]>,
  fallback: O | O[],
  tieBreaker: (order: SortOrder) => O
): O[] {
  const make =
    sort && Object.prototype.hasOwnProperty.call(columns, sort.sortBy)
      ? columns[sort.sortBy]
      : undefined;
  if (!sort || !make) return Array.isArray(fallback) ? fallback : [fallback];
  const by = make(sort.sortOrder);
  return [...(Array.isArray(by) ? by : [by]), tieBreaker(sort.sortOrder)];
}
