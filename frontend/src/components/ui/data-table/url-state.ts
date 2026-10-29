import type { UrlPatch } from '@/hooks/use-url-state';
import { filterKind } from './logic';
import type { ColumnSort, ColumnType, DataTableColumn, FilterState, FilterValue } from './types';

/**
 * How a client table's search, filters, sort and page sit in the page address.
 * Every key starts with the table's id, so two tables on one page (or two tabs
 * of tables) keep their own:
 *
 *   ?<id>.q=acme             search
 *   ?<id>.sort=name,-date    sort (a leading "-" is descending; empty = none)
 *   ?<id>.page=3             page
 *   ?<id>.f.<column>=…       a filter: enum values repeat the key, a number
 *                            or date range is "from..to", text is as typed
 *
 * Reading is defensive: unknown columns and values that do not parse are
 * dropped, so an edited or stale link can only fall back to defaults.
 */

export function sortParam(sort: readonly ColumnSort[]): string {
  return sort.map((s) => `${s.desc ? '-' : ''}${s.id}`).join(',');
}

/** The sort in the address: `fallback` when absent or unusable, none when empty. */
export function readSort(
  raw: string | null,
  fallback: ColumnSort[],
  sortable: (columnId: string) => boolean,
): ColumnSort[] {
  if (raw === null) return fallback;
  if (raw === '') return [];
  const sort: ColumnSort[] = [];
  for (const part of raw.split(',')) {
    const desc = part.startsWith('-');
    const id = desc ? part.slice(1) : part;
    if (sortable(id) && !sort.some((s) => s.id === id)) sort.push({ id, desc });
  }
  return sort.length > 0 ? sort : fallback;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function toNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** A filter as its address value; one that narrows nothing yet is not written. */
function filterParam(f: FilterValue): string | string[] | null {
  switch (f.kind) {
    case 'enum':
      return f.values.length > 0 ? f.values : null;
    case 'text':
      return f.query.trim() ? f.query : null;
    case 'number':
      return f.min === undefined && f.max === undefined ? null : `${f.min ?? ''}..${f.max ?? ''}`;
    case 'date':
      return f.from || f.to ? `${f.from ?? ''}..${f.to ?? ''}` : null;
    case 'boolean':
      return String(f.value);
  }
}

function parseFilter(kind: ColumnType, raw: string, all: string[]): FilterValue | null {
  switch (kind) {
    case 'enum': {
      const values = all.filter(Boolean);
      return values.length > 0 ? { kind: 'enum', values } : null;
    }
    case 'text':
      return raw.trim() ? { kind: 'text', query: raw } : null;
    case 'number': {
      const [lo, hi] = raw.split('..');
      const min = toNumber(lo);
      const max = toNumber(hi);
      return min === undefined && max === undefined ? null : { kind: 'number', min, max };
    }
    case 'date': {
      const [lo, hi] = raw.split('..');
      const from = lo && DAY.test(lo) ? lo : undefined;
      const to = hi && DAY.test(hi) ? hi : undefined;
      return from || to ? { kind: 'date', from, to } : null;
    }
    case 'boolean':
      return raw === 'true' || raw === 'false' ? { kind: 'boolean', value: raw === 'true' } : null;
  }
}

export function writeFilters(prefix: string, filters: FilterState): UrlPatch {
  const patch: Record<string, string | string[]> = {};
  for (const [columnId, f] of Object.entries(filters)) {
    const value = filterParam(f);
    if (value !== null) patch[prefix + columnId] = value;
  }
  return patch;
}

export function readFilters<T>(
  params: URLSearchParams,
  prefix: string,
  columns: DataTableColumn<T>[],
): FilterState {
  const filters: FilterState = {};
  for (const col of columns) {
    const kind = filterKind(col);
    const key = prefix + col.id;
    if (!kind || !params.has(key)) continue;
    const f = parseFilter(kind, params.get(key) ?? '', params.getAll(key));
    if (f) filters[col.id] = f;
  }
  return filters;
}
