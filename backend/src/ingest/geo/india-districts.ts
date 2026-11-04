import { INDIAN_DISTRICTS } from '../../data/indian-districts';
import { hubSpellings } from './india-location';
import { gazetteerTownsOf, hubCities, resolveIndiaPlace, stateNamed } from './india-places';

/**
 * Districts, and the names places within a state or a district go by
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The district a town is in (data/indian-districts.ts), for the job index's
 * place fields and the landing pages' district level; and every name a place
 * within a state or a district is written as, for searches that match names
 * as stored (companies' and vendors' locations).
 */

export interface IndiaDistrict {
  name: string;
  state: string;
  towns: readonly string[];
}

function norm(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const DISTRICTS: readonly IndiaDistrict[] = Object.entries(INDIAN_DISTRICTS).flatMap(
  ([state, districts]) => Object.entries(districts).map(([name, towns]) => ({ name, state, towns }))
);

/** "town|State" → its district. */
const BY_TOWN = new Map<string, IndiaDistrict>();
/** A district's name → the district (names are unique across the list). */
const BY_NAME = new Map<string, IndiaDistrict>();
for (const district of DISTRICTS) {
  BY_NAME.set(norm(district.name), district);
  for (const town of district.towns) BY_TOWN.set(`${norm(town)}|${district.state}`, district);
}

/** The district a resolved town is in, or null when the list doesn't place it. */
export function districtOf(
  city: string | null | undefined,
  state: string | null | undefined
): IndiaDistrict | null {
  if (!city || !state) return null;
  return BY_TOWN.get(`${norm(city)}|${state}`) ?? null;
}

/** A district by its name ("Bengaluru Rural", "pune"), or null. */
export function districtNamed(name: string): IndiaDistrict | null {
  return BY_NAME.get(norm(name)) ?? null;
}

/** How the job index files a district: its name and state, so two states' names never mix. */
export function districtKey(district: IndiaDistrict): string {
  return `${district.name}, ${district.state}`;
}

/** "Pune District", "pune district" → the district; null for any other text. */
export function districtInText(text: string): IndiaDistrict | null {
  const named = /^(.+?)\s+district$/i.exec(text.trim());
  return named ? districtNamed(named[1]) : null;
}

/** "Bengaluru" from "bengaluru", "Navi Mumbai" from "navi mumbai". */
function titleCase(spelling: string): string {
  return spelling.replace(
    /(^|[\s-])([a-z])/g,
    (_, sep: string, ch: string) => sep + ch.toUpperCase()
  );
}

/** The other spellings of the hubs among `towns` ("Bangalore" for Bengaluru). */
function spellingsOf(towns: ReadonlySet<string>): string[] {
  return hubSpellings()
    .filter(([, hub]) => towns.has(hub))
    .map(([spelling]) => titleCase(spelling));
}

const namesCache = new Map<string, readonly string[]>();

/**
 * Every name a place within a state or a district goes by: its towns as the
 * resolver names them, the hub cities and their other spellings. For a
 * search that matches stored names exactly, such as a company's city.
 */
export function placeNamesWithin(scope: {
  state?: string;
  district?: IndiaDistrict;
}): readonly string[] {
  const key = scope.district ? `d:${districtKey(scope.district)}` : `s:${scope.state ?? ''}`;
  const cached = namesCache.get(key);
  if (cached) return cached;
  const towns = new Set<string>();
  if (scope.district) {
    for (const town of scope.district.towns) towns.add(town);
  } else if (scope.state) {
    for (const town of gazetteerTownsOf(scope.state)) towns.add(town);
    for (const [city, state] of hubCities()) if (state === scope.state) towns.add(city);
    for (const district of DISTRICTS) {
      if (district.state === scope.state) for (const town of district.towns) towns.add(town);
    }
  }
  const names = [...new Set([...towns, ...spellingsOf(towns)])].sort();
  namesCache.set(key, names);
  return names;
}

/** What a place's name is: a district, a state, a town or city, or nothing the resolver knows. */
export type PlaceLevel =
  | { level: 'district'; district: IndiaDistrict }
  | { level: 'state'; state: string }
  | { level: 'city'; city: string; state: string | null }
  | { level: 'unknown' };

/**
 * The place a landing page's name is ("Pune District", "Maharashtra",
 * "Pune"). A name that is both a city and a state or territory (Delhi,
 * Chandigarh, Puducherry) is the city: its page is the city's.
 */
export function placeLevelOf(text: string): PlaceLevel {
  const district = districtInText(text);
  if (district) return { level: 'district', district };
  const place = resolveIndiaPlace(text);
  if (place?.city) return { level: 'city', city: place.city, state: place.state };
  const state = stateNamed(text);
  if (state) return { level: 'state', state };
  return { level: 'unknown' };
}
