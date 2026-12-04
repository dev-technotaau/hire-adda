import { INDIA_ID, namesWithin, REMOTE_ID } from './model';
import { resolvePlaceText } from './resolve';

/**
 * The place search for the database's searches
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Searches that read Postgres rather than an index (vendors, the data desk,
 * the job search's fallback while search is down) match stored names: these
 * give every name a town, neighbourhood or spelling within the places a
 * location box names goes by, so "Maharashtra" finds a vendor in Kolhapur
 * and "Gurgaon" a company in Gurugram.
 */

/** A location box's entries ("Pune|Mumbai") */
const entriesOf = (location: string) =>
  location
    .split('|')
    .map((e) => e.trim())
    .filter(Boolean);

/**
 * Every name within the places the entries name, the more prominent first
 * (at most `limit`); [] when they name no known place (match the words as
 * typed); null when one is all of India or "Anywhere", which narrow nothing.
 */
export function placeNamesOf(location: string, limit = 300): string[] | null {
  const names = new Set<string>();
  for (const entry of entriesOf(location)) {
    const read = resolvePlaceText(entry);
    // "Anywhere" narrows nothing, as India doesn't
    if (read.anywhere) return null;
    for (const place of read.places) {
      if (place.id === INDIA_ID) return null;
      if (place.id === REMOTE_ID) continue;
      for (const name of namesWithin(place, limit)) names.add(name);
    }
  }
  return [...names].slice(0, limit);
}

/**
 * A city column's condition for a place as typed: the text itself, and every
 * name within the place it names ("Bangalore" finds "Bengaluru", "Pune
 * District" its towns); null when it narrows nothing (India, "Anywhere").
 */
export function cityNamesCondition(
  text: string,
  limit = 300
): { in: string[]; mode: 'insensitive' } | null {
  const typed = text.trim();
  if (!typed) return null;
  const names = placeNamesOf(typed, limit);
  if (names === null) return null;
  return { in: [...new Set([typed, ...names])], mode: 'insensitive' };
}

/** The states and territories the entries name, by their display name */
export function placeStatesOf(location: string): string[] {
  const states = new Set<string>();
  for (const entry of entriesOf(location)) {
    for (const place of resolvePlaceText(entry).places) {
      if (place.level === 'state') states.add(place.name);
    }
  }
  return [...states];
}
