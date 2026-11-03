import { placeInCodedText, resolveIndiaPlace, type IndiaPlace } from '../geo/india-places';
import { readTitle } from './title';

/**
 * Where in India a job is, when its location fields don't say
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers' careers systems often send an office code or the country alone
 * as a job's location ("IND BNGL FL2-3 TWR 3", "Sanand - 303A - AT/SSD/MOD",
 * "India"). For a job the normaliser already knows is in India, in order:
 *   1. a place inside the location's own words (office codes, towns);
 *   2. a city the title names ("Relationship Officer_..._Chennai");
 *   3. the description's "Location:" line.
 * A job none of these places is shown as "India": on India-wide lists, on
 * no city's page.
 */

/**
 * Bump when the places read change: every record the engine rejected for
 * having no place is decided again (pipeline/reconsider.ts).
 */
export const PLACE_RULES_VERSION = 1;

export type PlaceFrom = 'code' | 'title' | 'description';

/** "Location: Pune", "Job Location – Bengaluru, Karnataka", "Primary Location: Hyderabad". */
const LOCATION_LINE =
  /\b(?:job\s+|work\s+|primary\s+|preferred\s+)?locations?\s*[:–]\s*([^\n.;|]{2,120})/gi;

/** The first Indian place a description's "Location:" line names. */
export function placeInDescription(text: string): IndiaPlace | null {
  for (const match of text.matchAll(LOCATION_LINE)) {
    const line = match[1];
    for (const part of line.split(/\s*(?:[,/;&]|\bor\b|\band\b)\s*/i)) {
      const place = part.trim() ? resolveIndiaPlace(part.trim()) : null;
      if (place?.city) return place;
    }
    // A state alone ("Location: Karnataka").
    const whole = resolveIndiaPlace(line);
    if (whole?.state) return whole;
  }
  return null;
}

/** Where in India a job is that its location fields didn't place, and what said so. */
export function inferIndiaPlace(input: {
  /** Its location texts already known to be in India */
  texts: string[];
  title: string;
  companyName: string;
  descriptionText: string;
}): { place: IndiaPlace; from: PlaceFrom } | null {
  for (const text of input.texts) {
    const place = placeInCodedText(text);
    if (place) return { place, from: 'code' };
  }
  const named = readTitle(input.title, { companyName: input.companyName }).places[0];
  if (named) {
    const place = resolveIndiaPlace(`${named.city}, ${named.state ?? 'India'}`);
    if (place?.city) return { place, from: 'title' };
  }
  const described = placeInDescription(input.descriptionText);
  return described ? { place: described, from: 'description' } : null;
}
