'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, LayoutList, Search, SlidersHorizontal, Table2, X } from 'lucide-react';
import { buttonVariants } from '@/components/ui/Button';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import SearchField from '@/components/ui/SearchField';
import Select, { type SelectOption } from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { shortDate } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { ListOptions, PostStatus } from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';
import { dateName } from './columns';
import { hasBeenLive, readSort, sortOptions, sortValue } from './sorting';
import type { ChosenFilters, ListView, PostListState } from './use-post-list';

/**
 * A list's search, filters, sorting and view (docs/community-feed/PLAN.md
 * 6.5). Filters only offer what the list's posts have, with how many.
 */

type Key = Exclude<keyof ChosenFilters, 'from' | 'to'>;

interface Filter {
  key: Key;
  name: string;
  /** "Any" for this filter */
  any: string;
  options: SelectOption[];
}

const yesNo = (yes: string, no: string): SelectOption[] => [
  { value: 'yes', label: yes },
  { value: 'no', label: no },
];

const FROM_POSTS: Array<{ key: Key; name: string; any: string; from: keyof ListOptions }> = [
  { key: 'publisher', name: 'Publisher', any: 'Any publisher', from: 'publishers' },
  { key: 'author', name: 'Written by', any: 'Anyone', from: 'authors' },
  { key: 'label', name: 'Label', any: 'Any label', from: 'labels' },
  { key: 'place', name: 'Place', any: 'Anywhere', from: 'places' },
  { key: 'source', name: 'Source', any: 'Any source', from: 'sources' },
  { key: 'batch', name: 'Bulk Post batch', any: 'Any batch, or none', from: 'batches' },
];

function filtersFor(
  status: PostStatus,
  found: ListOptions | undefined,
  chosen: ChosenFilters,
): Filter[] {
  const filters: Filter[] = [
    {
      key: 'type',
      name: 'Type',
      any: 'Both types',
      options: [
        { value: 'REQUIREMENT', label: 'Requirements' },
        { value: 'SOCIAL', label: 'Social posts' },
      ],
    },
  ];
  for (const { key, name, any, from } of FROM_POSTS) {
    const options = (found?.[from] ?? []).map((o) => ({
      value: o.value,
      label: `${o.label} (${o.count.toLocaleString('en-IN')})`,
    }));
    // One in the address that no post here has (any more) can still be taken off
    const now = chosen[key];
    if (now && !options.some((o) => o.value === now)) {
      const hidden = key === 'author' || key === 'batch';
      options.push({ value: now, label: hidden ? 'Not in this list' : `${now} (0)` });
    }
    if (options.length > 0) filters.push({ key, name, any, options });
  }
  filters.push({
    key: 'media',
    name: 'Photos and videos',
    any: 'With or without',
    options: yesNo('With photos or videos', 'Without photos or videos'),
  });
  if (hasBeenLive(status)) {
    filters.push({
      key: 'open',
      name: 'Open or closed',
      any: 'Open and closed',
      options: yesNo('Open', 'Closed'),
    });
  }
  if (status === 'PUBLISHED') {
    filters.push({
      key: 'pinned',
      name: 'Pinned',
      any: 'Pinned or not',
      options: yesNo('Pinned', 'Not pinned'),
    });
  }
  if (hasBeenLive(status)) {
    filters.push({
      key: 'reported',
      name: 'Reports',
      any: 'Reported or not',
      options: yesNo('With open reports', 'Without open reports'),
    });
  }
  if (status === 'SCHEDULED') {
    filters.push({
      key: 'problem',
      name: 'Failed or missed',
      any: 'All scheduled posts',
      options: yesNo('Failed or missed', 'Still waiting'),
    });
  }
  return filters;
}

const VIEWS: Array<{ view: ListView; label: string; icon: typeof Table2 }> = [
  { view: 'cards', label: 'Show as cards', icon: LayoutList },
  { view: 'table', label: 'Show as a table', icon: Table2 },
];

export default function ListControls({
  list,
  onChange,
  views = true,
}: {
  list: PostListState;
  /** The list now shows other posts */
  onChange: () => void;
  views?: boolean;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const { status, filters, changeFilters } = list;
  const options = useQuery({
    queryKey: [...COMMUNITY_KEYS.options, status],
    queryFn: () => communityAdmin.options(status),
    staleTime: 30_000,
  });
  const all = filtersFor(status, options.data, filters);
  const date = dateName(status);
  const sort = sortValue(list.sort, status);

  const set = (patch: ChosenFilters) => {
    changeFilters(patch);
    onChange();
  };

  const chips: Array<{ key: string; text: string; remove: () => void }> = [];
  for (const { key, name, options: choices } of all) {
    const value = filters[key];
    if (!value) continue;
    const label = choices.find((o) => o.value === value)?.label ?? value;
    chips.push({
      key,
      text: `${name}: ${label.replace(/ \([\d,]+\)$/, '')}`,
      remove: () => set({ [key]: undefined }),
    });
  }
  if (filters.from || filters.to) {
    const days =
      filters.from && filters.to
        ? `${shortDate(filters.from)} to ${shortDate(filters.to)}`
        : filters.from
          ? `from ${shortDate(filters.from)}`
          : `until ${shortDate(filters.to as string)}`;
    chips.push({
      key: 'dates',
      text: `${date}: ${days}`,
      remove: () => set({ from: undefined, to: undefined }),
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          leftIcon={<Search className="h-4 w-4" />}
          placeholder="Words, CF number, phone or email"
          aria-label="Search these posts by words, post number, phone or email"
          value={list.search}
          onChange={(e) => {
            list.setSearch(e.target.value);
            onChange();
          }}
          wrapperClassName="min-w-0 flex-1 basis-64"
          className="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border border-[var(--border)] bg-white text-sm text-[var(--text)] focus:ring-2 focus:outline-none"
        />
        <div className="w-full min-w-0 sm:w-56">
          <Select
            placeholder="Sort by"
            clearable={false}
            options={sortOptions(status, sort)}
            value={sort}
            onChange={(value) => list.setSort(readSort(value))}
          />
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
          className={cn(buttonVariants({ variant: 'outline' }), 'bg-white')}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          Filters
          {list.chosen > 0 && (
            <span className="bg-primary rounded-full px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums">
              {list.chosen}
              <span className="sr-only"> set</span>
            </span>
          )}
          <ChevronDown
            className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
        {views && (
          <div
            role="group"
            aria-label="View"
            className="flex rounded-lg border border-[var(--border)] bg-white p-0.5"
          >
            {VIEWS.map(({ view, label, icon: Icon }) => (
              <Tooltip key={view} content={label}>
                <button
                  type="button"
                  aria-label={label}
                  aria-pressed={list.view === view}
                  onClick={() => list.setView(view)}
                  className={cn(
                    'focus-visible:ring-primary/50 flex h-9 w-10 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none',
                    list.view === view
                      ? 'bg-primary text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            ))}
          </div>
        )}
      </div>

      <div
        id={panelId}
        hidden={!open}
        className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {all.map(({ key, name, any, options: choices }) => (
            <Select
              key={key}
              label={name}
              placeholder={any}
              searchable={choices.length > 8}
              options={choices}
              value={filters[key] ?? ''}
              onChange={(value) => set({ [key]: value || undefined })}
            />
          ))}
        </div>
        <DateRangeFilter
          label={date}
          fromLabel={`${date} from`}
          toLabel={`${date} until`}
          from={filters.from ?? ''}
          to={filters.to ?? ''}
          onFromChange={(day) => set({ from: day || undefined })}
          onToChange={(day) => set({ to: day || undefined })}
          inputSize="md"
        />
      </div>

      {chips.length > 0 && (
        <ul className="flex flex-wrap items-center gap-2" aria-label="Filters in use">
          {chips.map(({ key, text, remove }) => (
            <li key={key} className="max-w-full">
              <button
                type="button"
                onClick={remove}
                className="focus-visible:ring-primary/50 inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-left text-sm text-blue-950 hover:bg-blue-100 focus-visible:ring-2 focus-visible:outline-none"
              >
                <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
                  {text}
                </span>
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">Remove this filter</span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => {
                list.clear();
                onChange();
              }}
              className="text-primary focus-visible:ring-primary/50 min-h-9 rounded-sm px-1 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              Clear all
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
