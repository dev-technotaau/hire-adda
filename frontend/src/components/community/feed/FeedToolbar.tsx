'use client';

import { LayoutGrid, LayoutList, Rows3, SlidersHorizontal, X } from 'lucide-react';
import Select from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import type { CommunitySort, CommunityView } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { SORT_NAMES, type FilterChip } from './filter-names';

/** Above the posts: how many there are, sorting, the view, and the filters in use (PLAN.md 5.8). */

const VIEWS: Array<{ view: CommunityView; label: string; icon: typeof Rows3 }> = [
  { view: 'full', label: 'Full posts', icon: LayoutList },
  { view: 'compact', label: 'Compact list', icon: Rows3 },
  { view: 'grid', label: 'Grid', icon: LayoutGrid },
];

export function FeedToolbar({
  total,
  filterCount,
  sorts,
  sort,
  view,
  onFilters,
  onSort,
  onView,
}: {
  /** Null until it's known */
  total: number | null;
  filterCount: number;
  sorts: CommunitySort[];
  sort: CommunitySort;
  view: CommunityView;
  /** Opens the filters, on screens where they aren't beside the posts */
  onFilters: () => void;
  onSort: (sort: CommunitySort) => void;
  onView: (view: CommunityView) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p
        aria-live="polite"
        className="mr-auto text-sm text-[var(--text-secondary)] max-[22rem]:basis-full"
      >
        {total !== null && (
          <>
            <strong className="text-[var(--text)] tabular-nums">
              {total.toLocaleString('en-IN')}
            </strong>{' '}
            {total === 1 ? 'post' : 'posts'}
          </>
        )}
      </p>
      <button
        type="button"
        onClick={onFilters}
        aria-haspopup="dialog"
        className="focus-visible:ring-primary/50 inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)] focus-visible:ring-2 focus-visible:outline-none lg:hidden sm:pointer-fine:min-h-10"
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Filters
        {filterCount > 0 && (
          <span className="bg-primary rounded-full px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums">
            {filterCount}
            <span className="sr-only"> set</span>
          </span>
        )}
      </button>
      <div className="w-40 min-w-0 max-[22rem]:flex-1">
        <Select
          placeholder="Sort by"
          clearable={false}
          options={sorts.map((value) => ({ value, label: SORT_NAMES[value] }))}
          value={sort}
          onChange={(value) => onSort(value as CommunitySort)}
        />
      </div>
      <div
        role="group"
        aria-label="View"
        className="flex rounded-lg border border-[var(--border)] bg-white p-0.5"
      >
        {VIEWS.map(({ view: choice, label, icon: Icon }) => (
          <Tooltip key={choice} content={label}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={view === choice}
              onClick={() => onView(choice)}
              className={cn(
                'focus-visible:ring-primary/50 flex h-11 w-11 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:h-9 sm:pointer-fine:w-10',
                view === choice
                  ? 'bg-primary text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

export function FilterChips({
  q,
  chips,
  onClearSearch,
  onRemove,
  onClear,
}: {
  q: string;
  chips: FilterChip[];
  onClearSearch: () => void;
  onRemove: (chip: FilterChip) => void;
  onClear: () => void;
}) {
  if (!q && chips.length === 0) return null;
  const chip = (key: string, text: string, remove: () => void) => (
    <li key={key} className="max-w-full">
      <button
        type="button"
        onClick={remove}
        className="focus-visible:ring-primary/50 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-left text-sm text-blue-950 hover:bg-blue-100 focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-9"
      >
        <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
          {text}
        </span>
        <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="sr-only">Take it off</span>
      </button>
    </li>
  );
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Search and filters in use">
      {q && chip('q', `“${q}”`, onClearSearch)}
      {chips.map((c) => chip(`${c.key}-${c.value}`, c.text, () => onRemove(c)))}
      <li>
        <button
          type="button"
          onClick={onClear}
          className="text-primary focus-visible:ring-primary/50 min-h-11 rounded-sm px-1 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-9"
        >
          Clear all
        </button>
      </li>
    </ul>
  );
}
