import { placeById, searchedPlaceOf } from './model';
import type { PlaceResolution } from './resolve';

/**
 * What a search's location box was read as, for the results' header and
 * chips (services/places): each entry's place, what was typed or picked, a
 * corrected spelling, the entries searched as words, "Hybrid", and the
 * counts the chips offer.
 */
export interface PlaceSearchSummary {
  resolved: Array<{
    id: string;
    name: string;
    label: string;
    level: string;
    kind: string;
    text: string;
    picked: boolean;
    corrected?: boolean;
    /**
     * The wider place the search was, when not this one: a sub-district's, a
     * village's, a pincode's or a post-office area's district, a Delhi
     * neighbourhood's Delhi ("Jobs in Suratgarh Tehsil: all of Sri
     * Ganganagar District")
     */
    searches?: { id: string; name: string; label: string; level: string };
  }>;
  /** Entries no place answers: searched as words of the address */
  unresolved: string[];
  /** "Hybrid" asked for: the hybrid work mode */
  hybrid: boolean;
  /**
   * Jobs India-wide only (or candidates open to anywhere in India) that a
   * city's, district's or state's search leaves out, and whether they're in
   */
  panIndia?: { count: number; included: boolean };
  /** The wider place, when this one has few results */
  widen?: { id: string; name: string; label: string; level: string; count: number };
  /** The places inside this one, with what each holds (the "narrow" chips) */
  narrow?: Array<{ id: string; name: string; label: string; level: string; count: number }>;
}

/** The summary's entries, before any count */
export function placeSummaryOf(resolution: PlaceResolution): PlaceSearchSummary {
  return {
    resolved: resolution.places.map(({ place, text, picked, corrected }) => {
      const searches = searchedPlaceOf(place);
      return {
        id: place.id,
        name: place.name,
        label: place.label,
        level: place.level,
        kind: place.kind,
        text,
        picked,
        ...(corrected ? { corrected } : {}),
        ...(searches ? { searches } : {}),
      };
    }),
    unresolved: resolution.unresolved,
    hybrid: resolution.hybrid,
  };
}

/** A Location facet's buckets (place ids) with each place's name and label */
export function labelledPlaceBuckets(
  buckets: ReadonlyArray<{ key: string; count: number }> | undefined
): Array<{ key: string; count: number; name: string; label: string }> {
  const out: Array<{ key: string; count: number; name: string; label: string }> = [];
  for (const b of buckets ?? []) {
    const place = placeById(String(b.key));
    if (place) out.push({ key: place.id, count: b.count, name: place.name, label: place.label });
  }
  return out;
}

/** A place facet's bucket, as the searches return it (labelledPlaceBuckets) */
interface PlaceFacetBucket {
  key: string;
  count: number;
  name?: string;
  label?: string;
}

/** Most narrower places offered */
const NARROW_MAX = 6;

/**
 * The places inside a search's one place, with what each holds, for the
 * "narrow" chips: India's states, a state's cities, a district's or a
 * region's cities. Read from the same search's Location counts (the
 * `topPlaces` and `topPlaceStates` facets, counted without the place picked),
 * so they cost no extra request. None for a city, a neighbourhood, a pincode,
 * Remote or abroad, or for several places at once.
 */
export function narrowerPlaces(
  resolution: Pick<PlaceResolution, 'places'>,
  facets: Record<string, unknown> | undefined
): PlaceSearchSummary['narrow'] {
  if (resolution.places.length !== 1 || !facets) return undefined;
  const only = resolution.places[0].place;
  const place = placeById(only.filterId ?? only.id) ?? only;
  const cities = (facets.topPlaces ?? []) as PlaceFacetBucket[];
  const states = (facets.topPlaceStates ?? []) as PlaceFacetBucket[];
  let pool: PlaceFacetBucket[] = [];
  if (place.level === 'country' && place.id === 'in') {
    pool = states;
  } else if (place.level === 'state') {
    pool = cities.filter((b) => b.key.startsWith(`${place.id}.`));
  } else if (place.level === 'district') {
    pool = cities.filter((b) => placeById(b.key)?.parents.includes(place.id));
  } else if (place.level === 'region') {
    pool = cities.filter((b) => placeById(b.key)?.regions.includes(place.id));
  }
  const narrow = pool
    .filter((b) => b.key !== place.id && b.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, NARROW_MAX)
    .map((b) => {
      const p = placeById(b.key);
      return {
        id: b.key,
        name: p?.name ?? b.name ?? b.key,
        label: p?.label ?? b.label ?? b.key,
        level: p?.level ?? 'city',
        count: b.count,
      };
    });
  return narrow.length > 0 ? narrow : undefined;
}
