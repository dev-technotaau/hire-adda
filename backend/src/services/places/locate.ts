import { AMBIGUOUS_TOWNS, isIndiaLocationText } from '../../ingest/geo/india-location';
import { resolveIndiaPlace, stateNamed, stateOfCode } from '../../ingest/geo/india-places';
import {
  ABROAD_ID,
  idsWithin,
  INDIA_ID,
  oneDistrictsVillages,
  pincodePlace,
  placeModel,
  RANK,
  REMOTE_ID,
  stateId,
  subDistrictNamePart,
  subDistrictsNamed,
  villagesNamedAs,
  type Place,
} from './model';
import { compactKey, placeKey, placeSlug } from './normalize';
import { asPincode } from './pincodes';

/**
 * Where a job, candidate or company is, as the search indices file it
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every place a record names and every place those are in: a job at
 * "Hinjewadi, Pune" is filed under Hinjewadi, Pune, Pune District,
 * Maharashtra and India (and a job in Noida under Delhi NCR too), so a search
 * for any of them finds it. A job naming only "India" or "Pan India" is filed
 * under India alone ("placeScope: country"), so it shows on India-wide
 * searches and, by the 3 Nov 2026 rule, on no city's or state's unless the
 * searcher asks for pan-India jobs too.
 *
 * Reading the text: each part of "Pune / Mumbai; Remote" ("Pune & Mumbai",
 * "Pune or Mumbai") is read alone, and the parts of "Pune, Mumbai,
 * Bengaluru" ("Pune - Mumbai") one by one, with a state named in them
 * deciding which town is meant ("Aurangabad, Bihar"). A name that holds
 * "and" itself ("Jammu and Kashmir") stays whole.
 */

export type PlaceScope = 'locality' | 'city' | 'district' | 'state' | 'country' | 'none';

const SCOPE_ORDER: Record<PlaceScope, number> = {
  none: 0,
  country: 1,
  state: 2,
  district: 3,
  city: 4,
  locality: 5,
};

export interface PlaceFields {
  /** Every place it is in, and its regions; "remote" and "abroad" too */
  placeIds: string[];
  /** The most precise place it names */
  placeScope: PlaceScope;
  /** ISO codes of the countries it is in */
  placeCountries: string[];
  /** Its cities, for the Location filter's counts */
  placeCityIds: string[];
  /** Its states, for the Location filter's counts */
  placeStateIds: string[];
}

const REMOTE_RE =
  /\b(remote|work\s*from\s*home|wfh|work\s*from\s*anywhere|telecommut\w*|home[\s-]based)\b/i;
const REMOTE_ALL = new RegExp(REMOTE_RE.source, 'gi');

/** Where a text splits into places read alone: "/", ";", "|", "or", "and", "&", "+" */
const SEGMENT_SPLIT = /[/;|\n]|\s+\+\s+|\s+(?:or|and)\s+|\s*&\s*/i;
/** The joining words alone ("Pune or Mumbai", "Pune & Mumbai", "Pune + Mumbai") */
export const JOINED = /\s+(?:or|and)\s+|\s*&\s*|\s+\+\s+/i;
/** Where an Indian address splits into parts: commas, and dashes between spaces */
const PART_SPLIT = /,|\s[-–]\s/;
/** A joining word inside a name, hidden while the text is split */
const KEPT_AND = '~and~';

let joinedNames: { model: ReturnType<typeof placeModel>; re: RegExp | null } | null = null;

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The names that hold "and" or "&" themselves ("Jammu and Kashmir", "Trinidad & Tobago") */
function joinedNamesRe(): RegExp | null {
  const m = placeModel();
  if (joinedNames?.model === m) {
    return joinedNames.re;
  }
  const patterns = new Set<string>();
  for (const place of m.byId.values()) {
    for (const name of place.names) {
      if (!/\sand\s|&/i.test(name)) {
        continue;
      }
      const words = name
        .split(/\s+and\s+|\s*&\s*/i)
        .map((w) => w.trim())
        .filter(Boolean);
      if (words.length >= 2) {
        patterns.add(
          words.map((w) => escapeRe(w).replace(/\s+/g, '\\s+')).join('\\s*(?:\\band\\b|&)\\s*')
        );
      }
    }
  }
  const alternatives = [...patterns].sort((a, b) => b.length - a.length).join('|');
  const re = alternatives
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'giu')
    : null;
  joinedNames = { model: m, re };
  return re;
}

/**
 * A text split where `separators` say ("Pune & Mumbai": "Pune", "Mumbai"),
 * a name that holds "and" itself kept whole ("Jammu and Kashmir").
 */
export function splitJoined(text: string, separators: RegExp = JOINED): string[] {
  const names = joinedNamesRe();
  const kept = names
    ? text.replace(names, (name) => name.replace(/\s*(?:\band\b|&)\s*/gi, KEPT_AND))
    : text;
  return kept
    .split(separators)
    .map((part) => part.split(KEPT_AND).join(' and ').trim())
    .filter(Boolean);
}

/** A text's remote-work words taken out ("Remote Bangalore": remote, "Bangalore") */
export function withoutRemoteWords(text: string): { remote: boolean; rest: string } {
  if (!REMOTE_RE.test(text)) {
    return { remote: false, rest: text };
  }
  return {
    remote: true,
    rest: text
      .replace(REMOTE_ALL, ' ')
      .replace(/^[\s\-–,:()]+|[\s\-–,:()]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  };
}
const INDIA_RE =
  /\b(pan[\s-]?india|all\s+india|anywhere\s+in\s+india|across\s+india|india|bharat)\b/i;
/** Parts of an address that name no place */
const NOISE_PART = /^(india|in|ind|bharat|pan[\s-]?india|all\s+india|anywhere\s+in\s+india)$/i;

const scopeOf = (place: Place): PlaceScope => {
  switch (place.level) {
    case 'locality':
    case 'area':
    case 'pincode':
    case 'village':
      return 'locality';
    case 'city':
      return place.country === 'IN' ? 'city' : 'none';
    case 'district':
    case 'subdistrict':
      return 'district';
    case 'state':
    case 'region':
      return 'state';
    case 'country':
      return place.id === INDIA_ID ? 'country' : 'none';
    default:
      return 'none';
  }
};

/** A whole name the model knows as one Indian place (its own name, unambiguous), for bare names the resolver doesn't read ("Raigad", "Paderu") */
function knownIndianPlace(text: string, state: string | null): Place | null {
  const key = placeKey(text);
  if (key.length < 4 || AMBIGUOUS_TOWNS.has(key)) {
    return null;
  }
  const hits = (placeModel().byKey.get(key) ?? []).filter(
    (h) =>
      h.own &&
      h.place.country === 'IN' &&
      (h.place.level === 'city' || h.place.level === 'district') &&
      (!state || h.place.state === state)
  );
  if (hits.length === 0) {
    return null;
  }
  const cities = hits.filter((h) => h.place.level === 'city');
  if (cities.length === 1) {
    return cities[0].place;
  }
  // One hub or headquarters among small towns of its name: that one ("Raigarh")
  const major = cities.filter((h) => h.place.rank >= RANK.headquarters);
  if (major.length === 1) {
    return major[0].place;
  }
  return hits.length === 1 ? hits[0].place : null;
}

/** The town, neighbourhood or district one part of an Indian address names. */
function indianPlaceOfPart(part: string, state: string | null): Place | null {
  const m = placeModel();
  const pin = asPincode(part);
  if (pin) {
    return pincodePlace(pin);
  }
  const district = /^(.+?)\s+(?:district|dist\.?)$/i.exec(part)?.[1];
  if (district) {
    if (state) {
      return m.districtIn.get(`${state}|${compactKey(district)}`) ?? null;
    }
    const hits = (m.byCompact.get(compactKey(district)) ?? []).filter(
      (h) => h.place.level === 'district'
    );
    return hits.length === 1 ? hits[0].place : null;
  }
  // "Phulpur Tehsil", "Taluka Haveli": the one sub-district of the name (in the state named)
  const subName = subDistrictNamePart(part);
  if (subName) {
    const subs = subDistrictsNamed(subName).filter((p) => !state || p.state === state);
    return subs.length === 1 ? subs[0] : null;
  }
  // A town of the state named alongside ("Aurangabad, Bihar"), before the resolver's guess
  if (state) {
    const town = m.cityIn.get(`${state}|${compactKey(part)}`);
    if (town) {
      return town;
    }
  }
  const resolved = resolveIndiaPlace(state ? `${part}, ${state}` : part);
  if (resolved?.city && resolved.state) {
    if (resolved.within) {
      const city = m.cityIn.get(`${resolved.state}|${compactKey(resolved.within)}`);
      const locality = city ? m.byId.get(`${city.id}.${placeSlug(resolved.city)}`) : undefined;
      if (locality) {
        return locality;
      }
      if (city) {
        return city;
      }
    }
    if (resolved.city === 'Delhi NCR') {
      return m.byId.get(`${INDIA_ID}.region.delhi-ncr`) ?? null;
    }
    const town = m.cityIn.get(`${resolved.state}|${compactKey(resolved.city)}`);
    if (town) {
      return town;
    }
  }
  return knownIndianPlace(part, state);
}

/** The district a place is or is in ("in.uttar-pradesh.lucknow-district" for Lucknow), or null */
const districtIdOf = (place: Place): string | null =>
  place.level === 'district'
    ? place.id
    : (place.parents.find((id) => id.endsWith('-district')) ?? null);

/**
 * The sub-district or village one part of an address names, read only
 * where the address says where to look: inside a place named alongside (a
 * district, or a town's or pincode's district), else in the state named.
 * A bare village name says too little: "Rampur" is thousands of villages.
 */
function localPlaceOfPart(
  part: string,
  context: readonly Place[],
  state: string | null
): Place | null {
  const within = context.filter((p) => p.country === 'IN' && p.level !== 'country');
  const fits = (p: Place) =>
    within.length > 0
      ? within.some((w) => {
          const district = districtIdOf(w);
          return p.parents.includes(w.id) || (district !== null && p.parents.includes(district));
        })
      : state !== null && p.state === state;
  const subs = subDistrictsNamed(part).filter(fits);
  if (subs.length === 1) {
    return subs[0];
  }
  return oneDistrictsVillages(villagesNamedAs(part).filter(fits))[0] ?? null;
}

/** The places of a segment in India ("Pune, Maharashtra", "Pune, Mumbai", "Pune - Mumbai", "India"). */
function indianPlacesOf(segment: string): Place[] {
  const m = placeModel();
  const parts = segment
    .split(PART_SPLIT)
    .map((p) => p.trim())
    .filter((p) => p && !NOISE_PART.test(p));
  let state: string | null = null;
  for (const part of parts) {
    const named = stateNamed(part) ?? (/^[A-Z]{2}$/.test(part) ? stateOfCode(part) : null);
    if (named) {
      state = named;
    }
  }
  const places: Place[] = [];
  const unread: string[] = [];
  for (const part of parts) {
    if (stateNamed(part) || (/^[A-Z]{2}$/.test(part) && stateOfCode(part))) {
      continue;
    }
    const place = indianPlaceOfPart(part, state);
    if (!place) {
      unread.push(part);
    } else if (!places.some((p) => p.id === place.id)) {
      places.push(place);
    }
  }
  // Parts no town answers: a sub-district or village of the places named
  // alongside ("Kakori, Lucknow"), or of the state ("Kothimir, Telangana")
  const context = [...places];
  for (const part of unread) {
    const place = localPlaceOfPart(part, context, state);
    if (place && !places.some((p) => p.id === place.id)) {
      places.push(place);
    }
  }
  if (places.length === 0 && state) {
    const statePlace = m.byId.get(stateId(state));
    if (statePlace) {
      places.push(statePlace);
    }
  }
  if (places.length === 0) {
    places.push(m.india);
  }
  return places;
}

/** Places outside India a segment names: its country, and its city when the model knows it. */
function worldPlacesOf(segment: string): Place[] {
  const m = placeModel();
  const parts = segment
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const found: Place[] = [];
  let country: Place | undefined;
  for (const part of [...parts].reverse()) {
    country = (m.byKey.get(placeKey(part)) ?? []).find(
      (h) => h.place.level === 'country' && h.place.id !== INDIA_ID
    )?.place;
    if (country) {
      break;
    }
  }
  const first = parts[0];
  const city = first
    ? (m.byKey.get(placeKey(first)) ?? []).find(
        (h) =>
          h.place.level === 'city' &&
          h.place.country !== 'IN' &&
          (!country || h.place.country === country.country)
      )?.place
    : undefined;
  if (city) {
    found.push(city);
  } else if (country) {
    found.push(country);
  }
  return found;
}

/** The places a location text names, and whether it says the work is remote. */
export function placesInText(text: string | null | undefined): {
  places: Place[];
  remote: boolean;
} {
  const places: Place[] = [];
  let remote = false;
  if (!text?.trim()) {
    return { places, remote };
  }
  for (const raw of splitJoined(text, SEGMENT_SPLIT)) {
    let segment = raw.trim();
    if (!segment) {
      continue;
    }
    if (REMOTE_RE.test(segment)) {
      remote = true;
      segment = segment
        .replace(REMOTE_ALL, ' ')
        .replace(/^[\s\-–,:()]+|[\s\-–,:()]+$/g, '')
        .trim();
      if (!segment) {
        continue;
      }
    }
    const firstPart = segment.split(PART_SPLIT)[0]?.trim() ?? '';
    const india =
      isIndiaLocationText(segment) ||
      INDIA_RE.test(segment) ||
      Boolean(asPincode(firstPart)) ||
      Boolean(knownIndianPlace(firstPart, null));
    const found = india ? indianPlacesOf(segment) : worldPlacesOf(segment);
    for (const place of found) {
      if (!places.some((p) => p.id === place.id)) {
        places.push(place);
      }
    }
  }
  return { places, remote };
}

/**
 * True when a location text says all of India ("Pan India", "Remote -
 * India") rather than a place in it: `placesInText` also gives India for an
 * Indian address it can't place ("Kalyani Nagar, India").
 */
export function saysAllOfIndia(text: string | null | undefined): boolean {
  if (!text?.trim()) {
    return false;
  }
  const india = new Set(placeModel().india.names.map((n) => placeKey(n)));
  const parts = text
    .replace(REMOTE_ALL, ' ')
    .split(/[,/;|\n()]+|\s[-–]\s/)
    .map((p) => p.replace(/^[\s\-–:]+|[\s\-–:]+$/g, '').trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => NOISE_PART.test(p) || india.has(placeKey(p)));
}

/** The index fields of a set of places (and whether the work is remote). */
export function placeFieldsOf(
  places: readonly Place[],
  opts: { remote?: boolean } = {}
): PlaceFields {
  const ids = new Set<string>();
  const countries = new Set<string>();
  const cities = new Set<string>();
  const states = new Set<string>();
  let scope: PlaceScope = 'none';
  for (const place of places) {
    for (const id of idsWithin(place)) {
      ids.add(id);
    }
    if (place.country) {
      countries.add(place.country);
    }
    if (place.country && place.country !== 'IN') {
      ids.add(ABROAD_ID);
    }
    const s = scopeOf(place);
    if (SCOPE_ORDER[s] > SCOPE_ORDER[scope]) {
      scope = s;
    }
    if (place.country === 'IN') {
      if (place.level === 'city') {
        cities.add(place.id);
      } else if (place.level === 'locality' && place.parents[0]) {
        cities.add(place.parents[0]);
      }
      for (const id of [place.id, ...place.parents]) {
        if (/^in\.[a-z0-9-]+$/.test(id) && id !== `${INDIA_ID}.region`) {
          states.add(id);
        }
      }
    }
  }
  if (opts.remote) {
    ids.add(REMOTE_ID);
  }
  return {
    placeIds: [...ids],
    placeScope: scope,
    placeCountries: [...countries],
    placeCityIds: [...cities],
    placeStateIds: [...states],
  };
}

/** A job's place fields: its location, its other locations, and whether it is remote. */
export function jobPlaces(job: {
  location?: string | null;
  additionalLocations?: readonly string[] | null;
  isRemote?: boolean | null;
  workMode?: string | null;
}): PlaceFields {
  const places: Place[] = [];
  let remote = Boolean(job.isRemote) || job.workMode === 'REMOTE';
  for (const text of [job.location ?? '', ...(job.additionalLocations ?? [])]) {
    const found = placesInText(text);
    remote ||= found.remote;
    for (const place of found.places) {
      if (!places.some((p) => p.id === place.id)) {
        places.push(place);
      }
    }
  }
  return placeFieldsOf(places, { remote });
}

/** Where a person or company is from structured address fields, as places. */
function addressPlaces(address: {
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
}): Place[] {
  const m = placeModel();
  const places: Place[] = [];
  const add = (place: Place | null | undefined) => {
    if (place && !places.some((p) => p.id === place.id)) {
      places.push(place);
    }
  };
  const country = address.country?.trim();
  const inIndia = !country || /^(india|in|ind|bharat)$/i.test(country);
  if (!inIndia) {
    for (const place of placesInText([address.city, country].filter(Boolean).join(', ')).places) {
      add(place);
    }
    return places;
  }
  const pin = address.pincode ? asPincode(address.pincode) : null;
  if (pin) {
    add(pincodePlace(pin));
  }
  const state = address.state ? stateNamed(address.state) : null;
  if (address.city?.trim()) {
    const town = state ? m.cityIn.get(`${state}|${compactKey(address.city)}`) : undefined;
    if (town) {
      add(town);
    } else {
      for (const place of placesInText(state ? `${address.city}, ${state}` : address.city).places) {
        add(place);
      }
    }
  } else if (state) {
    add(m.byId.get(stateId(state)));
  }
  return places;
}

/**
 * A candidate's places: where they live (current location, address,
 * pincode) and where they would work (preferred locations; "Anywhere in
 * India" is all of India, "Remote" remote work).
 */
export function candidatePlaces(profile: {
  currentLocation?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
  preferredLocations?: readonly string[] | null;
}): { lives: PlaceFields; prefers: PlaceFields; anywhereInIndia: boolean } {
  const lives: Place[] = [];
  let livesRemote = false;
  const current = placesInText(profile.currentLocation);
  livesRemote = current.remote;
  for (const place of [...current.places, ...addressPlaces(profile)]) {
    if (!lives.some((p) => p.id === place.id)) {
      lives.push(place);
    }
  }
  const prefers: Place[] = [];
  let prefersRemote = false;
  for (const text of profile.preferredLocations ?? []) {
    const found = placesInText(text);
    prefersRemote ||= found.remote;
    for (const place of found.places) {
      if (!prefers.some((p) => p.id === place.id)) {
        prefers.push(place);
      }
    }
  }
  return {
    lives: placeFieldsOf(lives, { remote: livesRemote }),
    prefers: placeFieldsOf(prefers, { remote: prefersRemote }),
    // "Anywhere in India", "Pan India": open to every Indian city
    anywhereInIndia: prefers.some((p) => p.id === INDIA_ID),
  };
}

/** A company's places: its address, head office and office locations. */
export function companyPlaces(company: {
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
  headquarters?: string | null;
  locations?: readonly string[] | null;
}): PlaceFields {
  const places: Place[] = [];
  let remote = false;
  const add = (place: Place) => {
    if (!places.some((p) => p.id === place.id)) {
      places.push(place);
    }
  };
  for (const place of addressPlaces(company)) {
    add(place);
  }
  for (const text of [company.headquarters ?? '', ...(company.locations ?? [])]) {
    const found = placesInText(text);
    remote ||= found.remote;
    found.places.forEach(add);
  }
  return placeFieldsOf(places, { remote });
}
