import { stateOfCode } from '../../ingest/geo/india-places';
import { JOINED, placesInText, splitJoined, withoutRemoteWords } from './locate';
import {
  areaPlace,
  HYBRID_ID,
  INDIA_ID,
  oneDistrictsVillages,
  pincodePlace,
  placeById,
  placeModel,
  RANK,
  stateId,
  subDistrictNamePart,
  subDistrictsNamed,
  villagesNamedAs,
  type NameHit,
  type Place,
} from './model';
import { compactKey, placeKey } from './normalize';
import { heldPlaceListDecisions, placeListKey } from './list-decisions';
import { allPincodes, asPincode } from './pincodes';

/**
 * What a location box's entry means
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A picked suggestion arrives as its place id; text typed and searched is
 * read here: "India" or "Pan India" is all of India, "Maharashtra" or "MH"
 * the state, "Raigad" or "Pune District" the district, "Bombay" Mumbai,
 * "411057" its district, "Remote" remote jobs, "Hybrid" the hybrid work
 * mode, "maharastra" Maharashtra (search pages only, saying so). Written
 * the way people write: "Pune Maharashtra", "Hinjewadi Pune", "Noida UP",
 * "Pune 411057", "near Pune", "Pune area", "Pune or Mumbai", "Remote
 * Bangalore", "Hybrid - Pune"; "Anywhere" asks for no place. Text no place
 * answers is searched as before: as words of the address.
 */

export interface PlaceRequest {
  /** Each entry typed or picked, "|"-separated ("Pune|wakad") */
  location?: string | null;
  /** The picked entries' place ids, aligned with `location` ("" for text typed) */
  place?: string | null;
}

export interface ResolvedPlace {
  place: Place;
  /** What was typed or picked for it */
  text: string;
  /** Typed with a spelling mistake: the place it was taken for */
  corrected?: boolean;
  /** Picked from the suggestions (an id) rather than typed */
  picked: boolean;
}

export interface PlaceResolution {
  places: ResolvedPlace[];
  /** Typed entries no place answers: searched as words of the address, as before */
  unresolved: string[];
  /** "Hybrid" asked for: the hybrid work mode, not a place */
  hybrid: boolean;
  /** Every entry typed rather than picked (each also matches as words, so none finds less than before) */
  typed: string[];
}

/** Entries of a "|"-separated list, trimmed, empties kept (they align picks with texts) */
const entries = (value: string | null | undefined): string[] =>
  value === null || value === undefined || value === ''
    ? []
    : value.split('|').map((v) => v.trim());

/** At most this many places in one search */
export const MAX_PLACES = 10;

/**
 * Which of several places a name points at. Its own name beats an old name
 * or a nickname ("Ernakulam" is the district; the hub spelling makes it
 * Kochi too). Then a city or town ("Pune", "Delhi"), a state over its
 * namesake district ("Lakshadweep"), and every town of the same name
 * ("Aurangabad": Maharashtra's and Bihar's).
 */
const LEVEL_ORDER: Record<string, number> = {
  city: 0,
  locality: 1,
  state: 2,
  region: 3,
  district: 4,
  subdistrict: 5,
  country: 6,
  remote: 7,
  abroad: 8,
  hybrid: 9,
  pincode: 10,
  area: 11,
  village: 12,
};

function choose(found: readonly NameHit[]): Place[] {
  if (found.length === 0) return [];
  // A sub-district's name is the last a name means: a town, district or
  // state known by it, even by an old name, is meant first ("Gurgaon" is
  // Gurugram, not the tehsil LGD still calls Gurgaon)
  const others = found.filter((h) => h.place.level !== 'subdistrict');
  const hits = others.length > 0 ? others : found;
  const own = hits.filter((h) => h.own);
  const pool = (own.length ? own : hits).map((h) => h.place);
  // India's own places before the world's ("Hyderabad", not one abroad)
  const indian = pool.filter((p) => p.country === 'IN' || p.country === '');
  const candidates = indian.length ? indian : pool;
  const best = Math.min(...candidates.map((p) => LEVEL_ORDER[p.level] ?? 99));
  let chosen = candidates
    .filter((p) => (LEVEL_ORDER[p.level] ?? 99) === best)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 4);
  // A hub city's name is the hub, not the small towns elsewhere that share it
  if (chosen.some((p) => p.level === 'city' && p.rank >= RANK.hub)) {
    chosen = chosen.filter((p) => p.rank >= RANK.headquarters);
  }
  // A district beats a small town of its name ("Raigad"); a city or a
  // district's headquarters beats its district ("Pune", "Satara")
  const districts = candidates.filter((p) => p.level === 'district');
  if (
    chosen[0]?.level === 'city' &&
    districts.length > 0 &&
    chosen.every((p) => p.rank < RANK.headquarters)
  ) {
    return districts.sort((a, b) => b.rank - a.rank).slice(0, 4);
  }
  // A big town's old name that is another town's own name ("Bijapur":
  // Chhattisgarh's, and Karnataka's, now Vijayapura) names both
  if (own.length > 0 && chosen[0]?.level === 'city') {
    for (const { place, own: itsOwn } of hits) {
      if (itsOwn || place.level !== 'city' || place.rank < RANK.headquarters) continue;
      if (chosen.length >= 4) break;
      const related = chosen.some(
        (c) => c.id === place.id || place.parents.includes(c.id) || c.parents.includes(place.id)
      );
      if (!related) chosen.push(place);
    }
  }
  return chosen;
}

/** The places of a list that no other in it is inside ("Hinjewadi, Pune": Hinjewadi) */
function innermost(places: readonly Place[]): Place[] {
  return places.filter((p) => !places.some((q) => q !== p && q.parents.includes(p.id)));
}

let areaNames: Map<string, { pincode: string; area: string } | null> | null = null;

/** A post-office area by its name, when only one pincode has it ("Gachibowli") */
function areaNamed(text: string): Place | null {
  if (!areaNames) {
    areaNames = new Map();
    for (const info of allPincodes()) {
      for (const area of info.areas) {
        const key = placeKey(area);
        if (key.length < 5) continue;
        const had = areaNames.get(key);
        if (had === undefined) areaNames.set(key, { pincode: info.pincode, area });
        else if (had && had.pincode !== info.pincode) areaNames.set(key, null);
      }
    }
  }
  const hit = areaNames.get(placeKey(text));
  if (!hit) return null;
  const pincode = pincodePlace(hit.pincode);
  return pincode ? areaPlace(pincode, hit.area) : null;
}

let branchNames: Map<string, Array<{ pincode: string; branch: string }>> | null = null;

/** The branch post offices of a name ("Kothimir"), each as an area of its pincode */
function branchesNamed(text: string): Place[] {
  if (!branchNames) {
    branchNames = new Map();
    for (const info of allPincodes()) {
      for (const branch of info.branches) {
        const key = placeKey(branch);
        if (key.length < 4) continue;
        const list = branchNames.get(key) ?? [];
        list.push({ pincode: info.pincode, branch });
        branchNames.set(key, list);
      }
    }
  }
  const out: Place[] = [];
  for (const { pincode, branch } of branchNames.get(placeKey(text)) ?? []) {
    const place = pincodePlace(pincode);
    if (place) out.push(areaPlace(place, branch));
  }
  return out;
}

/**
 * Edit distance: letters added, dropped or changed, and two side by side
 * swapped ("pnue": one slip from "pune"); stops once it exceeds `max`.
 */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, before[j - 2] + 1);
      }
      cur[j] = d;
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    before = prev;
    prev = cur;
  }
  return prev[b.length];
}

const inIndia = (place: Place) => place.country === 'IN' || place.country === '';

/**
 * The places a misspelt name was meant to be ("maharastra" → Maharashtra):
 * the nearest names, India's before the world's, the most prominent of
 * those ("puen" is Pune, not the town of Pen; "chenai" Chennai alone). A
 * place abroad only for a slip of one letter ("Dubay"): "Benares" is no
 * "Belarus".
 */
function closest(text: string): Place[] {
  const key = placeKey(text);
  if (key.length < 4) return [];
  const max = key.length <= 6 ? 1 : 2;
  const near: Array<{ hit: NameHit; d: number }> = [];
  for (const [name, hits] of placeModel().byKey) {
    if (name[0] !== key[0] || Math.abs(name.length - key.length) > max) continue;
    const d = distance(key, name, max);
    if (d > max) continue;
    for (const hit of hits) {
      if (inIndia(hit.place) || d <= 1) near.push({ hit, d });
    }
  }
  if (near.length === 0) return [];
  const nearest = Math.min(...near.map(({ d }) => d));
  let at = near.filter(({ d }) => d === nearest).map(({ hit }) => hit);
  const indian = at.filter((h) => inIndia(h.place));
  if (indian.length > 0) at = indian;
  const top = Math.max(...at.map((h) => h.place.rank));
  return choose(at.filter((h) => h.place.rank === top));
}

/** What one typed entry means */
export interface PlaceTextReading {
  places: Place[];
  /** "Hybrid": the hybrid work mode, with any place written alongside */
  hybrid?: boolean;
  /** A spelling mistake read as the place meant */
  corrected?: boolean;
  /** "Anywhere", "Any location": no place asked for */
  anywhere?: boolean;
}

/** States' codes that are words when written small */
const CODE_WORDS = new Set(['as', 'an', 'or']);

/** "Anywhere", "Any location", "All locations" (as placeKey writes them): no place */
const ANYWHERE =
  /^(?:any ?where(?: in the world)?|every ?where|any|all|any (?:location|locations|place|places|city|cities)|all (?:location|locations|places|cities)|no preference|open to (?:any|all) locations?|location flexible|flexible|not specified|n a)$/;

/** Separators that make a text several places or a place and its parts */
const SEPARATED = /,|;|\/|\s[-–]\s|\s(?:or|and)\s|&|\+/i;

const trimSeparators = (text: string) =>
  text
    .replace(/\(\s*\)/g, ' ')
    .replace(/^[\s\-–,:;/|()]+|[\s\-–,:;/|()]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** "Hybrid - Pune", "Pune (Hybrid)": the text without its hybrid words, or null */
function withoutHybridWords(text: string): string | null {
  if (!/\bhybrid\b/i.test(text)) return null;
  return trimSeparators(
    text.replace(/\bhybrid(?:\s+(?:work(?:ing)?|mode|model|role|roles|job|jobs|office))?\b/gi, ' ')
  );
}

/** A pincode written with a place ("Pune 411057", "411057, Pune"): both parts, or null */
function withoutPincode(text: string): { pin: string; rest: string } | null {
  const match = /(?<!\d)(\d{3})\s?(\d{3})(?!\d)/.exec(text);
  const pin = match ? asPincode(`${match[1]}${match[2]}`) : null;
  if (!match || !pin) return null;
  const rest = trimSeparators(
    `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(
      /\s*,\s*,/g,
      ','
    )
  );
  return { pin, rest };
}

const LEADING_WORDS =
  /^(?:near(?:by)?|around|in|at|within|close to|located in|based (?:in|at|out of)|from|location|loc|place|city of|town of)\s+/i;
const TRAILING_WORDS =
  /\s+(?:city|town|area|areas|region|metro|metropolitan(?: region| area)?|surroundings?|side|vicinity|outskirts|suburbs?|and nearby|& nearby|nearby|and around|& around|only|location|locations|onwards?|\(?(?:east|west|north|south|central|e|w)\)?|(?:phase|stage)\s*[0-9ivx]+(?:\s*(?:&|and|,|\/)\s*[0-9ivx]+)*)$/i;

/**
 * The words around a place's name taken off: "near Pune", "in Mumbai",
 * "Bangalore city", "Pune area", "Andheri East", "Hinjewadi Phase 1 & 2"
 */
function withoutPlaceWords(text: string): string {
  let rest = text.replace(/[.:;]+$/, '').trim();
  for (let i = 0; i < 3; i++) {
    const next = rest.replace(LEADING_WORDS, '').replace(TRAILING_WORDS, '').trim();
    if (next === rest) break;
    rest = next;
  }
  return rest;
}

/** Every place a whole name points at, its own names and others */
function namedExactly(text: string): NameHit[] {
  const m = placeModel();
  const hits = [...(m.byKey.get(placeKey(text)) ?? [])];
  for (const hit of m.byCompact.get(compactKey(text)) ?? []) {
    if (!hits.some((h) => h.place.id === hit.place.id)) hits.push(hit);
  }
  return hits;
}

const LARGE_LEVELS = new Set(['city', 'district', 'state', 'region']);

/**
 * Words written without commas: a place and a place it is in ("Pune
 * Maharashtra", "Hinjewadi Pune", "Noida UP", "Chennai Tamil Nadu",
 * "Kothrud Pune"), one written back to front ("Sector 62 Noida"), or two
 * places side by side ("Pune Mumbai").
 */
function placesInWords(text: string): Place[] {
  const m = placeModel();
  const words = text.replace(/[()]/g, ' ').trim().split(/\s+/);
  // "…, India" at the end names nothing more
  while (words.length > 1 && /^(?:india|bharat|ind)$/i.test(words[words.length - 1])) words.pop();
  if (words.length === 0 || words.length > 8) return [];
  if (words.length < 2) return choose(namedExactly(words[0]));
  // The place a tail names, as the one the head is in
  const outerOf = (tail: string): Place[] => {
    const code = /^[a-z]{2}$/i.test(tail) ? stateOfCode(tail) : null;
    const state = code ? m.byId.get(stateId(code)) : undefined;
    if (state) return [state];
    return namedExactly(tail)
      .map((h) => h.place)
      .filter((p) => LARGE_LEVELS.has(p.level) && inIndia(p));
  };
  const inside = (place: Place, outer: Place) =>
    place.parents.includes(outer.id) || place.regions.includes(outer.id);
  for (let i = words.length - 1; i >= 1; i--) {
    const head = words.slice(0, i).join(' ');
    const tail = words.slice(i).join(' ');
    const outer = outerOf(tail);
    if (outer.length === 0) continue;
    // "Andheri East Mumbai": Andheri
    const bareHead = withoutPlaceWords(head);
    const named = [...namedExactly(head), ...(bareHead !== head ? namedExactly(bareHead) : [])];
    const hits = named.filter((h) => outer.some((o) => inside(h.place, o)));
    if (hits.length > 0) return choose(hits);
    // A post-office area of the place ("Kothrud Pune")
    const area = areaNamed(head);
    if (
      area &&
      outer.some(
        (o) =>
          inside(area, o) ||
          o.parents.some((p) => area.parents.includes(p) && p.endsWith('-district'))
      )
    ) {
      return [area];
    }
    // A village of the place ("Bagha Kusmar Madhubani"), else a branch post
    // office of it ("Kothimir Asifabad"): in it, or in its district
    const within = (p: Place) =>
      outer.some(
        (o) =>
          inside(p, o) || o.parents.some((id) => p.parents.includes(id) && id.endsWith('-district'))
      );
    const villages = oneDistrictsVillages(villagesNamedAs(bareHead).filter(within));
    if (villages.length > 0) return villages;
    const branches = branchesNamed(bareHead).filter(within);
    if (branches.length > 0) return branches.slice(0, 4);
  }
  for (let i = 1; i < words.length; i++) {
    const head = words.slice(0, i).join(' ');
    const tail = words.slice(i).join(' ');
    // Written back to front ("Sector 62 Noida": "Noida Sector 62")
    const reversed = choose(m.byKey.get(placeKey(`${tail} ${head}`)) ?? []);
    if (reversed.length > 0) return reversed;
  }
  // Two places side by side ("Pune Mumbai"): both, when each is a whole name
  for (let i = 1; i < words.length; i++) {
    const first = choose(namedExactly(words.slice(0, i).join(' ')));
    const second = choose(namedExactly(words.slice(i).join(' ')));
    const both = [...first, ...second];
    if (first.length > 0 && second.length > 0 && both.every((p) => LARGE_LEVELS.has(p.level))) {
      return innermost(both);
    }
  }
  return [];
}

/** What one typed entry means: places, "Hybrid", or nothing (searched as words) */
export function resolvePlaceText(
  text: string,
  opts: { correct?: boolean; viaMerge?: boolean } = {}
): PlaceTextReading {
  const typed = text.trim();
  if (!typed) return { places: [] };
  const m = placeModel();
  const pin = asPincode(typed);
  if (pin) {
    const place = pincodePlace(pin);
    return { places: place ? [place] : [] };
  }
  // A state's code ("MH", "up"), but not one that is a word ("as", "or");
  // "UK" is also the United Kingdom
  if (
    /^[A-Z]{2}$/.test(typed) ||
    (/^[a-z]{2}$/i.test(typed) && !CODE_WORDS.has(typed.toLowerCase()))
  ) {
    const state = stateOfCode(typed);
    const place = state ? m.byId.get(stateId(state)) : undefined;
    if (place) {
      const countries = (m.byKey.get(placeKey(typed)) ?? [])
        .map((h) => h.place)
        .filter((p) => p.level === 'country');
      return { places: [place, ...countries] };
    }
  }
  let found = choose(m.byKey.get(placeKey(typed)) ?? []);
  if (found.length === 0) {
    // "Anywhere", "Any location": no place asked for
    if (ANYWHERE.test(placeKey(typed))) return { places: [], anywhere: true };
    // "Hybrid - Pune": the hybrid work mode, and the place
    const notHybrid = withoutHybridWords(typed);
    if (notHybrid !== null) {
      return { ...(notHybrid ? resolvePlaceText(notHybrid, opts) : { places: [] }), hybrid: true };
    }
    // "Pune 411057": the place written, else its pincode's
    const pinned = withoutPincode(typed);
    if (pinned) {
      const read = pinned.rest ? resolvePlaceText(pinned.rest, opts) : null;
      if (read && read.places.length > 0) return read;
      const place = pincodePlace(pinned.pin);
      if (place) return { places: [place] };
    }
  }
  if (found.length === 0 && SEPARATED.test(typed)) {
    const read = placesInText(typed);
    const places = [...read.places];
    if (read.remote) places.unshift(m.remote);
    // "India" read from words that never said it isn't a find
    found = innermost(places.filter((p) => p.id !== INDIA_ID || /\b(india|bharat)\b/i.test(typed)));
  }
  if (found.length === 0) found = choose(m.byCompact.get(compactKey(typed)) ?? []);
  if (found.length === 0) {
    // "near Pune", "in Mumbai", "Bangalore city", "Pune area"
    const bare = withoutPlaceWords(typed);
    if (bare && bare !== typed) {
      const read = resolvePlaceText(bare, opts);
      if (read.places.length > 0 || read.anywhere) return read;
    }
    // "Remote Bangalore", "pan India remote": remote work, and the place
    const notRemote = withoutRemoteWords(typed);
    if (notRemote.remote && notRemote.rest && notRemote.rest !== typed) {
      const read = resolvePlaceText(notRemote.rest, opts);
      if (read.places.length > 0) return { ...read, places: [m.remote, ...read.places] };
    }
  }
  if (found.length === 0) {
    const area = areaNamed(typed);
    if (area) found = [area];
  }
  // "Phulpur Taluka", "Tehsil Phulpur": the sub-district, whatever its state calls it
  if (found.length === 0) {
    const name = subDistrictNamePart(typed);
    if (name) found = choose(subDistrictsNamed(name).map((place) => ({ place, own: true })));
  }
  // A spelling staff merged in the Places list: the entry it was merged into
  // ("Banglore" → "Bengaluru, Karnataka"), read as that entry reads
  if (found.length === 0 && !opts.viaMerge) {
    const target = heldPlaceListDecisions().merged.get(placeListKey(typed));
    if (target && placeListKey(target) !== placeListKey(typed)) {
      found = resolvePlaceText(target, { viaMerge: true }).places;
    }
  }
  // "Pune Maharashtra", "Hinjewadi Pune", "Noida UP", "Pune Mumbai"
  if (found.length === 0) found = placesInWords(typed);
  let corrected = false;
  // Numbers ("Sector 62") are never corrected to another
  const correctable = Boolean(opts.correct) && !/\d/.test(typed);
  // A village, when one district holds every village of the name ("Bagha
  // Kusmar"); but where spelling is corrected, a big town misspelt as some
  // village is spelt is the town ("Hydrabad")
  if (found.length === 0) {
    const villages = oneDistrictsVillages(villagesNamedAs(withoutPlaceWords(typed)));
    const meant =
      villages.length > 0 && correctable
        ? closest(typed).filter((p) => p.rank >= RANK.headquarters)
        : [];
    found = meant.length > 0 ? meant : villages;
    corrected = meant.length > 0;
  }
  if (found.length === 0 && correctable) {
    found = closest(typed);
    corrected = found.length > 0;
  }
  if (found.some((p) => p.id === HYBRID_ID)) {
    return { places: found.filter((p) => p.id !== HYBRID_ID), hybrid: true };
  }
  return { places: found, ...(corrected ? { corrected } : {}) };
}

/**
 * Every entry of a location box: picked ids where `place` gives them (aligned
 * with `location`'s entries), the rest read as text.
 */
export function resolvePlaceRequest(
  req: PlaceRequest,
  opts: { correct?: boolean } = {}
): PlaceResolution {
  const texts = entries(req.location);
  const ids = entries(req.place);
  const aligned = ids.length > 0 && (texts.length === 0 || ids.length === texts.length);
  const result: PlaceResolution = { places: [], unresolved: [], hybrid: false, typed: [] };
  const add = (r: ResolvedPlace) => {
    if (result.places.length >= MAX_PLACES) return;
    if (!result.places.some((p) => p.place.id === r.place.id)) result.places.push(r);
  };
  const count = Math.max(texts.length, aligned ? ids.length : 0);
  for (let i = 0; i < count; i++) {
    const id = aligned ? ids[i] : '';
    const text = texts[i] ?? '';
    if (id) {
      if (id === HYBRID_ID) {
        result.hybrid = true;
        continue;
      }
      const place = placeById(id);
      if (place) {
        add({ place, text: text || place.label, picked: true });
        continue;
      }
    }
    if (!text) continue;
    // "Pune or Mumbai": each place read, found or not, alone
    for (const part of joinedParts(text)) {
      const read = resolvePlaceText(part, opts);
      // "Anywhere": no place asked for, nothing to match
      if (read.anywhere) continue;
      if (read.hybrid) result.hybrid = true;
      // "Hybrid" alone is the work mode, not words of an address
      if (!read.hybrid || read.places.length > 0) result.typed.push(part);
      if (read.places.length === 0 && !read.hybrid) result.unresolved.push(part);
      for (const place of read.places) {
        add({ place, text: part, picked: false, ...(read.corrected ? { corrected: true } : {}) });
      }
    }
  }
  return result;
}

/**
 * A typed entry's places one by one when it joins several ("Pune or
 * Mumbai", "Pune & Mumbai"); a name that holds "and" itself ("Jammu and
 * Kashmir") is one.
 */
function joinedParts(text: string): string[] {
  if (!JOINED.test(text) || placeModel().byKey.has(placeKey(text))) return [text];
  const parts = splitJoined(text);
  // "Hinjewadi Phase 1 & 2" is one place: a part without a word is no place
  if (parts.length < 2 || parts.some((p) => !/\p{L}{2,}/u.test(p))) return [text];
  return parts;
}

/** The labels of picked places, for a location box opened from a link */
export function placeLabels(
  ids: readonly string[]
): Array<Pick<Place, 'id' | 'name' | 'label' | 'level' | 'kind'>> {
  return ids
    .slice(0, MAX_PLACES)
    .map((id) => placeById(id))
    .filter((p): p is Place => Boolean(p))
    .map(({ id, name, label, level, kind }) => ({ id, name, label, level, kind }));
}
