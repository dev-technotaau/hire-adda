'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Building,
  CalendarClock,
  Footprints,
  GraduationCap,
  House,
  Newspaper,
  Search,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import PlacePicker from '@/components/search/PlacePicker';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import type { FeedFacets, FeedFilters, FeedSummary } from '@/lib/community/api';
import { feedNumbers } from '@/lib/community/feed-numbers';
import { without, type FilterKey } from '@/lib/community/feed-state';
import { placeEntriesOf } from '@/lib/places';
import { cn } from '@/lib/utils';
import { chosenValues } from './filter-names';

/**
 * Above the posts (docs/community-feed/PLAN.md 5.3): a search by words and
 * place, the usual filters in one tap, and the feed's real numbers.
 */

/** The places searched for, as the place box holds them ("|"-separated) */
const placesOf = (filters: FeedFilters): string => filters.place.join('|');

function SearchForm({
  filters,
  facets,
  onApply,
}: {
  filters: FeedFilters;
  facets: FeedFacets | undefined;
  onApply: (next: FeedFilters) => void;
}) {
  const now = { q: filters.q, place: placesOf(filters) };
  const [typed, setTyped] = useState(now);
  // Changed somewhere else: Back, a chip or a filter
  const [seen, setSeen] = useState(now);
  if (seen.q !== now.q || seen.place !== now.place) {
    setSeen(now);
    setTyped(now);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onApply({
      ...filters,
      q: typed.q.trim(),
      // Each place in the box (backend services/places reads them all:
      // "Maharashtra" any town in it, "Pune District" its towns)
      place: placeEntriesOf(typed.place, null).map((entry) => entry.label),
    });
  };

  // On opening the box: the places the posts are in, with how many each has
  const inPosts = useMemo(
    () =>
      (facets?.place ?? []).length > 0
        ? [
            {
              label: 'In posts',
              options: (facets?.place ?? [])
                .slice(0, 8)
                .map((p) => ({ label: p.label, value: p.label, count: p.count })),
            },
          ]
        : [],
    [facets],
  );

  return (
    <form
      role="search"
      aria-label="Community Feed"
      onSubmit={submit}
      className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_auto]"
    >
      <div className="col-span-2 min-w-0 md:col-span-1">
        <Input
          type="search"
          enterKeyHint="search"
          inputSize="lg"
          aria-label="Role, company, skill, hashtag or post number"
          placeholder="Role, company, skill or CF number"
          maxLength={200}
          leftIcon={<Search className="h-5 w-5" />}
          value={typed.q}
          onChange={(e) => setTyped({ ...typed, q: e.target.value })}
        />
      </div>
      <div className="min-w-0">
        {/* The place search's box (backend services/places): states,
            districts, cities, pincodes, typos; several places at once */}
        <PlacePicker
          scope="any"
          namesOnly
          inputSize="lg"
          placeholder="City, state or remote"
          location={typed.place}
          onChange={(next) => setTyped((t) => ({ ...t, place: next.location ?? '' }))}
          focusSections={inPosts}
        />
      </div>
      <Button
        type="submit"
        size="lg"
        className="max-[24rem]:px-4"
        leftIcon={<Search className="h-5 w-5" aria-hidden="true" />}
      >
        <span className="max-[24rem]:sr-only">Search</span>
      </Button>
    </form>
  );
}

interface Pick {
  label: string;
  icon: LucideIcon;
  key: FilterKey;
  value: string;
}

/** The usual filters. One with nothing to show is left out, unless it's on. */
function quickPicks(filters: FeedFilters, facets: FeedFacets | undefined): Pick[] {
  const urgent = facets?.label.find((l) => l.value.toLowerCase() === 'urgent')?.value ?? 'Urgent';
  const picks: Pick[] = [
    { label: 'Walk-ins', icon: Footprints, key: 'walkIn', value: 'any' },
    { label: 'Freshers', icon: GraduationCap, key: 'experience', value: 'FRESHER' },
    { label: 'Work from home', icon: House, key: 'workMode', value: 'REMOTE' },
    { label: 'Urgent', icon: Zap, key: 'label', value: urgent },
    { label: 'Posted today', icon: CalendarClock, key: 'posted', value: 'today' },
  ];
  return picks.filter(
    ({ key, value }) =>
      chosenValues(filters, key).includes(value) ||
      facets?.[key].some((choice) => choice.value === value && choice.count > 0),
  );
}

const NUMBER_ICONS = {
  postsThisWeek: Newspaper,
  openRoles: Briefcase,
  cities: Building,
} as const satisfies Record<ReturnType<typeof feedNumbers>[number]['key'], LucideIcon>;

export default function FeedSearch({
  summary,
  filters,
  facets,
  onApply,
}: {
  summary: FeedSummary | null;
  filters: FeedFilters;
  facets: FeedFacets | undefined;
  onApply: (next: FeedFilters) => void;
}) {
  const numbers = feedNumbers(summary);
  const picks = quickPicks(filters, facets);

  const toggle = ({ key, value }: Pick) => {
    const on = chosenValues(filters, key).includes(value);
    if (on) onApply(without(filters, key, value));
    else {
      const current = filters[key];
      onApply({ ...filters, [key]: Array.isArray(current) ? [...current, value] : value });
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-white p-3 shadow-sm sm:p-4">
      <SearchForm filters={filters} facets={facets} onApply={onApply} />

      {(picks.length > 0 || numbers.length > 0) && (
        <div className="mt-3 flex flex-col gap-x-6 gap-y-3 sm:mt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          {picks.length > 0 && (
            // On phones, one row that scrolls to the panel's edges
            <div
              role="group"
              aria-label="Quick filters"
              className="scrollbar-hide -mx-3 flex gap-2 overflow-x-auto px-3 py-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:p-0"
            >
              {picks.map((pick) => {
                const on = chosenValues(filters, pick.key).includes(pick.value);
                return (
                  <button
                    key={pick.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(pick)}
                    className={cn(
                      'focus-visible:ring-primary/50 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-9',
                      on
                        ? 'border-primary bg-primary text-white'
                        : 'hover:border-primary hover:text-primary border-[var(--border)] bg-white text-[var(--text)]',
                    )}
                  >
                    <pick.icon
                      className={cn('h-4 w-4 shrink-0', !on && 'text-primary')}
                      aria-hidden="true"
                    />
                    {pick.label}
                  </button>
                );
              })}
            </div>
          )}

          {numbers.length > 0 && (
            <dl className="flex divide-x divide-[var(--border)]">
              {numbers.map(({ key, value, label }) => {
                const Icon = NUMBER_ICONS[key];
                return (
                  <div
                    key={key}
                    className="flex flex-1 items-center justify-center gap-2.5 px-2 first:pl-0 last:pr-0 sm:flex-none sm:px-4"
                  >
                    <span
                      aria-hidden="true"
                      className="bg-primary-50 text-primary hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:flex"
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <div className="flex flex-col-reverse text-center sm:text-left">
                      <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
                      <dd className="text-base leading-tight font-bold text-[var(--text)] tabular-nums">
                        {value.toLocaleString('en-IN')}
                      </dd>
                    </div>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
