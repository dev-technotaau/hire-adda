import { INDIA_STATES, resolveIndiaPlace } from '../ingest/geo/india-places';
import { filterIdOf, INDIA_ID, namesWithin, placeById, REMOTE_ID } from '../services/places/model';
import { titleCaseName } from '../services/places/normalize';
import { resolvePlaceText } from '../services/places/resolve';

/**
 * Places as the feed's filters name them (PLAN.md 5.8): a city by its usual
 * name, so "Bangalore" and "Bengaluru, Karnataka" are one place. Posts show
 * their places as staff typed them; these are only for filters and search.
 */

const REMOTE = /^(?:remote|work from home|wfh|anywhere|online)\b/i;
const STATES: ReadonlySet<string> = new Set(INDIA_STATES);

interface NamedPlace {
  /** The city, or the state when no city is named, or the text's first part */
  name: string;
  state: string | null;
  /** A neighbourhood's city ("Hinjewadi": Pune), so the city's filter and count find it */
  within?: string | null;
}

function read(text: string): NamedPlace | null {
  if (!text) return null;
  if (REMOTE.test(text)) return { name: 'Remote', state: null };
  const place = resolveIndiaPlace(text);
  if (place?.city) return { name: place.city, state: place.state, within: place.within ?? null };
  if (place?.state) return { name: place.state, state: null };
  const first = text.split(',')[0].trim();
  return first ? { name: first, state: null } : null;
}

/** What a typed place names: "Mumbai / Pune" is two. */
export function readPlaces(raw: string): NamedPlace[] {
  return raw
    .split(/[/;|]/)
    .map((part) => read(part.trim()))
    .filter((p): p is NamedPlace => p !== null);
}

/** One place, as the filters name it. */
export const placeName = (raw: string): string => read(raw.trim())?.name ?? '';

/** Whether a typed place is no place at all: remote, work from home, anywhere */
export const isRemotePlace = (raw: string): boolean => REMOTE.test(raw.trim());

/** Whether a filter's place is a state, not a city. */
export const isState = (name: string): boolean => STATES.has(name);

/**
 * One place asked for in the feed's filters, by the place the place search
 * reads (services/places): "Bangalore" is Bengaluru, "work from home"
 * Remote, "maharastra" Maharashtra, "Pune District" stays the district;
 * text no one place answers as posts' places are named.
 */
export function askedPlaceName(raw: string): string {
  const typed = raw.trim();
  const read = resolvePlaceText(typed, { correct: true });
  if (read.places.length === 1) return read.places[0].name;
  return placeName(typed);
}

/**
 * The names a post's places hold for the places asked for: each as asked,
 * and every name within the place it is ("Maharashtra": any town in it;
 * "Pune District" its towns; "Delhi NCR" Gurugram and Noida too; "411057"
 * its district's; "Bengaluru" Whitefield). Null when one is all of India,
 * which narrows nothing.
 */
export function placeNamesAsked(values: readonly string[]): string[] | null {
  const names = new Set<string>();
  for (const value of values) {
    names.add(value);
    for (const place of resolvePlaceText(value, { correct: true }).places) {
      if (place.id === INDIA_ID) return null;
      if (place.id === REMOTE_ID) {
        names.add('Remote');
        continue;
      }
      const target = placeById(filterIdOf(place)) ?? place;
      names.add(target.name);
      for (const name of [...target.names, ...namesWithin(target, 300)]) names.add(name);
    }
  }
  // As posts' places are written, with their capitals ("bangalore": "Bangalore")
  for (const name of [...names]) {
    if (name === name.toLowerCase()) names.add(titleCaseName(name));
  }
  return [...names];
}
