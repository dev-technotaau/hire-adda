import { searchAs } from '../../config/elasticsearch';
import logger from '../../config/logger';
import { ELASTIC_INDICES } from '../../constants';
import { stateCodeEntries } from '../../ingest/geo/india-places';
import { bulkWrite, type IndexBody, type WriteResult } from '../search-index-lifecycle';
import {
  areaPlace,
  filterIdOf,
  HYBRID_ID,
  INDIA_ID,
  pincodeDataVersion,
  pincodePlace,
  placeById,
  placeModel,
  placeModelVersion,
  type Place,
} from './model';
import { placeListDecisions, placeListKey } from './list-decisions';
import { placeKey } from './normalize';
import { allPincodes, asPincode } from './pincodes';
import { resolvePlaceText } from './resolve';

/**
 * The places index: what the location boxes suggest as people type
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One document per place of the model (states, districts, cities, towns,
 * neighbourhoods, regions, India, Remote, the world's cities), per pincode
 * and per post-office area: every name it goes by (a state's codes too:
 * "MH"), as typed (edge n-grams), as words (typos) and whole, and the names
 * of the places it is in, for what's typed after its name ("Pune,
 * Maharashtra", "Noida UP"). Rebuilt from the code's data when that data
 * changes (its version is in the layout), never from the database: the
 * Places suggestion list admins keep stays where it is (services/suggestions).
 */

/** The index: alias "places" (search-index-lifecycle builds it behind the alias) */
export const PLACES_INDEX = ELASTIC_INDICES.PLACES;

export function placesIndexBody(): IndexBody {
  const nameField = {
    type: 'text',
    analyzer: 'place_words',
    fields: {
      typed: { type: 'text', analyzer: 'place_typed', search_analyzer: 'place_words' },
      whole: { type: 'keyword', normalizer: 'place_whole' },
    },
  };
  return {
    settings: {
      analysis: {
        analyzer: {
          place_words: {
            type: 'custom',
            tokenizer: 'standard',
            filter: ['lowercase', 'asciifolding'],
          },
          place_typed: {
            type: 'custom',
            tokenizer: 'standard',
            filter: ['lowercase', 'asciifolding', 'place_prefixes'],
          },
        },
        filter: {
          place_prefixes: { type: 'edge_ngram', min_gram: 1, max_gram: 20 },
        },
        normalizer: {
          place_whole: { type: 'custom', filter: ['lowercase', 'asciifolding'] },
        },
      },
      number_of_shards: 1,
      auto_expand_replicas: '0-1',
      refresh_interval: '30s',
      max_result_window: 10000,
    },
    mappings: {
      // The place data's version: new data rebuilds the index
      _meta: { places: placeModelVersion(), pincodes: pincodeDataVersion() },
      properties: {
        id: { type: 'keyword' },
        level: { type: 'keyword' },
        name: nameField,
        names: nameField,
        label: { type: 'keyword', index: false },
        // The places it is in, as typed after its name ("Pune, Maharashtra", "Noida UP")
        context: { type: 'text', analyzer: 'place_typed', search_analyzer: 'place_words' },
        kind: { type: 'keyword', index: false },
        country: { type: 'keyword' },
        state: { type: 'keyword' },
        district: { type: 'keyword' },
        city: { type: 'keyword' },
        pincode: { type: 'keyword' },
        rank: { type: 'integer' },
        filterId: { type: 'keyword' },
        parents: { type: 'keyword' },
        point: { type: 'geo_point' },
      },
    },
  };
}

let codesByState: Map<string, string[]> | null = null;

/** A state's codes ("Maharashtra": "MH") */
function stateCodesOf(state: string): string[] {
  if (!codesByState) {
    codesByState = new Map();
    for (const [code, name] of stateCodeEntries()) {
      codesByState.set(name, [...(codesByState.get(name) ?? []), code]);
    }
  }
  return codesByState.get(state) ?? [];
}

/** The names of the places a place is in, and its state's codes: what people type after its name */
function contextOf(place: Place): string[] {
  const out = new Set<string>();
  for (const id of [...place.parents, ...place.regions]) {
    const parent = id === INDIA_ID ? undefined : placeById(id);
    if (parent) out.add(parent.name);
  }
  for (const name of [place.city, place.district, place.state]) if (name) out.add(name);
  if (place.state) for (const code of stateCodesOf(place.state)) out.add(code);
  return [...out];
}

function placeDocument(place: Place): Record<string, unknown> {
  return {
    id: place.id,
    level: place.level,
    name: place.name,
    // A state is also its codes, as people type them ("mh", "UP")
    names: place.level === 'state' ? [...place.names, ...stateCodesOf(place.name)] : place.names,
    context: contextOf(place),
    label: place.label,
    kind: place.kind,
    country: place.country || null,
    state: place.state ?? null,
    district: place.district ?? null,
    city: place.city ?? null,
    pincode: place.pincode ?? null,
    rank: place.rank,
    filterId: filterIdOf(place),
    parents: place.parents,
    ...(place.point ? { point: { lat: place.point[0], lon: place.point[1] } } : {}),
  };
}

/** Every place's document: the model's, each pincode's and each post-office area's */
export function* placeDocuments(): Generator<Record<string, unknown>> {
  for (const place of placeModel().byId.values()) yield placeDocument(place);
  for (const info of allPincodes()) {
    const pincode = pincodePlace(info.pincode);
    if (!pincode) continue;
    yield placeDocument(pincode);
    const seen = new Set<string>();
    for (const area of info.areas) {
      const doc = placeDocument(areaPlace(pincode, area));
      if (seen.has(String(doc.id))) continue;
      seen.add(String(doc.id));
      yield doc;
    }
  }
}

const WRITE_BATCH = 1000;

/** Fill a new places index (its backfill) */
export async function writePlaceDocuments(index: string): Promise<WriteResult> {
  const total: WriteResult = { written: 0, failed: 0, retryable: 0 };
  let operations: unknown[] = [];
  const flush = async () => {
    if (operations.length === 0) return;
    const r = await bulkWrite(operations, `${index} places`);
    total.written += r.written;
    total.failed += r.failed;
    total.retryable = (total.retryable ?? 0) + (r.retryable ?? 0);
    operations = [];
  };
  for (const doc of placeDocuments()) {
    operations.push({ index: { _index: index, _id: doc.id } }, doc);
    if (operations.length >= WRITE_BATCH * 2) await flush();
  }
  await flush();
  return total;
}

export interface PlaceSuggestion {
  id: string;
  name: string;
  label: string;
  kind: string;
  level: string;
  /** Records filed there (jobs, candidates or companies), when counted */
  count?: number;
}

/** Levels that only make a suggestion with something to show, or when asked for exactly */
const MINOR_LEVELS = new Set(['area', 'pincode', 'locality']);

/** The in-memory fallback: places whose names start with what's typed (the index unreachable) */
function suggestFromModel(q: string, limit: number): Place[] {
  const key = placeKey(q);
  if (!key) return [];
  const pin = asPincode(q);
  if (pin) {
    const place = pincodePlace(pin);
    return place ? [place] : [];
  }
  const found = new Map<string, Place>();
  for (const [name, hits] of placeModel().byKey) {
    if (!name.startsWith(key)) continue;
    for (const { place } of hits) found.set(place.id, place);
  }
  // A whole form no name starts with ("Pune, Maharashtra", "Noida UP", "Poona")
  if (found.size === 0) {
    for (const place of resolvePlaceText(q).places) found.set(place.id, place);
  }
  return [...found.values()].sort((a, b) => b.rank - a.rank).slice(0, limit * 3);
}

/**
 * The places that match what's typed, best first: the place named exactly,
 * then the more prominent (a state, a hub city) and those with more records
 * (`count`), typos forgiven. Pincodes by their digits; areas, pincodes and
 * neighbourhoods only when they hold something or are typed in full.
 */
export async function suggestPlaces(
  query: string,
  opts: {
    limit?: number;
    /** Each place's records in the index the box searches; none, no counts */
    count?: (places: Place[]) => Promise<Map<string, number>>;
  } = {}
): Promise<PlaceSuggestion[]> {
  const q = query.trim().slice(0, 100);
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 20);
  if (!q) return [];
  const key = placeKey(q);
  const digits = /^\d{2,6}$/.test(q.replace(/\s+/g, ''));
  // A name and the places it is in ("Pune, Maharashtra", "Noida UP"): one
  // word at least of its own name, every word in its name or theirs
  const withContext =
    key.split(' ').length >= 2
      ? [
          {
            bool: {
              must: [
                { match: { 'names.typed': { query: q } } },
                {
                  multi_match: {
                    query: q,
                    type: 'cross_fields',
                    operator: 'and',
                    fields: ['names.typed', 'context'],
                  },
                },
              ],
              boost: 8,
            },
          },
        ]
      : [];
  let places: Place[] = [];
  let scores = new Map<string, number>();
  try {
    const res = await searchAs('Place suggestions (places)').search({
      index: PLACES_INDEX,
      size: limit * 4,
      _source: ['id'],
      query: {
        function_score: {
          query: {
            bool: {
              should: digits
                ? [{ prefix: { pincode: { value: q.replace(/\s+/g, ''), boost: 10 } } }]
                : [
                    { term: { 'names.whole': { value: key, boost: 25 } } },
                    { match: { 'names.typed': { query: q, operator: 'and', boost: 6 } } },
                    {
                      match: {
                        names: {
                          query: q,
                          operator: 'and',
                          fuzziness: 'AUTO:4,7',
                          prefix_length: 1,
                          boost: 1,
                        },
                      },
                    },
                    ...withContext,
                  ],
              minimum_should_match: 1,
            },
          },
          field_value_factor: { field: 'rank', modifier: 'log1p', missing: 1 },
          boost_mode: 'multiply',
        },
      },
    });
    const hits = (res.hits?.hits ?? []) as Array<{ _id: string; _score: number }>;
    places = hits.map((h) => placeById(h._id)).filter((p): p is Place => Boolean(p));
    scores = new Map(hits.map((h) => [h._id, h._score]));
  } catch (err) {
    logger.warn('Place suggestions: the places index failed; suggesting from memory', {
      err: err instanceof Error ? err.message : err,
    });
    places = suggestFromModel(q, limit);
  }
  // Not a place staff rejected in the Places list, and Hybrid only when typed
  const { rejected } = await placeListDecisions();
  places = places.filter(
    (p) =>
      (p.id !== HYBRID_ID || key.startsWith('hy')) &&
      !rejected.has(placeListKey(p.label)) &&
      !rejected.has(placeListKey(p.name))
  );
  if (places.length === 0) return [];

  const counts = opts.count ? await opts.count(places).catch(() => null) : null;
  const exact = (p: Place) => p.names.some((n) => placeKey(n) === key);
  const ranked = places
    .map((place, i) => ({
      place,
      i,
      count: counts?.get(place.id),
      exact: exact(place),
      score: scores.get(place.id) ?? 0,
    }))
    // A neighbourhood, pincode or area with nothing in it only when typed exactly
    .filter(
      ({ place, count, exact: named }) =>
        !MINOR_LEVELS.has(place.level) || named || digits || count === undefined || count > 0
    )
    .sort((a, b) => {
      if (a.exact !== b.exact) return a.exact ? -1 : 1;
      // Something to show beats nothing to show
      if (counts) {
        const ha = (a.count ?? 0) > 0;
        const hb = (b.count ?? 0) > 0;
        if (ha !== hb) return ha ? -1 : 1;
      }
      const weight = (x: typeof a) => x.score * (1 + Math.log10(1 + (x.count ?? 0)));
      return weight(b) - weight(a) || a.i - b.i;
    });

  const out: PlaceSuggestion[] = [];
  const seen = new Set<string>();
  let minor = 0;
  for (const { place, count } of ranked) {
    if (out.length >= limit) break;
    if (seen.has(place.id)) continue;
    // A few areas and pincodes at most: they're many and alike
    if (MINOR_LEVELS.has(place.level) && place.level !== 'locality' && ++minor > 3) continue;
    seen.add(place.id);
    out.push({
      id: place.id,
      name: place.name,
      label: place.label,
      kind: place.kind,
      level: place.level,
      ...(count !== undefined ? { count } : {}),
    });
  }
  return out;
}
