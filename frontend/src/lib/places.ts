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

export interface PlaceEntry {
  /** The place's id, when picked from the suggestions */
  id?: string;
  /** As shown: the place's label, or the text typed */
  label: string;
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
