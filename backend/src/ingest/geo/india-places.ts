import { INDIAN_CITIES } from '../../data/indian-cities';
import {
  AMBIGUOUS_TOWNS,
  EXTRA_INDIA_TOWNS,
  indiaHubOf,
  isIndiaLocationText,
} from './india-location';

/**
 * Where in India a job is: city, state and coordinates (master §6.3, §8 row 14)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built on india-location.ts (which decides whether a place is in India at
 * all). The hub list gives canonical city names, states and coordinates for
 * the cities most jobs are in; the gazetteer (data/indian-cities.ts) gives
 * the state of every other town. Coordinates come from here, so the map view
 * shows most external jobs without a geocoding request; other towns are
 * geocoded once per distinct place (ingest/pipeline/location.ts).
 */

export interface IndiaPlace {
  city: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  /**
   * A neighbourhood's city ("Andheri" → Mumbai, "Whitefield" → Bengaluru):
   * the gazetteer files these under their city. `city` stays the
   * neighbourhood's own name.
   */
  within?: string | null;
}

/** Hub display name → state and coordinates. */
const HUB_DATA: Record<string, [string, number, number]> = {
  Bengaluru: ['Karnataka', 12.9716, 77.5946],
  Mumbai: ['Maharashtra', 19.076, 72.8777],
  'Navi Mumbai': ['Maharashtra', 19.033, 73.0297],
  Thane: ['Maharashtra', 19.2183, 72.9781],
  Pune: ['Maharashtra', 18.5204, 73.8567],
  Hyderabad: ['Telangana', 17.385, 78.4867],
  Chennai: ['Tamil Nadu', 13.0827, 80.2707],
  Kolkata: ['West Bengal', 22.5726, 88.3639],
  Delhi: ['Delhi', 28.6139, 77.209],
  'Delhi NCR': ['Delhi', 28.6139, 77.209],
  Gurugram: ['Haryana', 28.4595, 77.0266],
  Noida: ['Uttar Pradesh', 28.5355, 77.391],
  'Greater Noida': ['Uttar Pradesh', 28.4744, 77.504],
  Ghaziabad: ['Uttar Pradesh', 28.6692, 77.4538],
  Faridabad: ['Haryana', 28.4089, 77.3178],
  Ahmedabad: ['Gujarat', 23.0225, 72.5714],
  Gandhinagar: ['Gujarat', 23.2156, 72.6369],
  Surat: ['Gujarat', 21.1702, 72.8311],
  Vadodara: ['Gujarat', 22.3072, 73.1812],
  Rajkot: ['Gujarat', 22.3039, 70.8022],
  Jaipur: ['Rajasthan', 26.9124, 75.7873],
  Jodhpur: ['Rajasthan', 26.2389, 73.0243],
  Udaipur: ['Rajasthan', 24.5854, 73.7125],
  Indore: ['Madhya Pradesh', 22.7196, 75.8577],
  Bhopal: ['Madhya Pradesh', 23.2599, 77.4126],
  Gwalior: ['Madhya Pradesh', 26.2183, 78.1828],
  Jabalpur: ['Madhya Pradesh', 23.1815, 79.9864],
  Lucknow: ['Uttar Pradesh', 26.8467, 80.9462],
  Kanpur: ['Uttar Pradesh', 26.4499, 80.3319],
  Agra: ['Uttar Pradesh', 27.1767, 78.0081],
  Varanasi: ['Uttar Pradesh', 25.3176, 82.9739],
  Prayagraj: ['Uttar Pradesh', 25.4358, 81.8463],
  Meerut: ['Uttar Pradesh', 28.9845, 77.7064],
  Nagpur: ['Maharashtra', 21.1458, 79.0882],
  Nashik: ['Maharashtra', 19.9975, 73.7898],
  Aurangabad: ['Maharashtra', 19.8762, 75.3433],
  Kolhapur: ['Maharashtra', 16.705, 74.2433],
  Solapur: ['Maharashtra', 17.6599, 75.9064],
  Coimbatore: ['Tamil Nadu', 11.0168, 76.9558],
  Madurai: ['Tamil Nadu', 9.9252, 78.1198],
  Tiruchirappalli: ['Tamil Nadu', 10.7905, 78.7047],
  Tiruppur: ['Tamil Nadu', 11.1085, 77.3411],
  Vellore: ['Tamil Nadu', 12.9165, 79.1325],
  Hosur: ['Tamil Nadu', 12.7409, 77.8253],
  Kochi: ['Kerala', 9.9312, 76.2673],
  Thiruvananthapuram: ['Kerala', 8.5241, 76.9366],
  Kozhikode: ['Kerala', 11.2588, 75.7804],
  Thrissur: ['Kerala', 10.5276, 76.2144],
  Mysuru: ['Karnataka', 12.2958, 76.6394],
  Mangaluru: ['Karnataka', 12.9141, 74.856],
  Manipal: ['Karnataka', 13.3525, 74.7928],
  Hubballi: ['Karnataka', 15.3647, 75.124],
  Belagavi: ['Karnataka', 15.8497, 74.4977],
  Visakhapatnam: ['Andhra Pradesh', 17.6868, 83.2185],
  Vijayawada: ['Andhra Pradesh', 16.5062, 80.648],
  Guntur: ['Andhra Pradesh', 16.3067, 80.4365],
  Tirupati: ['Andhra Pradesh', 13.6288, 79.4192],
  Nellore: ['Andhra Pradesh', 14.4426, 79.9865],
  Warangal: ['Telangana', 17.9689, 79.5941],
  Chandigarh: ['Chandigarh', 30.7333, 76.7794],
  Mohali: ['Punjab', 30.7046, 76.7179],
  Panchkula: ['Haryana', 30.6942, 76.8606],
  Ludhiana: ['Punjab', 30.901, 75.8573],
  Amritsar: ['Punjab', 31.634, 74.8723],
  Jalandhar: ['Punjab', 31.326, 75.5762],
  Dehradun: ['Uttarakhand', 30.3165, 78.0322],
  Haridwar: ['Uttarakhand', 29.9457, 78.1642],
  Roorkee: ['Uttarakhand', 29.8543, 77.888],
  Shimla: ['Himachal Pradesh', 31.1048, 77.1734],
  Jammu: ['Jammu and Kashmir', 32.7266, 74.857],
  Srinagar: ['Jammu and Kashmir', 34.0837, 74.7973],
  Patna: ['Bihar', 25.5941, 85.1376],
  Ranchi: ['Jharkhand', 23.3441, 85.3096],
  Jamshedpur: ['Jharkhand', 22.8046, 86.2029],
  Dhanbad: ['Jharkhand', 23.7957, 86.4304],
  Bhubaneswar: ['Odisha', 20.2961, 85.8245],
  Cuttack: ['Odisha', 20.4625, 85.883],
  Raipur: ['Chhattisgarh', 21.2514, 81.6296],
  Bhilai: ['Chhattisgarh', 21.1938, 81.3509],
  Guwahati: ['Assam', 26.1445, 91.7362],
  Shillong: ['Meghalaya', 25.5788, 91.8933],
  Panaji: ['Goa', 15.4909, 73.8278],
  'Vasco da Gama': ['Goa', 15.3989, 73.8113],
  Siliguri: ['West Bengal', 26.7271, 88.3953],
  Durgapur: ['West Bengal', 23.5204, 87.3119],
  Sonipat: ['Haryana', 28.9931, 77.0151],
  Panipat: ['Haryana', 29.3909, 76.9635],
  Karnal: ['Haryana', 29.6857, 76.9905],
  Rohtak: ['Haryana', 28.8955, 76.6066],
  Manesar: ['Haryana', 28.3576, 76.9366],
};

/** States and territories by every spelling feeds use, to one display name. */
const STATE_NAMES: Record<string, string> = {
  'andhra pradesh': 'Andhra Pradesh',
  'arunachal pradesh': 'Arunachal Pradesh',
  assam: 'Assam',
  bihar: 'Bihar',
  chhattisgarh: 'Chhattisgarh',
  chattisgarh: 'Chhattisgarh',
  goa: 'Goa',
  gujarat: 'Gujarat',
  haryana: 'Haryana',
  'himachal pradesh': 'Himachal Pradesh',
  jharkhand: 'Jharkhand',
  karnataka: 'Karnataka',
  kerala: 'Kerala',
  'madhya pradesh': 'Madhya Pradesh',
  maharashtra: 'Maharashtra',
  manipur: 'Manipur',
  meghalaya: 'Meghalaya',
  mizoram: 'Mizoram',
  nagaland: 'Nagaland',
  odisha: 'Odisha',
  orissa: 'Odisha',
  punjab: 'Punjab',
  rajasthan: 'Rajasthan',
  sikkim: 'Sikkim',
  'tamil nadu': 'Tamil Nadu',
  tamilnadu: 'Tamil Nadu',
  telangana: 'Telangana',
  tripura: 'Tripura',
  'uttar pradesh': 'Uttar Pradesh',
  uttarakhand: 'Uttarakhand',
  uttaranchal: 'Uttarakhand',
  'west bengal': 'West Bengal',
  'andaman and nicobar': 'Andaman and Nicobar Islands',
  'andaman & nicobar islands': 'Andaman and Nicobar Islands',
  chandigarh: 'Chandigarh',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'dadra & nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman & diu': 'Dadra and Nagar Haveli and Daman and Diu',
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  'delhi ncr': 'Delhi',
  'nct of delhi': 'Delhi',
  'jammu and kashmir': 'Jammu and Kashmir',
  'jammu & kashmir': 'Jammu and Kashmir',
  ladakh: 'Ladakh',
  lakshadweep: 'Lakshadweep',
  puducherry: 'Puducherry',
  pondicherry: 'Puducherry',
};

/** Indian state codes feeds write ("Chennai, TN", "Gurgaon, HR"). */
const STATE_CODES: Record<string, string> = {
  AN: 'Andaman and Nicobar Islands',
  AP: 'Andhra Pradesh',
  AR: 'Arunachal Pradesh',
  AS: 'Assam',
  BR: 'Bihar',
  CG: 'Chhattisgarh',
  CT: 'Chhattisgarh',
  CH: 'Chandigarh',
  DL: 'Delhi',
  GA: 'Goa',
  GJ: 'Gujarat',
  HP: 'Himachal Pradesh',
  HR: 'Haryana',
  JH: 'Jharkhand',
  JK: 'Jammu and Kashmir',
  KA: 'Karnataka',
  KL: 'Kerala',
  LA: 'Ladakh',
  MH: 'Maharashtra',
  ML: 'Meghalaya',
  MN: 'Manipur',
  MP: 'Madhya Pradesh',
  MZ: 'Mizoram',
  NL: 'Nagaland',
  OD: 'Odisha',
  OR: 'Odisha',
  PB: 'Punjab',
  PY: 'Puducherry',
  RJ: 'Rajasthan',
  SK: 'Sikkim',
  TG: 'Telangana',
  TS: 'Telangana',
  TN: 'Tamil Nadu',
  TR: 'Tripura',
  UK: 'Uttarakhand',
  UT: 'Uttarakhand',
  UP: 'Uttar Pradesh',
  WB: 'West Bengal',
};

function norm(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9&\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface GazetteerTown {
  city: string;
  state: string;
  /** A neighbourhood's city, for the gazetteer's "Andheri, Mumbai" entries */
  within?: string;
}

/**
 * Gazetteer towns ("City, State") by normalised name; null when the name is in
 * two states. Neighbourhoods the gazetteer files under their city ("Andheri,
 * Mumbai", "Whitefield, Bangalore") are in that city's state (until 3 Dec 2026
 * the city's name was taken for the state, so a job at "Andheri" was in a
 * state called "Mumbai" and in neither Mumbai's nor Maharashtra's results).
 */
const TOWNS = (() => {
  const map = new Map<string, GazetteerTown | null>();
  const add = (town: GazetteerTown) => {
    const key = norm(town.city);
    const existing = map.get(key);
    if (existing === undefined) map.set(key, town);
    else if (existing && existing.state !== town.state) map.set(key, null);
  };
  const underCities: Array<[city: string, parent: string]> = [];
  for (const entry of [...INDIAN_CITIES, ...EXTRA_INDIA_TOWNS]) {
    const comma = entry.indexOf(',');
    if (comma < 0) continue;
    const city = entry.slice(0, comma).trim();
    const parent = entry.slice(comma + 1).trim();
    const state = STATE_NAMES[norm(parent)];
    if (state) add({ city, state });
    else underCities.push([city, parent]);
  }
  for (const [city, parent] of underCities) {
    const hub = indiaHubOf(parent);
    const town = hub ? null : map.get(norm(parent));
    const within = hub ?? town?.city;
    const state = hub ? HUB_DATA[hub]?.[0] : town?.state;
    if (within && state) add({ city, state, within });
    else add({ city, state: parent });
  }
  return map;
})();

const STATE_RE = new RegExp(
  `\\b(${Object.keys(STATE_NAMES)
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})\\b`
);

/** The state a text names, by name or by a trailing two-letter code. */
export function stateOf(text: string): string | null {
  const byName = norm(text).match(STATE_RE)?.[1];
  if (byName) return STATE_NAMES[byName] ?? null;
  const code = text.match(/,\s*([A-Za-z]{2})\s*$/)?.[1]?.toUpperCase();
  return code ? (STATE_CODES[code] ?? null) : null;
}

/** The state or territory a text is the name of ("Tamil Nadu", "Orissa"), or null. */
export function stateNamed(text: string): string | null {
  return STATE_NAMES[norm(text)] ?? null;
}

/** Every state and territory, by its display name. */
export const INDIA_STATES: readonly string[] = [...new Set(Object.values(STATE_NAMES))];

/** Every spelling of a state or territory feeds use, with its display name ("orissa" → Odisha). */
export function stateSpellings(): ReadonlyArray<[spelling: string, state: string]> {
  return Object.entries(STATE_NAMES);
}

/** The state a two-letter code stands for ("MH" → Maharashtra), or null. */
export function stateOfCode(code: string): string | null {
  return STATE_CODES[code.trim().toUpperCase()] ?? null;
}

/** Every state's codes ("MH" → Maharashtra; Odisha is "OD" and "OR") */
export function stateCodeEntries(): ReadonlyArray<[code: string, state: string]> {
  return Object.entries(STATE_CODES);
}

/** Every gazetteer town as the resolver names it, with its state (and a neighbourhood's city). */
export function gazetteerTowns(): ReadonlyArray<Readonly<GazetteerTown>> {
  return [...TOWNS.values()].filter((t): t is GazetteerTown => Boolean(t));
}

/** The hub cities, with their states. */
export function hubCities(): ReadonlyArray<[city: string, state: string]> {
  return Object.entries(HUB_DATA).map(([city, [state]]) => [city, state]);
}

/** Gazetteer towns by state, as the resolver names them. */
const TOWNS_BY_STATE = (() => {
  const map = new Map<string, Set<string>>();
  for (const town of TOWNS.values()) {
    if (!town) continue;
    let set = map.get(town.state);
    if (!set) map.set(town.state, (set = new Set()));
    set.add(town.city);
  }
  return map;
})();

/** Every gazetteer town of a state, as the resolver names it. */
export function gazetteerTownsOf(state: string): readonly string[] {
  return [...(TOWNS_BY_STATE.get(state) ?? [])];
}

/** Coordinates of a hub (or of a state's capital hub is not attempted: null). */
export function hubCoordinates(city: string | null): [number, number] | null {
  if (!city) return null;
  const hub = HUB_DATA[city];
  return hub ? [hub[1], hub[2]] : null;
}

/**
 * The Indian place one location segment names, or null when it isn't in
 * India (or names nothing more precise than the country).
 */
export function resolveIndiaPlace(text: string | null | undefined): IndiaPlace | null {
  if (!text || !isIndiaLocationText(text)) return null;
  const hub = indiaHubOf(text);
  if (hub) {
    const [state, latitude, longitude] = HUB_DATA[hub] ?? [stateOf(text), null, null];
    return { city: hub, state: state ?? null, latitude, longitude };
  }
  const parts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const state = stateOf(text);
  for (const part of parts) {
    const town = TOWNS.get(norm(part));
    if (town === undefined) continue;
    if (town === null && !state) continue;
    const resolvedState = state ?? town?.state ?? null;
    // Delhi's gazetteer entries are neighbourhoods: the city is Delhi.
    const city = resolvedState === 'Delhi' ? 'Delhi' : (town?.city ?? part);
    const coords = hubCoordinates(city);
    const within = town?.within && town.state === resolvedState ? town.within : null;
    return {
      city,
      state: resolvedState,
      latitude: coords?.[0] ?? null,
      longitude: coords?.[1] ?? null,
      ...(within ? { within } : {}),
    };
  }
  if (state) return { city: null, state, latitude: null, longitude: null };
  return { city: null, state: null, latitude: null, longitude: null };
}

/**
 * Employers' office codes for Indian cities and states, as their careers
 * systems write them ("IND BNGL FL2-3 TWR 3", "IND-BLR-Divyasree Technopolis").
 */
const OFFICE_CODES: Record<string, string> = {
  blr: 'Bengaluru',
  bngl: 'Bengaluru',
  bglr: 'Bengaluru',
  chnn: 'Chennai',
  hydb: 'Hyderabad',
  hyd: 'Hyderabad',
  noid: 'Noida',
  mumb: 'Mumbai',
  bom: 'Mumbai',
  pnq: 'Pune',
  ggn: 'Gurugram',
  gurg: 'Gurugram',
  hryn: 'Haryana',
  kar: 'Karnataka',
};

/** Words of an office's address that never name the place, whatever a town is called. */
const NOT_PLACE_WORDS = new Set(
  (
    'india ind in office offices field home lab labs park tower twr floor flr fl sector sec plot ' +
    'unit building bldg campus site plant technology tech technopolis centre center road street ' +
    'suite ste phase virtual remote hub zone area city block level wing gate north south east west ' +
    'engineering operations global regional branch headquarters hq corporate'
  ).split(' ')
);

/**
 * The place inside an employer's coded office location ("Sanand - 303A -
 * AT/SSD/MOD" → Sanand, "IND BNGL FL2-3 TWR 3" → Bengaluru,
 * "IN-KAKINADA-VAKALAPUDI" → Kakinada): an office code, else the longest run
 * of up to three words that is a town, a city or a state. Only for a text
 * already known to be in India: a word alone could name a town anywhere, so
 * this never decides that a job is in India.
 */
export function placeInCodedText(text: string): IndiaPlace | null {
  const words = text
    .replace(/&amp;/gi, '&')
    .split(/[^A-Za-z]+/)
    .filter(Boolean);
  for (const word of words) {
    const code = OFFICE_CODES[word.toLowerCase()];
    if (code) return resolveIndiaPlace(`${code}, India`);
  }
  for (let size = Math.min(3, words.length); size >= 1; size--) {
    for (let i = 0; i + size <= words.length; i++) {
      const run = words.slice(i, i + size);
      const first = run[0].toLowerCase();
      const last = run[run.length - 1].toLowerCase();
      if (NOT_PLACE_WORDS.has(first) || NOT_PLACE_WORDS.has(last)) continue;
      // One short or shared name alone is too weak ("SUR", "Una", "Salem").
      if (size === 1 && (first.length < 4 || AMBIGUOUS_TOWNS.has(first))) continue;
      const place = resolveIndiaPlace(`${run.join(' ')}, India`);
      if (place && (place.city || place.state)) return place;
    }
  }
  return null;
}

/** Most places a job's JobPosting markup lists (the ingest keeps 20 other locations). */
const MAX_JOB_PLACES = 21;

/**
 * Every Indian city a job names, each once, for its JobPosting addresses: its
 * location and its other locations, a text naming several ("Mumbai / Pune")
 * read part by part. Each part is read whole, so "Aurangabad, Maharashtra"
 * stays the Maharashtra one. Only a state when no city is named; empty when
 * neither is ("Remote (India)", "India").
 */
export function jobPlacesOf(
  location: string | null | undefined,
  others: readonly string[] = []
): Array<{ city: string | null; state: string | null; within?: string | null }> {
  const cities = new Map<string, { city: string; state: string | null; within?: string | null }>();
  let state: string | null = null;
  for (const text of [location ?? '', ...others]) {
    for (const part of text.split(/[/;|]/)) {
      const place = resolveIndiaPlace(part.trim());
      if (place?.city) {
        if (!cities.has(place.city)) {
          cities.set(place.city, {
            city: place.city,
            state: place.state,
            ...(place.within ? { within: place.within } : {}),
          });
        }
      } else if (place?.state) {
        state ??= place.state;
      }
    }
  }
  if (cities.size > 0) return [...cities.values()].slice(0, MAX_JOB_PLACES);
  return state ? [{ city: null, state }] : [];
}

/** "Bengaluru, Karnataka", "Andheri, Mumbai", "Karnataka", or null. */
export function placeLabel(place: IndiaPlace | null): string | null {
  if (!place) return null;
  if (place.city && place.within && place.city !== place.within) {
    return `${place.city}, ${place.within}`;
  }
  if (place.city && place.state && place.city !== place.state) {
    return `${place.city}, ${place.state}`;
  }
  return place.city ?? place.state;
}
