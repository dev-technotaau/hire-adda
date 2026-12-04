import { ABROAD_ID, filterIdOf, INDIA_ID, REMOTE_ID, type Place } from './model';
import type { PlaceResolution } from './resolve';

/**
 * A place search as OpenSearch clauses
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every record is filed under each place it is in (locate.ts), so a place is
 * one term on the index's place ids: India is "in", Maharashtra
 * "in.maharashtra", a pincode its district. Several places are any of them.
 */

export type PlaceIndex = 'jobs' | 'candidates' | 'companies';

/** Where each index keeps the place ids */
export const PLACE_ID_FIELDS: Record<PlaceIndex, readonly string[]> = {
  jobs: ['placeIds'],
  candidates: ['livePlaceIds', 'preferredPlaceIds'],
  companies: ['placeIds'],
};

/** The field that says the place ids are indexed (a deploy rebuilds the index before they are) */
export const PLACE_IDS_FIELD: Record<PlaceIndex, string> = {
  jobs: 'placeIds',
  candidates: 'livePlaceIds',
  companies: 'placeIds',
};

const term = (field: string, value: string | boolean) => ({ term: { [field]: value } });

const anyOf = (clauses: Array<Record<string, unknown>>) =>
  clauses.length === 1 ? clauses[0] : { bool: { should: clauses, minimum_should_match: 1 } };

/** One place as a clause on an index */
export function placeClause(index: PlaceIndex, place: Place): Record<string, unknown> {
  const fields = PLACE_ID_FIELDS[index];
  if (place.id === REMOTE_ID) {
    if (index === 'jobs') {
      // Remote by its work mode, the old switch, or its address ("Remote - India")
      return anyOf([
        term('placeIds', REMOTE_ID),
        term('workMode', 'REMOTE'),
        term('isRemote', true),
      ]);
    }
    if (index === 'candidates') return term('preferredPlaceIds', REMOTE_ID);
  }
  const id = place.id === ABROAD_ID ? ABROAD_ID : filterIdOf(place);
  return anyOf(fields.map((field) => term(field, id)));
}

/**
 * Jobs India-wide only ("India", "Pan India"), which a city's or a state's
 * search leaves out by the 3 Nov 2026 rule unless pan-India jobs are asked for.
 */
export const PAN_INDIA_JOBS = {
  bool: { filter: [term('placeIds', INDIA_ID), term('placeScope', 'country')] },
};

/** Candidates who would work anywhere in India: the CV search's counterpart */
export const ANYWHERE_IN_INDIA_CANDIDATES = term('preferredAnywhereInIndia', true);

/** Whether a search narrower than India could also show the India-wide ones */
export function panIndiaApplies(resolution: Pick<PlaceResolution, 'places'>): boolean {
  return (
    resolution.places.length > 0 &&
    resolution.places.every(
      ({ place }) => place.country === 'IN' && place.id !== INDIA_ID && place.level !== 'country'
    )
  );
}

/** The clauses of every place asked for, any of which a record may match */
export function placeShould(
  index: PlaceIndex,
  resolution: Pick<PlaceResolution, 'places'>,
  opts: { panIndia?: boolean } = {}
): Array<Record<string, unknown>> {
  const clauses = resolution.places.map(({ place }) => placeClause(index, place));
  if (opts.panIndia && panIndiaApplies(resolution)) {
    clauses.push(index === 'candidates' ? ANYWHERE_IN_INDIA_CANDIDATES : PAN_INDIA_JOBS);
  }
  return clauses;
}

/** "Hybrid" asked in a location box: the hybrid work mode (jobs) */
export const HYBRID_JOBS = term('workMode', 'HYBRID');

/**
 * A place search as the search service takes it (filters.places): any of
 * `should`, or of the old location filters in `legacy` (the typed entries'
 * word match, so nothing found before goes missing), all of `and`, none of
 * `mustNot`.
 */
export interface PlaceSearchFilter {
  should: Array<Record<string, unknown>>;
  legacy?: Array<Record<string, unknown>>;
  and?: Array<Record<string, unknown>>;
  mustNot?: Array<Record<string, unknown>>;
}
