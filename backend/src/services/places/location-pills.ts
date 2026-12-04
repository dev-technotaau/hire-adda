import { placesInText, saysAllOfIndia } from './locate';
import { INDIA_ID, placeById, placeModel, REMOTE_ID, type Place } from './model';
import { compactKey } from './normalize';

/**
 * A job list's Location pills by place (the company page's Jobs tab)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One pill per place the jobs are in, whatever spellings their locations
 * use: "Bangalore", "Bengaluru" and "Bengaluru, Karnataka" are one
 * "Bengaluru" pill. A job in a neighbourhood counts in its city, a job at
 * a pincode in its district, a job with other locations in each of them,
 * and a location no place answers is a pill of its own, as written.
 *
 * A pill's value is its place's id (or the text, as written). Picking it
 * finds exactly the jobs it counts; a value that isn't a place's id (a
 * link from before, "?location=Bangalore") finds the jobs at that text and
 * at the places it names.
 *
 * Built from the list's distinct locations (one grouped count) and its jobs
 * with other locations, so it costs the same whatever the jobs number.
 */

/** A distinct location of the list's jobs, with how many jobs have it */
export interface LocationGroup {
  location: string;
  count: number;
}

/** A job with other locations besides its own */
export interface MultiLocationJob {
  id: string;
  location: string;
  additionalLocations: readonly string[];
}

export interface LocationPillIndex {
  /** Each distinct location with its pills */
  groups: Array<{ location: string; count: number; pills: readonly string[] }>;
  /** Jobs with other locations: the pills those add to their own location's */
  extra: Array<{ id: string; pills: readonly string[] }>;
}

export interface LocationPill {
  /** The place's id, or the location as written */
  value: string;
  count: number;
  /** The place's name ("Bengaluru"); none for a location as written */
  label?: string;
}

/**
 * Where a place's jobs are counted: a neighbourhood in its city, a pincode
 * in its district, and a territory in its city of the same name ("Delhi
 * NCR" reads as Delhi the territory, "New Delhi" as Delhi the city: one
 * "Delhi" pill).
 */
function pillPlace(place: Place): Place {
  const own = (place.filterId ? placeById(place.filterId) : undefined) ?? place;
  if (own.level === 'locality') {
    for (const id of own.parents) {
      const parent = placeById(id);
      if (parent?.level === 'city') return parent;
    }
  }
  if (own.level === 'state') {
    return placeModel().cityIn.get(`${own.name}|${compactKey(own.name)}`) ?? own;
  }
  return own;
}

const held = new Map<string, readonly string[]>();
/** Texts remembered (the same locations come back on every page view) */
const HELD_MAX = 20_000;

/**
 * The pills a location text is in: its places' and Remote's; [] when it
 * names none. India only when it says all of India: an Indian address
 * that can't be placed is no "Pan India" job.
 */
export function pillsOfText(text: string): readonly string[] {
  const key = text.trim();
  if (!key) return [];
  const known = held.get(key);
  if (known) return known;
  const found = placesInText(key);
  const pills = new Set<string>();
  for (const place of found.places) pills.add(pillPlace(place).id);
  if (pills.has(INDIA_ID) && !saysAllOfIndia(key)) pills.delete(INDIA_ID);
  if (found.remote) pills.add(REMOTE_ID);
  const out = [...pills];
  if (held.size >= HELD_MAX) held.clear();
  held.set(key, out);
  return out;
}

/** A job's own location's pills: its places', or the location as written */
function ownPills(location: string): readonly string[] {
  const pills = pillsOfText(location);
  const typed = location.trim();
  return pills.length > 0 || !typed ? pills : [typed];
}

/** The list's pills, from its distinct locations and its jobs with other locations */
export function locationPillIndex(
  groups: readonly LocationGroup[],
  multi: readonly MultiLocationJob[]
): LocationPillIndex {
  return {
    groups: groups
      .filter((g) => g.location.trim() !== '' && g.count > 0)
      .map((g) => ({ location: g.location, count: g.count, pills: ownPills(g.location) })),
    extra: multi
      .map((job) => {
        const own = new Set(ownPills(job.location));
        const added = new Set<string>();
        for (const text of job.additionalLocations) {
          for (const pill of pillsOfText(text)) if (!own.has(pill)) added.add(pill);
        }
        return { id: job.id, pills: [...added] };
      })
      .filter((job) => job.pills.length > 0),
  };
}

/** The Location facet: each pill with its jobs, the most first */
export function locationPillFacet(index: LocationPillIndex): LocationPill[] {
  const counts = new Map<string, number>();
  const add = (pill: string, n: number) => counts.set(pill, (counts.get(pill) ?? 0) + n);
  for (const group of index.groups) for (const pill of group.pills) add(pill, group.count);
  for (const job of index.extra) for (const pill of job.pills) add(pill, 1);

  const places = [...counts.keys()].map((value) => ({ value, place: placeById(value) }));
  // Two places of one name ("Aurangabad") by their labels
  const names = new Map<string, number>();
  for (const { place } of places) {
    if (place) names.set(place.name, (names.get(place.name) ?? 0) + 1);
  }
  const pills = places.map(({ value, place }): LocationPill => {
    const count = counts.get(value) ?? 0;
    if (!place) return { value, count };
    const label =
      place.id === INDIA_ID
        ? 'Pan India'
        : place.id === REMOTE_ID
          ? 'Remote'
          : (names.get(place.name) ?? 0) > 1
            ? place.label
            : place.name;
    return { value, count, label };
  });
  return pills.sort(
    (a, b) => b.count - a.count || (a.label ?? a.value).localeCompare(b.label ?? b.value)
  );
}

/**
 * The jobs the picked pills count: the locations to match exactly and the
 * jobs counted through their other locations. A value that isn't a
 * place's id is matched as written and by the places it names.
 */
export function locationPillMatch(
  index: LocationPillIndex,
  values: readonly string[]
): { locations: string[]; ids: string[] } {
  const wanted = new Set<string>();
  const locations = new Set<string>();
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    wanted.add(value);
    if (placeById(value)) continue;
    // As written, and the places it names
    locations.add(value);
    for (const pill of pillsOfText(value)) wanted.add(pill);
  }
  for (const group of index.groups) {
    if (group.pills.some((p) => wanted.has(p))) locations.add(group.location);
  }
  const ids = index.extra.filter((job) => job.pills.some((p) => wanted.has(p))).map((j) => j.id);
  return { locations: [...locations], ids };
}
