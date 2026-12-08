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
  placeText,
  searchedPlaceOf,
  townOfSameName,
  villagePlaceForIndex,
  type Place,
} from './model';
import { placeListDecisions, placeListKey } from './list-decisions';
import { placeKey } from './normalize';
import { allPincodes, asPincode } from './pincodes';
import { resolvePlaceText } from './resolve';
import { allVillages } from './villages';

/**
 * The places index: what the location boxes suggest as people type
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One document per place of the model (states, districts, sub-districts,
 * cities, towns, neighbourhoods, regions, India, Remote, the world's
 * cities), per village, per pincode and per post-office area: every name it
 * goes by (a state's codes too: "MH"; names in the state's script:
 * "पुणे"), as typed (edge n-grams), as words (typos) and whole, and the
 * names of the places it is in, for what's typed after its name ("Pune,
 * Maharashtra", "Noida UP", "Kakori Lucknow"). Rebuilt from the code's data
 * when that data changes (its version is in the layout), never from the
 * database: the Places suggestion list admins keep stays where it is
 * (services/suggestions).
 */

/** The index: alias "places" (search-index-lifecycle builds it behind the alias) */
export const PLACES_INDEX = ELASTIC_INDICES.PLACES;

/** How many places the location boxes offer, by kind */
export interface PlaceSearchCounts {
  total: number;
  villages: number;
  /** Post offices: head, sub and branch offices' areas */
  postOffices: number;
  pincodes: number;
  /** Tehsils, talukas, mandals, blocks and circles */
  subDistricts: number;
  /** India's towns and cities */
  towns: number;
  /** Neighbourhoods, districts, states, regions, and the world's places */
  others: number;
}

const COUNTS_FOR_MS = 10 * 60 * 1000;
let counted: { at: number; counts: PlaceSearchCounts } | null = null;

/**
 * The places the location boxes offer, counted in the places index by kind
 * (8 Dec 2026): for the Suggestion lists page, whose Places list holds only
 * the places people use, so its total isn't read as places gone missing.
 * Kept for 10 minutes (the index changes only with a deploy). Null when the
 * index can't be read.
 */
export async function placeSearchCounts(): Promise<PlaceSearchCounts | null> {
  if (counted && Date.now() - counted.at < COUNTS_FOR_MS) return counted.counts;
  try {
    const res = await searchAs('Place search counts').search({
      index: PLACES_INDEX,
      size: 0,
      track_total_hits: true,
      aggs: {
        levels: { terms: { field: 'level', size: 20 } },
        towns: {
          filter: {
            bool: { filter: [{ term: { level: 'city' } }, { term: { country: 'IN' } }] },
          },
        },
      },
    });
    const hits = res.hits?.total as number | { value?: number } | undefined;
    const total = typeof hits === 'number' ? hits : (hits?.value ?? 0);
    const aggs = res.aggregations as
      | {
          levels?: { buckets?: Array<{ key: string; doc_count: number }> };
          towns?: { doc_count?: number };
        }
      | undefined;
    const level = new Map((aggs?.levels?.buckets ?? []).map((b) => [b.key, b.doc_count]));
    const of = (key: string) => level.get(key) ?? 0;
    const counts = {
      total,
      villages: of('village'),
      postOffices: of('area'),
      pincodes: of('pincode'),
      subDistricts: of('subdistrict'),
      towns: aggs?.towns?.doc_count ?? 0,
      others: 0,
    };
    counts.others = Math.max(
      0,
      total -
        counts.villages -
        counts.postOffices -
        counts.pincodes -
        counts.subDistricts -
        counts.towns
    );
    if (total === 0) return null;
    counted = { at: Date.now(), counts };
    return counts;
  } catch (err) {
    logger.warn('Place search counts: the places index could not be read', {
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

export function placesIndexBody(): IndexBody {
  // No query here reads positions (no phrases): leaving them out keeps the
  // index small, with about 7 lakh villages in it
  const nameField = {
    type: 'text',
    analyzer: 'place_words',
    index_options: 'freqs',
    fields: {
      typed: {
        type: 'text',
        analyzer: 'place_typed',
        search_analyzer: 'place_words',
        index_options: 'freqs',
      },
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
        // A whole name as placeKey() writes it: "&" is "and", anything but
        // letters (their marks: "पुणे") and digits one space, none at the ends
        char_filter: {
          place_and: { type: 'pattern_replace', pattern: '&', replacement: ' and ' },
          place_spaces: {
            type: 'pattern_replace',
            pattern: '[^\\p{L}\\p{M}\\p{N}]+',
            replacement: ' ',
          },
          place_trim: { type: 'pattern_replace', pattern: '^ +| +$', replacement: '' },
        },
        normalizer: {
          place_whole: {
            type: 'custom',
            char_filter: ['place_and', 'place_spaces', 'place_trim'],
            filter: ['lowercase', 'asciifolding'],
          },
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
      // Searches read back only each place's id (its place comes from the
      // model), so the documents themselves aren't kept
      _source: { enabled: false },
      properties: {
        id: { type: 'keyword' },
        level: { type: 'keyword' },
        // Every name it goes by, its own first
        names: nameField,
        // The places it is in, as typed after its name ("Pune, Maharashtra", "Noida UP")
        context: {
          type: 'text',
          analyzer: 'place_typed',
          search_analyzer: 'place_words',
          index_options: 'freqs',
        },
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
    // A state is also its codes, as people type them ("mh", "UP")
    names: place.level === 'state' ? [...place.names, ...stateCodesOf(place.name)] : place.names,
    context: contextOf(place),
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

/** Every place's document: the model's, each pincode's, each post-office area's and each village's */
export function* placeDocuments(): Generator<Record<string, unknown>> {
  for (const place of placeModel().byId.values()) yield placeDocument(place);
  for (const info of allPincodes()) {
    const pincode = pincodePlace(info.pincode);
    if (!pincode) continue;
    yield placeDocument(pincode);
    const seen = new Set<string>();
    for (const area of [...info.areas, ...info.branches]) {
      const doc = placeDocument(areaPlace(pincode, area));
      if (seen.has(String(doc.id))) continue;
      seen.add(String(doc.id));
      yield doc;
    }
  }
  // Villages a town or neighbourhood of the same name already answers for are left out
  for (const row of allVillages()) {
    const village = villagePlaceForIndex(row);
    if (village) yield placeDocument(village);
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
  /** The place as a form keeps it ("Bagha Kusmar, Madhubani District, Bihar"): placeText */
  text: string;
  /** Records filed there (jobs, candidates or companies), when counted */
  count?: number;
  /**
   * The wider place a search for it is (8 Dec 2026): a post-office area's, a
   * pincode's, a sub-district's or a village's district, a Delhi
   * neighbourhood's Delhi. Records aren't filed under those places, so
   * `count` is this place's, and the row says so ("18 jobs in Sri Ganganagar
   * District").
   */
  searches?: { id: string; name: string; label: string; level: string };
}

/** The words a sub-district goes by, as typed ("tehsil", "taluka", "mandal") */
const SUBDISTRICT_WORDS = [
  'tehsil',
  'tahsil',
  'tahasil',
  'taluka',
  'taluk',
  'mandal',
  'block',
  'circle',
  'subdistrict',
];

/**
 * Whether what's typed asks for a sub-district by its word ("suratgarh
 * tehsil", "tehsil suratgarh"), or is on its way to ("suratgarh teh")
 */
function asksForSubDistrict(q: string): boolean {
  const words = placeKey(q).split(' ').filter(Boolean);
  if (words.length < 2) return false;
  const last = words[words.length - 1];
  return (
    words.some((w) => SUBDISTRICT_WORDS.includes(w)) ||
    (last.length >= 3 && SUBDISTRICT_WORDS.some((w) => w.startsWith(last)))
  );
}

/**
 * A town's own post offices and its tehsil of its name, as the town (8 Dec
 * 2026): "Suratgarh" is one suggestion, the town, not the town, its two
 * post offices and its tehsil, each counting the whole district's jobs. A
 * tehsil asked for by its word stays itself. The town keeps the best score
 * of those it stands for.
 */
function asTowns(
  places: readonly Place[],
  scores: Map<string, number>,
  keepSubDistricts: boolean
): Place[] {
  const out: Place[] = [];
  const seen = new Set<string>();
  for (const place of places) {
    const town =
      place.level === 'area' || (place.level === 'subdistrict' && !keepSubDistricts)
        ? townOfSameName(place)
        : null;
    const shown = town ?? place;
    if (town) {
      scores.set(town.id, Math.max(scores.get(town.id) ?? 0, scores.get(place.id) ?? 0));
    }
    if (seen.has(shown.id)) continue;
    seen.add(shown.id);
    out.push(shown);
  }
  return out;
}

/** Levels that only make a suggestion with something to show, or when asked for exactly */
const MINOR_LEVELS = new Set(['area', 'pincode', 'locality', 'village', 'subdistrict']);

/**
 * Levels so many and so alike (about 7 lakh villages, a few thousand
 * "Rampur"s) that they're suggested only once their whole name is typed,
 * alone or with the places they are in ("Kakori", "Kakori Lucknow"). What
 * they hold is their district's, so it can't say whether to show them.
 */
const WHOLE_NAME_LEVELS = new Set(['village', 'subdistrict']);

/** Places that come after the towns, districts and states their name shares */
const LESSER_LEVELS = new Set(['area', 'pincode', 'village', 'subdistrict']);

/**
 * A village's or sub-district's whole name typed, alone or followed by the
 * places it is in: "kakori" (its name), "kakori lucknow" (its name, then its
 * district's), "bagha kusmar madhubani". Each way of cutting the words.
 */
function wholeNameClauses(whole: string): Array<Record<string, unknown>> {
  const words = whole.split(' ').filter(Boolean).slice(0, 8);
  const clauses: Array<Record<string, unknown>> = [];
  for (let i = words.length; i >= 1; i--) {
    const name = words.slice(0, i).join(' ');
    const rest = words.slice(i).join(' ');
    clauses.push(
      rest
        ? {
            bool: {
              must: [
                { term: { 'names.whole': name } },
                { match: { context: { query: rest, operator: 'and' } } },
              ],
            },
          }
        : { term: { 'names.whole': { value: name, boost: 2 } } }
    );
  }
  return clauses;
}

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
    for (const { place } of hits) {
      // A sub-district only by its whole name, as the index suggests it
      if (WHOLE_NAME_LEVELS.has(place.level) && name !== key) continue;
      found.set(place.id, place);
    }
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
  // The typed words as the names' whole field holds them (place_whole); a
  // name in a state's script has no key, so it goes as typed, in lower case
  const whole = key || q.toLowerCase().replace(/\s+/g, ' ');
  let places: Place[] = [];
  let scores = new Map<string, number>();
  try {
    const [main, local] = await Promise.all([
      searchAs('Place suggestions (places)').search({
        index: PLACES_INDEX,
        size: limit * 4,
        _source: false,
        query: {
          function_score: {
            query: {
              bool: {
                should: digits
                  ? [{ prefix: { pincode: { value: q.replace(/\s+/g, ''), boost: 10 } } }]
                  : [
                      { term: { 'names.whole': { value: whole, boost: 25 } } },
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
                // Villages and sub-districts come from the whole-name search
                // beside this one: thousands of them start like any town
                must_not: [{ terms: { level: [...WHOLE_NAME_LEVELS] } }],
              },
            },
            field_value_factor: { field: 'rank', modifier: 'log1p', missing: 1 },
            boost_mode: 'multiply',
          },
        },
      }),
      digits
        ? null
        : searchAs('Place suggestions (villages)').search({
            index: PLACES_INDEX,
            size: 12,
            _source: false,
            query: {
              function_score: {
                query: {
                  bool: {
                    filter: [{ terms: { level: [...WHOLE_NAME_LEVELS] } }],
                    should: wholeNameClauses(whole),
                    minimum_should_match: 1,
                  },
                },
                field_value_factor: { field: 'rank', modifier: 'log1p', missing: 1 },
                boost_mode: 'multiply',
              },
            },
          }),
    ]);
    const hits = [...(main.hits?.hits ?? []), ...(local?.hits?.hits ?? [])] as Array<{
      _id: string;
      _score: number;
    }>;
    places = hits.map((h) => placeById(h._id)).filter((p): p is Place => Boolean(p));
    scores = new Map(hits.map((h) => [h._id, h._score]));
  } catch (err) {
    logger.warn('Place suggestions: the places index failed; suggesting from memory', {
      err: err instanceof Error ? err.message : err,
    });
    places = suggestFromModel(q, limit);
  }
  // A town's own post offices and its tehsil of its name: the town
  places = asTowns(places, scores, asksForSubDistrict(q));
  // Not a place staff rejected in the Places list, and Hybrid only when typed.
  // An entry is a place's label or name, or the text a form keeps for it: a
  // village or tehsil picked in a form ("Bagha Kusmar, Madhubani District,
  // Bihar") is listed under that text, which its label leaves the state out of
  const { rejected } = await placeListDecisions();
  places = places.filter(
    (p) =>
      (p.id !== HYBRID_ID || key.startsWith('hy')) &&
      !rejected.has(placeListKey(p.label)) &&
      !rejected.has(placeListKey(p.name)) &&
      !rejected.has(placeListKey(placeText(p)))
  );
  if (places.length === 0) return [];

  const counts = opts.count ? await opts.count(places).catch(() => null) : null;
  // Names in a state's script ("पुणे") have no key: they're compared as written
  const typedRaw = q.toLowerCase().replace(/\s+/g, ' ');
  const sameName = (name: string) =>
    key ? placeKey(name) === key : name.toLowerCase().replace(/\s+/g, ' ') === typedRaw;
  const ranked = places
    .map((place, i) => ({
      place,
      i,
      count: counts?.get(place.id),
      exact: place.names.some(sameName),
      score: scores.get(place.id) ?? 0,
    }))
    .filter(({ place, count, exact: named }) => {
      // A village or sub-district comes only from the whole-name search: its name is typed
      if (WHOLE_NAME_LEVELS.has(place.level)) return true;
      // A neighbourhood, pincode or area with nothing in it only when typed exactly
      return !MINOR_LEVELS.has(place.level) || named || digits || count === undefined || count > 0;
    })
    .sort((a, b) => {
      if (a.exact !== b.exact) return a.exact ? -1 : 1;
      // A town, district or state before a village, area or pincode of its name
      const la = LESSER_LEVELS.has(a.place.level);
      const lb = LESSER_LEVELS.has(b.place.level);
      if (la !== lb) return la ? 1 : -1;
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
  // Two rows that read the same are one to whoever reads them
  const shownAs = new Set<string>();
  let minor = 0;
  let local = 0;
  for (const { place, count } of ranked) {
    if (out.length >= limit) break;
    if (seen.has(place.id)) continue;
    const reads = `${placeKey(place.label)}|${placeKey(place.kind)}`;
    if (shownAs.has(reads)) continue;
    // A few villages and sub-districts at most, and a few areas and pincodes: they're many and alike
    if (WHOLE_NAME_LEVELS.has(place.level)) {
      if (++local > 3) continue;
    } else if (MINOR_LEVELS.has(place.level) && place.level !== 'locality' && ++minor > 3) continue;
    seen.add(place.id);
    shownAs.add(reads);
    const searches = searchedPlaceOf(place);
    out.push({
      id: place.id,
      name: place.name,
      label: place.label,
      kind: place.kind,
      level: place.level,
      text: placeText(place),
      ...(count !== undefined ? { count } : {}),
      ...(searches ? { searches } : {}),
    });
  }
  return out;
}
