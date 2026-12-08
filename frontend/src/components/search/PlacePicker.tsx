'use client';

import { useMemo, useState } from 'react';
import AutoSuggest, {
  type AdditionalSuggestSection,
  type SuggestOption,
} from '@/components/ui/AutoSuggest';
import { usePlaceLabels, usePlaceSuggestions, useSuggestLocations } from '@/hooks/use-search';
import { useSuggest } from '@/hooks/use-suggestions';
import {
  HYBRID_PLACE_ID,
  isHybridText,
  placeEntriesOf,
  placeParamsOf,
  placeSuggestionLines,
  type PlaceEntry,
} from '@/lib/places';
import type { PlaceScope } from '@/types/search';

/** A picked place's value in the box (typed entries are their text) */
const PICKED = 'place:';

interface PlacePickerProps {
  /**
   * Which search the box is for: its suggestions count jobs, candidates or
   * companies there. "vendors" counts nothing and sends names, not ids
   * (the vendor searches match names).
   */
  scope: PlaceScope | 'vendors';
  /** The search's `location`: every entry, "|"-separated */
  location?: string;
  /** The search's `place`: the picked entries' ids, aligned with `location` */
  place?: string;
  /** The entries changed: the search's new `location` and `place` (either may go) */
  onChange: (next: { location?: string; place?: string }) => void;
  /**
   * "Hybrid" typed or picked: the hybrid work mode, which this search's Work
   * mode filter should take. Without it, "Hybrid" stays an entry like any.
   */
  onHybrid?: () => void;
  /** Most places at once */
  maxPlaces?: number;
  /** Picked places sent by name only (searches that read names, not ids) */
  namesOnly?: boolean;
  placeholder?: string;
  label?: string;
  id?: string;
  inputSize?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Shown on focus with nothing typed: recent and popular places */
  focusSections?: AdditionalSuggestSection[];
}

/**
 * The location box of every search (3 Dec 2026, backend services/places)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Suggests places of every kind as people type, each saying what it is and
 * how much it holds: "Maharashtra · State · 12,340", "Pune District",
 * "Pune, Maharashtra", "Delhi NCR", "India · Anywhere in India", "Remote",
 * pincodes and post-office areas, typos forgiven. A place that searches its
 * district says so ("Tehsil in … · 18 jobs in Sri Ganganagar District"); a
 * town's own post offices and tehsil come as the town. Several places at once, as
 * chips. Below them, as the boxes always offered: the jobs' places as
 * written ("As written") and the Places list admins approve ("Suggestions",
 * unchanged); on focus the recent and popular ones. Anything typed and
 * searched as it is still works: the server reads it ("Pune Maharashtra",
 * "near Pune", "Pune or Mumbai").
 */
export default function PlacePicker({
  scope,
  location,
  place,
  onChange,
  onHybrid,
  maxPlaces = 10,
  namesOnly = false,
  placeholder = 'City, state, pincode or remote',
  label,
  id,
  inputSize = 'md',
  className,
  focusSections,
}: PlacePickerProps) {
  const [query, setQuery] = useState('');
  const entries = useMemo(() => placeEntriesOf(location, place), [location, place]);

  // Names for picks a link named by id only
  const unnamed = useMemo(
    () => (location ? [] : entries.filter((e) => e.id).map((e) => e.id as string)),
    [entries, location],
  );
  const { data: labelData } = usePlaceLabels(unnamed);
  const labelOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of labelData?.data?.places ?? []) map.set(p.id, p.label);
    return map;
  }, [labelData]);

  const countScope: PlaceScope = scope === 'vendors' ? 'any' : scope;
  const { data: placeData, isFetching: loadingPlaces } = usePlaceSuggestions(query, countScope);
  // The places as written in jobs, and the Places list staff keep (the
  // server's suggestions, unchanged): offered as the boxes always did
  const { data: writtenJobs } = useSuggestLocations(scope === 'jobs' ? query : '');
  const { suggestions: writtenList, isLoading: loadingList } = useSuggest({
    category: 'location',
    query,
    limit: 8,
    minChars: 2,
  });

  const placeOptions: SuggestOption[] = useMemo(
    () =>
      (placeData?.data?.suggestions ?? []).map((s) => ({
        value: `${PICKED}${s.id}`,
        label: s.label,
        // A place that searches its district says so (lib/places)
        ...placeSuggestionLines(s, countScope),
      })),
    [placeData, countScope],
  );

  // Chips keep their labels whatever the suggestions show now
  const selected = useMemo(
    () => entries.map((e) => (e.id ? `${PICKED}${e.id}` : e.label)),
    [entries],
  );
  const selectedOptions: SuggestOption[] = useMemo(
    () =>
      entries.map((e) =>
        e.id
          ? { value: `${PICKED}${e.id}`, label: labelOf.get(e.id) ?? e.label }
          : { value: e.label, label: e.label },
      ),
    [entries, labelOf],
  );
  const suggestions = useMemo(() => {
    const seen = new Set(placeOptions.map((o) => o.value));
    return [...placeOptions, ...selectedOptions.filter((o) => !seen.has(o.value))];
  }, [placeOptions, selectedOptions]);

  const writtenSection: AdditionalSuggestSection[] = useMemo(() => {
    const shown = new Set(placeOptions.map((o) => o.label.toLowerCase()));
    const fresh = <T extends { label: string }>(options: T[]) =>
      options.filter((o) => {
        const key = o.label.toLowerCase();
        if (shown.has(key)) return false;
        shown.add(key);
        return true;
      });
    const sections: AdditionalSuggestSection[] = [];
    // The jobs' places as their posters wrote them, with how many each has
    const written = fresh(
      scope === 'jobs'
        ? (writtenJobs?.data?.suggestions ?? []).map((s) => ({
            value: s.text,
            label: s.text,
            count: s.count,
          }))
        : [],
    ).slice(0, 6);
    if (written.length > 0) sections.push({ label: 'As written', options: written });
    // The Places list (approved in Super Admin → Suggestions)
    const listed = fresh(writtenList.map((text) => ({ value: text, label: text }))).slice(0, 6);
    if (listed.length > 0 || (loadingList && query.length >= 2)) {
      sections.push({ label: 'Suggestions', options: listed, isLoading: loadingList });
    }
    return sections;
  }, [scope, writtenJobs, writtenList, loadingList, query, placeOptions]);

  const handleChange = (value: string | string[]) => {
    const values = Array.isArray(value) ? value : value ? [value] : [];
    const known = new Map(suggestions.map((o) => [o.value, o.label]));
    const next: PlaceEntry[] = [];
    let hybrid = false;
    for (const v of values) {
      if (v.startsWith(PICKED)) {
        const placeId = v.slice(PICKED.length);
        if (placeId === HYBRID_PLACE_ID) {
          hybrid = true;
          continue;
        }
        const shown = known.get(v) ?? entries.find((e) => e.id === placeId)?.label ?? placeId;
        next.push(namesOnly ? { label: shown } : { id: placeId, label: shown });
      } else if (isHybridText(v)) {
        hybrid = true;
      } else if (v.trim()) {
        next.push({ label: v.trim() });
      }
    }
    if (hybrid && onHybrid) onHybrid();
    else if (hybrid) next.push({ label: 'Hybrid' });
    onChange(placeParamsOf(next.slice(0, maxPlaces)));
  };

  return (
    <AutoSuggest
      id={id}
      label={label}
      placeholder={placeholder}
      multiple
      value={selected}
      onChange={handleChange}
      suggestions={suggestions}
      serverMatched
      isLoading={loadingPlaces && placeOptions.length === 0}
      onInputChange={setQuery}
      allowCreate
      // A pick closes the list: another place is a click on the box away (8 Dec 2026)
      closeOnSelect
      createLabel={(q) => `Search "${q}" as written`}
      // "Pune, Maharashtra" is one place: commas don't split an entry
      separators="none"
      // (`maxPlaces` is kept by handleChange: the box's own cap adds a counter line)
      minChars={1}
      inputSize={inputSize}
      className={className}
      additionalSections={writtenSection}
      focusSections={focusSections}
      itemNoun="place"
    />
  );
}
