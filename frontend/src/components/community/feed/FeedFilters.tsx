'use client';

import { useEffect, useId, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import DialogShell from '@/components/ui/DialogShell';
import SearchField from '@/components/ui/SearchField';
import Skeleton from '@/components/ui/Skeleton';
import type { FacetValue, FeedFacets, FeedFilters as Filters } from '@/lib/community/api';
import {
  FILTER_KEYS,
  hasFilter,
  NO_FILTERS,
  without,
  type FilterKey,
} from '@/lib/community/feed-state';
import { cn } from '@/lib/utils';
import { chosenValues, choicesOf, FILTERS } from './filter-names';

/**
 * The feed's filters (docs/community-feed/PLAN.md 5.8): beside the posts on
 * wider screens, and in a drawer on smaller ones. Each only offers choices
 * that match at least one post, with how many.
 */

/** A longer list shows this many first */
const FIRST = 6;
/** A list this long can be searched */
const SEARCHABLE = 12;

const count = (n: number) => n.toLocaleString('en-IN');

function Count({ n }: { n: number }) {
  return (
    <span className="ml-auto shrink-0 pl-2 text-xs text-[var(--text-secondary)] tabular-nums">
      {count(n)}
      <span className="sr-only"> {n === 1 ? 'post' : 'posts'}</span>
    </span>
  );
}

const ROW =
  'flex min-h-11 w-full cursor-pointer items-center rounded-md px-1 text-sm text-[var(--text)] hover:bg-[var(--bg-secondary)] lg:pointer-fine:min-h-8';

function Choice({
  name,
  kind,
  choice,
  chosen,
  onChange,
}: {
  name: string;
  kind: 'many' | 'one' | 'flag';
  choice: Pick<FacetValue, 'label'> & { count?: number };
  chosen: boolean;
  onChange: () => void;
}) {
  const label = (
    <>
      <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
        {choice.label}
      </span>
      {choice.count !== undefined && <Count n={choice.count} />}
    </>
  );
  if (kind === 'one') {
    return (
      <label className={cn(ROW, 'gap-3')}>
        <input
          type="radio"
          name={name}
          checked={chosen}
          onChange={onChange}
          className="accent-primary h-4 w-4 shrink-0"
        />
        {label}
      </label>
    );
  }
  return (
    <Checkbox
      checked={chosen}
      onChange={onChange}
      className="w-full"
      labelClassName={cn(ROW, 'inline-flex [&>*:last-child]:min-w-0 [&>*:last-child]:flex-1')}
      label={<span className="flex w-full items-center">{label}</span>}
    />
  );
}

function FilterGroup({
  filterKey: key,
  filters,
  facets,
  onChange,
}: {
  filterKey: FilterKey;
  filters: Filters;
  facets: FeedFacets | undefined;
  onChange: (next: Filters) => void;
}) {
  const id = useId();
  const { title, kind, any, open: opens } = FILTERS[key];
  const isSet = hasFilter(filters, key);
  const [open, setOpen] = useState(Boolean(opens) || isSet);
  const [all, setAll] = useState(false);
  const [find, setFind] = useState('');

  const choices = choicesOf(key, filters, facets);
  if (choices.length === 0) return null;
  const chosen = new Set(chosenValues(filters, key));

  const searchable = choices.length >= SEARCHABLE;
  const words = find.trim().toLowerCase();
  const matching = words ? choices.filter((c) => c.label.toLowerCase().includes(words)) : choices;
  // What's chosen stays in view, wherever it is in the list
  const first = new Set(matching.slice(0, FIRST));
  const shown =
    all || words || matching.length <= FIRST + 1
      ? matching
      : matching.filter((c) => first.has(c) || chosen.has(c.value));

  const toggle = (value: string) => {
    if (kind === 'flag') onChange({ ...filters, [key]: !isSet });
    else if (kind === 'one') {
      onChange({ ...filters, [key]: key === 'pay' ? Number(value) : value });
    } else if (chosen.has(value)) onChange(without(filters, key, value));
    else onChange({ ...filters, [key]: [...chosen, value] });
  };

  return (
    <div className="border-b border-[var(--border)] py-1 last:border-b-0">
      <h3>
        <button
          type="button"
          id={`${id}-title`}
          aria-expanded={open}
          aria-controls={`${id}-choices`}
          onClick={() => setOpen(!open)}
          className="focus-visible:ring-primary/50 flex min-h-11 w-full items-center gap-2 rounded-md text-left text-sm font-semibold text-[var(--text)] focus-visible:ring-2 focus-visible:outline-none lg:pointer-fine:min-h-10"
        >
          {title}
          {isSet && kind !== 'flag' && (
            <span className="bg-primary rounded-full px-1.5 py-0.5 text-xs leading-none text-white tabular-nums">
              {chosen.size}
              <span className="sr-only"> chosen</span>
            </span>
          )}
          <ChevronDown
            className={cn(
              'ml-auto h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform',
              open && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </button>
      </h3>
      <div
        id={`${id}-choices`}
        role={kind === 'one' ? 'radiogroup' : 'group'}
        aria-labelledby={`${id}-title`}
        hidden={!open}
        className="pb-2"
      >
        {searchable && (
          <SearchField
            leftIcon={<Search className="h-4 w-4" />}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Find one"
            aria-label={`Find a choice in ${title}`}
            wrapperClassName="mb-1"
            className="focus:border-primary focus:ring-primary/20 h-11 w-full rounded-lg border border-[var(--border)] bg-white text-sm text-[var(--text)] focus:ring-2 focus:outline-none lg:pointer-fine:h-9"
          />
        )}
        {kind === 'one' && !words && (
          <Choice
            name={id}
            kind="one"
            choice={{ label: any ?? 'Any' }}
            chosen={!isSet}
            onChange={() => onChange({ ...filters, [key]: NO_FILTERS[key] })}
          />
        )}
        <div className={cn(shown.length > 12 && 'max-h-80 overflow-y-auto overscroll-contain')}>
          {shown.map((choice) => (
            <Choice
              key={choice.value}
              name={id}
              kind={kind}
              choice={choice}
              chosen={chosen.has(choice.value)}
              onChange={() => toggle(choice.value)}
            />
          ))}
        </div>
        {words && matching.length === 0 && (
          <p className="px-1 py-2 text-sm text-[var(--text-secondary)]">Nothing matches.</p>
        )}
        {!words && matching.length > FIRST + 1 && (
          <button
            type="button"
            onClick={() => setAll(!all)}
            className="text-primary focus-visible:ring-primary/50 min-h-11 rounded-sm px-1 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none lg:pointer-fine:min-h-8"
          >
            {all ? 'Show fewer' : `Show all ${matching.length}`}
            <span className="sr-only"> choices in {title}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export default function FeedFilters({
  filters,
  facets,
  onChange,
}: {
  filters: Filters;
  /** Undefined until they've loaded */
  facets: FeedFacets | undefined;
  onChange: (next: Filters) => void;
}) {
  if (!facets) {
    return (
      <div className="space-y-3" role="status">
        <span className="sr-only">Loading the filters</span>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rect" height={72} />
        ))}
      </div>
    );
  }
  return (
    <div>
      {FILTER_KEYS.map((key) => (
        <FilterGroup
          key={key}
          filterKey={key}
          filters={filters}
          facets={facets}
          onChange={onChange}
        />
      ))}
    </div>
  );
}

/** The filters on smaller screens. The posts behind it change as they're chosen. */
export function FilterDrawer({
  filters,
  facets,
  total,
  updating,
  onChange,
  onClear,
  onClose,
}: {
  filters: Filters;
  facets: FeedFacets | undefined;
  /** How many posts match now; null until it's known */
  total: number | null;
  updating: boolean;
  onChange: (next: Filters) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const id = useId();

  // Turned sideways or made wider: the filters are beside the posts there
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)');
    const check = () => {
      if (wide.matches) onClose();
    };
    wide.addEventListener('change', check);
    return () => wide.removeEventListener('change', check);
  }, [onClose]);

  return (
    <DialogShell
      onClose={onClose}
      labelledBy={id}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-stretch sm:justify-end lg:hidden"
    >
      <div className="animate-slide-down flex max-h-[90dvh] w-full flex-col rounded-t-2xl bg-white sm:max-h-none sm:max-w-sm sm:rounded-none">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <h2 id={id} className="text-lg font-semibold text-[var(--text)]">
            Filters
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="focus-visible:ring-primary/50 flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] focus-visible:ring-2 focus-visible:outline-none"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div
          data-lenis-prevent
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2"
        >
          <FeedFilters filters={filters} facets={facets} onChange={onChange} />
        </div>
        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button variant="outline" className="min-h-11 flex-1" onClick={onClear}>
            Clear all
          </Button>
          <Button className="min-h-11 flex-1 whitespace-nowrap" onClick={onClose}>
            <span aria-live="polite">
              {total === null || updating
                ? 'Show posts'
                : `Show ${count(total)} ${total === 1 ? 'post' : 'posts'}`}
            </span>
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}
