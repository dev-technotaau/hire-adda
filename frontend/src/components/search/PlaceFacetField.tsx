'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FilterSection } from '@/components/ui/AdvancedFilters';
import type { FacetBucket } from '@/types/api';

/** A place facet's bucket: its key is the place id (backend services/places) */
type PlaceBucket = FacetBucket & { name?: string; label?: string };

/** States shown before "Show all" */
const STATES_SHOWN = 8;

/** "in.maharashtra.pune" is in "in.maharashtra" */
const stateIdOf = (cityId: string) => cityId.split('.').slice(0, 2).join('.');

interface PlaceFacetFieldProps {
  /** States with their counts (facets.topPlaceStates) */
  states: PlaceBucket[];
  /** Cities with their counts (facets.topPlaces) */
  cities: PlaceBucket[];
  /** The picked place's id */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}

/**
 * The sidebar's Location filter (3 Dec 2026, backend services/places): the
 * states the results are in, each with its count, opening to their cities.
 * One "Bengaluru" whatever spellings the jobs or profiles use. Picking a
 * state searches every town in it; picking it again clears it.
 */
export function PlaceFacetField({ states, cities, value, onChange }: PlaceFacetFieldProps) {
  const selectedState = value ? (value.split('.').length > 2 ? stateIdOf(value) : value) : null;
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(selectedState ? [selectedState] : []),
  );
  const [showAll, setShowAll] = useState(false);

  const citiesOf = new Map<string, PlaceBucket[]>();
  for (const city of cities) {
    const state = stateIdOf(city.key);
    citiesOf.set(state, [...(citiesOf.get(state) ?? []), city]);
  }
  const known = new Set(states.map((s) => s.key));
  // Cities whose state isn't among the states counted (abroad, or past the list)
  const others = cities.filter((c) => !known.has(stateIdOf(c.key)));
  const shownStates = showAll ? states : states.slice(0, STATES_SHOWN);

  const toggleOpen = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (bucket: PlaceBucket, nested: boolean) => {
    const active = value === bucket.key;
    return (
      <button
        type="button"
        onClick={() => onChange(active ? undefined : bucket.key)}
        aria-pressed={active}
        className={cn(
          'flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-sm transition-colors',
          nested && 'pl-3',
          active
            ? 'text-primary bg-[var(--primary-light)] font-medium'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
        )}
      >
        <span className="min-w-0 truncate">{bucket.name ?? bucket.label ?? bucket.key}</span>
        <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
          {bucket.count.toLocaleString()}
        </span>
      </button>
    );
  };

  if (states.length === 0 && cities.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">No places to show.</p>;
  }

  return (
    <div className="space-y-0.5">
      {shownStates.map((state) => {
        const inside = citiesOf.get(state.key) ?? [];
        const expanded = open.has(state.key);
        return (
          <div key={state.key}>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => toggleOpen(state.key)}
                disabled={inside.length === 0}
                aria-expanded={inside.length > 0 ? expanded : undefined}
                aria-label={`${expanded ? 'Hide' : 'Show'} places in ${state.name ?? state.key}`}
                className="tap-area flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:invisible"
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
              {row(state, false)}
            </div>
            {expanded && inside.length > 0 && (
              <div className="ml-6 space-y-0.5 border-l border-[var(--border)] pl-1">
                {inside.map((city) => (
                  <div key={city.key} className="flex">
                    {row(city, true)}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {states.length > STATES_SHOWN && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="tap-area text-primary ml-7 text-xs font-medium hover:underline"
        >
          {showAll ? 'Show fewer' : `Show all ${states.length} states`}
        </button>
      )}
      {others.length > 0 && (
        <div className="pt-1">
          <p className="px-2 pb-0.5 text-xs font-medium text-[var(--text-muted)]">Other places</p>
          {others.map((city) => (
            <div key={city.key} className="flex">
              {row(city, false)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The Location filter as a sidebar section (AdvancedFilters `custom`):
 * states opening to their cities, the picked one's label in the active tags.
 */
export function placeFacetSection(
  key: string,
  label: string,
  states: PlaceBucket[] | undefined,
  cities: PlaceBucket[] | undefined,
): FilterSection {
  const all = [...(states ?? []), ...(cities ?? [])];
  return {
    key,
    label,
    type: 'custom',
    options: Object.fromEntries(all.map((b) => [b.key, b.label ?? b.name ?? b.key])),
    collapsible: true,
    defaultOpen: false,
    render: ({ value, onChange }) => (
      <PlaceFacetField
        states={states ?? []}
        cities={cities ?? []}
        value={value}
        onChange={onChange}
      />
    ),
  };
}

/** A place facet's bucket by its id (cities or states), for its label */
export function placeFacetBucket(
  id: string | undefined,
  states: PlaceBucket[] | undefined,
  cities: PlaceBucket[] | undefined,
): PlaceBucket | undefined {
  if (!id) return undefined;
  return [...(states ?? []), ...(cities ?? [])].find((b) => b.key === id);
}
