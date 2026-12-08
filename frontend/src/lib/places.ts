/**
 * A location box's entries in a search's address (backend services/places)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * `location` holds every entry, "|"-separated, as shown ("Pune, Maharashtra",
 * or what was typed); `place` the picked ones' place ids in the same order,
 * "" for an entry typed rather than picked. Old links with `location` alone
 * still work: the server reads each entry as typed text.
 *
 *   ?location=Pune, Maharashtra|wakad&place=in.maharashtra.pune|
 */

import type { PlaceScope, PlaceSuggestion } from '@/types/search';

export interface PlaceEntry {
  /** The place's id, when picked from the suggestions */
  id?: string;
  /** As shown: the place's label, or the text typed */
  label: string;
}

/** "18 jobs", "1 candidate", "3 companies": what a location box's scope counts */
export function placeCountText(scope: PlaceScope, count: number): string {
  const one = count === 1;
  const noun =
    scope === 'candidates'
      ? one
        ? 'candidate'
        : 'candidates'
      : scope === 'companies'
        ? one
          ? 'company'
          : 'companies'
        : one
          ? 'job'
          : 'jobs';
  return `${count.toLocaleString()} ${noun}`;
}

/**
 * A place suggestion's second line and number as a location box shows them:
 * what it is and how much it holds ("City in Sri Ganganagar District,
 * Rajasthan" · 5). A place that searches its district (a tehsil, village,
 * pincode or post office: nothing is filed under those) says so in words,
 * not with a bare number beside the small place: "Tehsil in Sri Ganganagar
 * District, Rajasthan · 18 jobs in Sri Ganganagar District" (8 Dec 2026).
 */
export function placeSuggestionLines(
  suggestion: Pick<PlaceSuggestion, 'kind' | 'count' | 'searches'>,
  scope: PlaceScope,
): { description: string; count?: number } {
  const { kind, count, searches } = suggestion;
  if (searches && count !== undefined) {
    return { description: `${kind} · ${placeCountText(scope, count)} in ${searches.name}` };
  }
  return { description: kind, ...(count !== undefined ? { count } : {}) };
}

/** The hybrid work mode, which a location box hands to the Work mode filter */
export const HYBRID_PLACE_ID = 'hybrid';

/** Entries of a "|"-separated value, empties kept (they align picks with texts) */
const split = (value: string | null | undefined): string[] =>
  value ? value.split('|').map((v) => v.trim()) : [];

/** The entries a search's `location` and `place` hold */
export function placeEntriesOf(
  location: string | null | undefined,
  place: string | null | undefined,
): PlaceEntry[] {
  const labels = split(location);
  const ids = split(place);
  const aligned = ids.length > 0 && (labels.length === 0 || ids.length === labels.length);
  const count = Math.max(labels.length, aligned ? ids.length : 0);
  const entries: PlaceEntry[] = [];
  for (let i = 0; i < count; i++) {
    const id = aligned ? ids[i] : '';
    const label = labels[i] || (id ? placeLabelFromId(id) : '');
    if (!label && !id) continue;
    entries.push(id ? { id, label } : { label });
  }
  return entries;
}

/** A search's `location` and `place` for these entries (`place` only when something was picked) */
export function placeParamsOf(entries: readonly PlaceEntry[]): {
  location?: string;
  place?: string;
} {
  const kept = entries.filter((e) => e.label.trim() || e.id);
  if (kept.length === 0) return {};
  const location = kept.map((e) => e.label.replace(/\|/g, ' ').trim()).join('|');
  const picked = kept.some((e) => e.id);
  return picked ? { location, place: kept.map((e) => e.id ?? '').join('|') } : { location };
}

/**
 * A search's places as words, for a results line, a recent search's chip or
 * an alert's tag: "Pune, Maharashtra · Mumbai, Maharashtra" (never the "|"
 * of the address)
 */
export function placesText(
  location: string | null | undefined,
  place?: string | null | undefined,
  joiner = ' · ',
): string {
  return placeEntriesOf(location, place)
    .map((e) => e.label)
    .join(joiner);
}

/** "hybrid", "Hybrid work": the work mode, not a place */
export function isHybridText(text: string): boolean {
  return /^\s*hybrid(\s+(work|working|mode))?\s*$/i.test(text);
}

/**
 * A readable stand-in for a place id until its name loads:
 * "in.maharashtra.pune-district" → "Pune District", "pin.411057" → "411057".
 */
export function placeLabelFromId(id: string): string {
  const pin = /^pin\.(\d{6})/.exec(id);
  if (pin) return pin[1];
  if (id === 'in') return 'India';
  const last = id.split('.').pop() ?? id;
  return last
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
