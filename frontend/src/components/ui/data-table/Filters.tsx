'use client';

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { columnLabel, facetOptions, filterKind, isFilterActive, valueLabel } from './logic';
import type { DataTableColumn, FilterState, FilterValue } from './types';
import SearchField from '@/components/ui/SearchField';
import DatePicker from '@/components/ui/DatePicker';

/** A 'yyyy-MM-dd' filter bound as the local day it names, for the other field's limit. */
function asDay(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const inputClass =
  'h-8 w-full min-w-0 rounded-md border border-[var(--border)] bg-white px-2 text-sm text-[var(--text)] focus:border-primary focus:outline-none';

function readNumber(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isNaN(n) ? undefined : n;
}

function EnumFilter<T>({
  col,
  rows,
  value,
  onChange,
}: {
  col: DataTableColumn<T>;
  rows: readonly T[];
  value: string[];
  onChange: (values: string[]) => void;
}) {
  const [find, setFind] = useState('');
  const options = useMemo(() => facetOptions(rows, col), [rows, col]);
  const needle = find.trim().toLowerCase();
  const listed = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;
  const label = columnLabel(col);

  return (
    <div className="space-y-1.5">
      {options.length > 8 && (
        <input
          type="search"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={`Find a ${label.toLowerCase()}…`}
          aria-label={`Find a ${label} value`}
          className={inputClass}
        />
      )}
      <ul className="max-h-40 space-y-0.5 overflow-y-auto">
        {listed.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-[var(--bg-secondary)]">
              <input
                type="checkbox"
                checked={value.includes(o.value)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value),
                  )
                }
                className="accent-primary h-4 w-4 shrink-0"
              />
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">{o.count}</span>
            </label>
          </li>
        ))}
        {listed.length === 0 && (
          <li className="px-1 py-1 text-xs text-[var(--text-muted)]">No matching values.</li>
        )}
      </ul>
    </div>
  );
}

/** The filters menu body: one control per filterable column. */
export function FiltersPanel<T>({
  columns,
  rows,
  filters,
  onChange,
  onClear,
}: {
  columns: DataTableColumn<T>[];
  /** Every row (the counts beside enum values are over all of them). */
  rows: readonly T[];
  filters: FilterState;
  onChange: (columnId: string, value: FilterValue | undefined) => void;
  onClear: () => void;
}) {
  const anyActive = Object.values(filters).some(isFilterActive);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          Filters
        </p>
        {anyActive && (
          <button
            type="button"
            onClick={onClear}
            className="text-primary text-xs font-medium hover:underline"
          >
            Clear all
          </button>
        )}
      </div>
      {columns.map((col) => {
        const kind = filterKind(col);
        if (!kind) return null;
        const f = filters[col.id];
        const label = columnLabel(col);
        return (
          <fieldset key={col.id} className="space-y-1.5">
            <legend className="mb-1 flex w-full items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
              <span>{label}</span>
              {isFilterActive(f) && (
                <button
                  type="button"
                  onClick={() => onChange(col.id, undefined)}
                  className="text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Clear
                </button>
              )}
            </legend>
            {kind === 'enum' ? (
              <EnumFilter
                col={col}
                rows={rows}
                value={f?.kind === 'enum' ? f.values : []}
                onChange={(values) => onChange(col.id, { kind: 'enum', values })}
              />
            ) : kind === 'text' ? (
              <SearchField
                value={f?.kind === 'text' ? f.query : ''}
                onChange={(e) => onChange(col.id, { kind: 'text', query: e.target.value })}
                placeholder="Contains…"
                aria-label={`${label} contains`}
                className={inputClass}
              />
            ) : kind === 'number' ? (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  value={f?.kind === 'number' && f.min !== undefined ? f.min : ''}
                  onChange={(e) =>
                    onChange(col.id, {
                      kind: 'number',
                      min: readNumber(e.target.value),
                      max: f?.kind === 'number' ? f.max : undefined,
                    })
                  }
                  placeholder="Min"
                  aria-label={`${label} at least`}
                  className={inputClass}
                />
                <span className="text-[var(--text-muted)]">–</span>
                <input
                  type="number"
                  inputMode="decimal"
                  value={f?.kind === 'number' && f.max !== undefined ? f.max : ''}
                  onChange={(e) =>
                    onChange(col.id, {
                      kind: 'number',
                      min: f?.kind === 'number' ? f.min : undefined,
                      max: readNumber(e.target.value),
                    })
                  }
                  placeholder="Max"
                  aria-label={`${label} at most`}
                  className={inputClass}
                />
              </div>
            ) : kind === 'date' ? (
              // The site's date picker (its calendar is a floating layer the
              // toolbar popover lets clicks through to)
              <div className="flex items-center gap-2">
                <DatePicker
                  value={f?.kind === 'date' ? (f.from ?? '') : ''}
                  maxDate={asDay(f?.kind === 'date' ? f.to : undefined)}
                  onChange={(v) =>
                    onChange(col.id, {
                      kind: 'date',
                      from: v || undefined,
                      to: f?.kind === 'date' ? f.to : undefined,
                    })
                  }
                  clearable
                  ariaLabel={`${label} from`}
                  placeholder="From"
                  inputSize="sm"
                  containerClassName="min-w-0 flex-1"
                />
                <span className="text-[var(--text-muted)]">–</span>
                <DatePicker
                  value={f?.kind === 'date' ? (f.to ?? '') : ''}
                  minDate={asDay(f?.kind === 'date' ? f.from : undefined)}
                  onChange={(v) =>
                    onChange(col.id, {
                      kind: 'date',
                      from: f?.kind === 'date' ? f.from : undefined,
                      to: v || undefined,
                    })
                  }
                  clearable
                  ariaLabel={`${label} to`}
                  placeholder="To"
                  inputSize="sm"
                  containerClassName="min-w-0 flex-1"
                />
              </div>
            ) : (
              <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
                {(
                  [
                    ['Any', undefined],
                    ['Yes', true],
                    ['No', false],
                  ] as const
                ).map(([text, v]) => {
                  const on =
                    v === undefined
                      ? f?.kind !== 'boolean'
                      : f?.kind === 'boolean' && f.value === v;
                  return (
                    <button
                      key={text}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        onChange(
                          col.id,
                          v === undefined ? undefined : { kind: 'boolean', value: v },
                        )
                      }
                      className={cn(
                        'rounded px-3 py-1 text-xs font-medium',
                        on
                          ? 'bg-primary text-white'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                      )}
                    >
                      {text}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

const dayFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function day(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? dayFormat.format(new Date(y, m - 1, d)) : iso;
}

function summary<T>(col: DataTableColumn<T>, f: FilterValue): string {
  const label = columnLabel(col);
  switch (f.kind) {
    case 'enum': {
      const names = f.values.map((v) => valueLabel(col, v));
      return `${label}: ${names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ')}`;
    }
    case 'text':
      return `${label} contains “${f.query.trim()}”`;
    case 'number':
      if (f.min !== undefined && f.max !== undefined) return `${label}: ${f.min}–${f.max}`;
      return f.min !== undefined ? `${label} ≥ ${f.min}` : `${label} ≤ ${f.max}`;
    case 'date':
      if (f.from && f.to) return `${label}: ${day(f.from)} – ${day(f.to)}`;
      return f.from ? `${label} from ${day(f.from)}` : `${label} until ${day(f.to ?? '')}`;
    case 'boolean':
      return `${label}: ${f.value ? 'Yes' : 'No'}`;
  }
}

/** The filters in force, each removable, under the toolbar. */
export function FilterChips<T>({
  columns,
  filters,
  onRemove,
  onClear,
}: {
  columns: DataTableColumn<T>[];
  filters: FilterState;
  onRemove: (columnId: string) => void;
  onClear: () => void;
}) {
  const active = columns.filter((c) => isFilterActive(filters[c.id]));
  if (active.length === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5">
      {active.map((col) => {
        const text = summary(col, filters[col.id]);
        return (
          <span
            key={col.id}
            className="border-primary/30 bg-primary/5 inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-xs text-[var(--text)]"
          >
            <span className="truncate">{text}</span>
            <button
              type="button"
              onClick={() => onRemove(col.id)}
              aria-label={`Remove filter: ${text}`}
              className="tap-area rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text)]"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </span>
        );
      })}
      {active.length > 1 && (
        <button
          type="button"
          onClick={onClear}
          className="text-primary px-1 text-xs font-medium hover:underline"
        >
          Clear all
        </button>
      )}
    </div>
  );
}
