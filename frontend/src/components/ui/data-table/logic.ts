import type {
  CellValue,
  ColumnSort,
  ColumnType,
  DataTableColumn,
  FilterOption,
  FilterValue,
} from './types';

/** The filter value that stands for "no value". */
export const BLANK = '__blank__';

export function columnLabel<T>(col: DataTableColumn<T>): string {
  if (col.label) return col.label;
  if (typeof col.header === 'string') return col.header;
  return col.id;
}

export function columnType<T>(col: DataTableColumn<T>): ColumnType {
  return col.type ?? 'text';
}

export function isSortable<T>(col: DataTableColumn<T>, server: boolean): boolean {
  if (col.sortable === false) return false;
  if (server) return Boolean(col.sortKey);
  return col.sortable ?? Boolean(col.value);
}

/** Numbers and dates are most useful biggest / newest first. */
export function startsDescending<T>(col: DataTableColumn<T>): boolean {
  if (col.sortDescFirst !== undefined) return col.sortDescFirst;
  const type = columnType(col);
  return type === 'number' || type === 'date';
}

export function filterKind<T>(col: DataTableColumn<T>): ColumnType | null {
  if (!col.filter || !col.value) return null;
  return col.filter === true ? columnType(col) : col.filter;
}

export function isSearchable<T>(col: DataTableColumn<T>): boolean {
  if (col.searchable === false) return false;
  if (col.searchText) return true;
  if (!col.value) return false;
  if (col.searchable) return true;
  const type = columnType(col);
  return type === 'text' || type === 'enum';
}

export function isBlank(v: CellValue): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

export function toTime(v: CellValue): number | null {
  if (isBlank(v)) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Orders two non-blank values of a column. */
export function compareValues(a: CellValue, b: CellValue, type: ColumnType): number {
  if (type === 'date' || a instanceof Date || b instanceof Date) {
    return (toTime(a) ?? 0) - (toTime(b) ?? 0);
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b);
  if (type === 'number') {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  }
  return collator.compare(String(a), String(b));
}

export interface Indexed<T> {
  row: T;
  /** Position in the data as given: what cells and row keys see. */
  index: number;
}

/** A stable sort. Blank values go last whichever way a column sorts. */
export function sortRows<T>(
  rows: Indexed<T>[],
  sorting: ColumnSort[],
  byId: Map<string, DataTableColumn<T>>,
): Indexed<T>[] {
  const active = sorting
    .map((s) => ({ desc: s.desc, col: byId.get(s.id) }))
    .filter((x): x is { desc: boolean; col: DataTableColumn<T> } => Boolean(x.col?.value));
  if (active.length === 0) return rows;
  const decorated = rows.map((item) => ({
    item,
    values: active.map((x) => x.col.value!(item.row)),
  }));
  decorated.sort((A, B) => {
    for (let k = 0; k < active.length; k += 1) {
      const a = A.values[k];
      const b = B.values[k];
      const aBlank = isBlank(a);
      const bBlank = isBlank(b);
      if (aBlank || bBlank) {
        if (aBlank && bBlank) continue;
        return aBlank ? 1 : -1;
      }
      const c = compareValues(a, b, columnType(active[k].col));
      if (c !== 0) return active[k].desc ? -c : c;
    }
    return A.item.index - B.item.index;
  });
  return decorated.map((d) => d.item);
}

/** The key an enum filter uses for a value. */
export function enumKey(v: CellValue): string {
  if (isBlank(v)) return BLANK;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

/** Local midnight of a `YYYY-MM-DD` date input. */
function dayStart(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

export function isFilterActive(f: FilterValue | undefined): boolean {
  if (!f) return false;
  switch (f.kind) {
    case 'enum':
      return f.values.length > 0;
    case 'text':
      return f.query.trim().length > 0;
    case 'number':
      return f.min !== undefined || f.max !== undefined;
    case 'date':
      return Boolean(f.from || f.to);
    case 'boolean':
      return true;
  }
}

export function matchesFilter(v: CellValue, f: FilterValue): boolean {
  switch (f.kind) {
    case 'enum':
      return f.values.length === 0 || f.values.includes(enumKey(v));
    case 'text': {
      const q = f.query.trim().toLowerCase();
      if (!q) return true;
      return !isBlank(v) && String(v).toLowerCase().includes(q);
    }
    case 'number': {
      if (f.min === undefined && f.max === undefined) return true;
      if (isBlank(v)) return false;
      const n = typeof v === 'number' ? v : Number(v);
      if (Number.isNaN(n)) return false;
      return (f.min === undefined || n >= f.min) && (f.max === undefined || n <= f.max);
    }
    case 'date': {
      const from = f.from ? dayStart(f.from) : null;
      const toStart = f.to ? dayStart(f.to) : null;
      if (from === null && toStart === null) return true;
      const t = toTime(v);
      if (t === null) return false;
      // "To" includes the whole of that day
      const to = toStart === null ? null : toStart + 24 * 60 * 60 * 1000 - 1;
      return (from === null || t >= from) && (to === null || t <= to);
    }
    case 'boolean':
      return Boolean(v) === f.value;
  }
}

export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Everything the search box can match in a row, lower-cased. */
export function searchHaystack<T>(row: T, columns: DataTableColumn<T>[]): string {
  const parts: string[] = [];
  for (const col of columns) {
    if (!isSearchable(col)) continue;
    if (col.value) {
      const v = col.value(row);
      if (!isBlank(v)) {
        const text = v instanceof Date ? v.toISOString() : String(v);
        parts.push(text);
        if (col.formatValue) parts.push(col.formatValue(text));
      }
    }
    const extra = col.searchText?.(row);
    if (extra) parts.push(extra);
  }
  return parts.join('\n').toLowerCase();
}

export function valueLabel<T>(col: DataTableColumn<T>, key: string): string {
  if (key === BLANK) return '(blank)';
  const option = col.filterOptions?.find((o) => o.value === key);
  if (option) return option.label;
  if (col.formatValue) return col.formatValue(key);
  if (key === 'true') return 'Yes';
  if (key === 'false') return 'No';
  return key;
}

/** The choices of an enum filter with how many rows have each. */
export function facetOptions<T>(
  rows: readonly T[],
  col: DataTableColumn<T>,
): Array<FilterOption & { count: number }> {
  const counts = new Map<string, number>();
  if (col.value) {
    for (const row of rows) {
      const key = enumKey(col.value(row));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const listed = (col.filterOptions ?? []).map((o) => ({ ...o, count: counts.get(o.value) ?? 0 }));
  const listedKeys = new Set(listed.map((o) => o.value));
  const rest = [...counts.entries()]
    .filter(([key]) => !listedKeys.has(key))
    .map(([key, count]) => ({ value: key, label: valueLabel(col, key), count }))
    .sort((a, b) => {
      if (a.value === BLANK) return 1;
      if (b.value === BLANK) return -1;
      return collator.compare(a.label, b.label);
    });
  return [...listed, ...rest];
}

/** Column ids in display order: pinned-first, the saved order, then pinned-last. */
export function resolveOrder<T>(columns: DataTableColumn<T>[], saved?: string[]): string[] {
  const start = columns.filter((c) => c.pin === 'start').map((c) => c.id);
  const end = columns.filter((c) => c.pin === 'end').map((c) => c.id);
  const movable = columns.filter((c) => !c.pin).map((c) => c.id);
  if (!saved?.length) return [...start, ...movable, ...end];
  const known = new Set(movable);
  const middle = saved.filter((id, i) => known.has(id) && saved.indexOf(id) === i);
  const placed = new Set(middle);
  // A column added since the order was saved goes after its neighbour
  movable.forEach((id, i) => {
    if (placed.has(id)) return;
    const before = i > 0 ? middle.indexOf(movable[i - 1]) : -1;
    middle.splice(before + 1, 0, id);
    placed.add(id);
  });
  return [...start, ...middle, ...end];
}

export function canHide<T>(col: DataTableColumn<T>): boolean {
  return !col.pin && col.hideable !== false;
}

/**
 * Hidden column ids. Saved choices win; a column the saved layout didn't know
 * about starts as its definition says.
 */
export function resolveHidden<T>(
  columns: DataTableColumn<T>[],
  saved?: { hidden?: string[]; known?: string[] },
): Set<string> {
  const hidden = new Set<string>();
  const savedHidden = new Set(saved?.hidden ?? []);
  const known = saved?.known ? new Set(saved.known) : null;
  for (const col of columns) {
    if (!canHide(col)) continue;
    if (known?.has(col.id)) {
      if (savedHidden.has(col.id)) hidden.add(col.id);
    } else if (col.defaultHidden) {
      hidden.add(col.id);
    }
  }
  return hidden;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** A date and time a spreadsheet reads as one: `YYYY-MM-DD HH:mm`, local time. */
function sheetDateTime(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function csvCell(v: CellValue, type: ColumnType = 'text'): string {
  if (isBlank(v)) return '';
  if (typeof v === 'number') return String(v);
  let text: string;
  if (type === 'date' || v instanceof Date) {
    const t = toTime(v);
    text = t === null ? String(v) : sheetDateTime(t);
  } else if (typeof v === 'boolean') {
    text = v ? 'Yes' : 'No';
  } else {
    text = String(v);
  }
  // A spreadsheet runs text that starts like a formula; keep it as text
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** CSV with a byte-order mark, so Excel reads ₹ and names in any script. */
export function toCsv(header: string[], rows: string[][]): string {
  const lines = [header.map((h) => csvCell(h)).join(','), ...rows.map((r) => r.join(','))];
  return `﻿${lines.join('\r\n')}`;
}

export function todayStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
