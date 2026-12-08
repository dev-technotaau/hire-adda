import { createHash } from 'crypto';
import { INDIAN_DISTRICTS } from '../../data/indian-districts';
import { INDIA_DISTRICTS_ALL } from '../../data/india-districts-all';
import { WORLD_CITIES } from '../../data/world-cities';
import { districtOf } from '../../ingest/geo/india-districts';
import { hubSpellings } from '../../ingest/geo/india-location';
import {
  gazetteerTowns,
  hubCities,
  hubCoordinates,
  INDIA_STATES,
  stateSpellings,
} from '../../ingest/geo/india-places';
import {
  adminDataVersion,
  districtLocalNames,
  lgdTownRows,
  stateLocalNames,
  subDistrictRows,
} from './admin';
import { compactKey, placeKey, placeSlug } from './normalize';
import { derivedTowns, pincodeDataVersion, pincodeInfo } from './pincodes';
import { villageByCode, villageDataVersion, villagesNamed, type VillageRow } from './villages';

/**
 * Every place the search knows, and how they nest
 * ═══════════════════════════════════════════════════════════════════════
 *
 * India → state → district → city or town → neighbourhood, and district →
 * sub-district (tehsil, taluka, mandal…) → village, plus regions that cross
 * districts (Delhi NCR, Mumbai Metropolitan Region, Chandigarh Tricity),
 * pincodes and their post-office areas (data/india-pincodes.json), "Remote",
 * "Abroad", and the countries and cities of data/world-cities.ts.
 *
 * Each place has an id that names its parents ("in.maharashtra.pune" is in
 * "in.maharashtra", which is in "in"). The search indices file every job,
 * candidate and company under the ids of every place it names and every
 * place those are in (locate.ts), so a search for any place is one term
 * on those ids (clauses.ts): India finds every job in India, Maharashtra
 * every job in any of its towns, Pune District Pimpri-Chinchwad's and
 * Chakan's too.
 *
 * Built once, from data in the code (no request leaves the server):
 * - states, their old names and spellings (ingest/geo/india-places.ts);
 * - districts: data/india-districts-all.ts (all 789), with the towns of
 *   data/indian-districts.ts (the landing pages' list), each district's
 *   headquarters, and towns India Post places in a district;
 * - cities and towns: the hub cities (other spellings, map points), the
 *   gazetteer (data/indian-cities.ts), whose "Andheri, Mumbai" entries are
 *   neighbourhoods of their city, and every town with a municipal body
 *   (data/india-admin.json, from the Local Government Directory);
 * - sub-districts: data/india-admin.json, each in its district (in its city
 *   for Mumbai's and Delhi's);
 * - villages: data/india-villages.json, about 7 lakh, too many to keep as
 *   places: villages.ts keeps them as arrays and villagePlace() makes one
 *   when asked. A village or sub-district searches its district, as a
 *   pincode does (filterId);
 * - world cities: data/world-cities.ts.
 */

export type PlaceLevel =
  | 'country'
  | 'state'
  | 'region'
  | 'district'
  | 'subdistrict'
  | 'city'
  | 'locality'
  | 'village'
  | 'pincode'
  | 'area'
  | 'remote'
  | 'abroad'
  | 'hybrid';

export interface Place {
  id: string;
  level: PlaceLevel;
  /** "Pune", "Pune District", "Maharashtra", "411057", "Remote" */
  name: string;
  /** "Pune, Maharashtra", "Pune District, Maharashtra", "Andheri, Mumbai" */
  label: string;
  /** What it is, for a suggestion's second line: "City in Maharashtra" */
  kind: string;
  /** Every name it goes by, its own first */
  names: readonly string[];
  /** The places it is in, nearest first ("in.maharashtra.pune-district", "in.maharashtra", "in") */
  parents: readonly string[];
  /** The regions it is in ("in.region.delhi-ncr") */
  regions: readonly string[];
  /** ISO code of its country ("IN") */
  country: string;
  state?: string;
  /** A district's own name ("Pune"), for its places' labels */
  district?: string;
  /** A neighbourhood's or area's city */
  city?: string;
  pincode?: string;
  point?: readonly [number, number];
  /** How prominent it is among places of the same name (0-100) */
  rank: number;
  /**
   * The id a search for it filters on, when not its own: a pincode or a
   * post-office area searches its district, a Delhi neighbourhood Delhi.
   */
  filterId?: string;
}

/** A region's cities, districts or states, as the job index files places in it */
interface RegionSpec {
  slug: string;
  name: string;
  /** What its suggestion says it is: its main cities */
  kind: string;
  names: string[];
  states?: string[];
  districts?: Array<[state: string, district: string]>;
  cities?: Array<[state: string, city: string]>;
}

/**
 * Regions people search as one place. Delhi NCR is Delhi with the districts
 * of Gurugram, Faridabad, Noida (Gautam Buddh Nagar) and Ghaziabad, as job
 * boards mean it; the Mumbai Metropolitan Region its cities; the Chandigarh
 * Tricity Chandigarh, Mohali and Panchkula.
 */
const REGIONS: readonly RegionSpec[] = [
  {
    slug: 'delhi-ncr',
    name: 'Delhi NCR',
    kind: 'Delhi, Gurugram, Noida, Ghaziabad, Faridabad',
    names: [
      'NCR',
      'Delhi NCR',
      'Delhi-NCR',
      'Delhi/NCR',
      'NCR Delhi',
      'National Capital Region',
      'Delhi and NCR',
    ],
    states: ['Delhi'],
    districts: [
      ['Haryana', 'Gurugram'],
      ['Haryana', 'Faridabad'],
      ['Uttar Pradesh', 'Gautam Buddh Nagar'],
      ['Uttar Pradesh', 'Ghaziabad'],
    ],
  },
  {
    slug: 'mumbai-metropolitan-region',
    name: 'Mumbai Metropolitan Region',
    kind: 'Mumbai, Navi Mumbai, Thane, Kalyan, Vasai-Virar, Panvel',
    names: ['MMR', 'Mumbai Metropolitan Region', 'Mumbai Metro Region', 'Mumbai Region'],
    cities: [
      'Mumbai',
      'Navi Mumbai',
      'Thane',
      'Kalyan',
      'Dombivli',
      'Bhiwandi',
      'Vasai',
      'Virar',
      'Mira Road',
      'Bhayandar',
      'Panvel',
      'Ulhasnagar',
      'Ambernath',
      'Badlapur',
    ].map((c): [string, string] => ['Maharashtra', c]),
  },
  {
    slug: 'chandigarh-tricity',
    name: 'Chandigarh Tricity',
    kind: 'Chandigarh, Mohali, Panchkula',
    names: ['Tricity', 'Tri City', 'Tri-city', 'Chandigarh Tricity', 'Chandigarh Tri-city'],
    cities: [
      ['Chandigarh', 'Chandigarh'],
      ['Punjab', 'Mohali'],
      ['Haryana', 'Panchkula'],
      ['Punjab', 'Zirakpur'],
      ['Punjab', 'Kharar'],
    ],
  },
];

/** What people type for "anywhere in India" */
const INDIA_NAMES = [
  'India',
  'Pan India',
  'Pan-India',
  'All India',
  'Anywhere in India',
  'Across India',
  'All over India',
  'Whole India',
  'Entire India',
  'Bharat',
  'Hindustan',
];
const REMOTE_NAMES = [
  'Remote',
  'Work from home',
  'WFH',
  'Work from anywhere',
  'Remote India',
  'Fully remote',
  'Home based',
  'Telecommute',
];
const ABROAD_NAMES = ['Abroad', 'Overseas', 'Outside India', 'International', 'Foreign'];
const HYBRID_NAMES = ['Hybrid', 'Hybrid work', 'Hybrid working'];

/** Countries by other names people write (ISO code → names) */
const COUNTRY_NAMES: Record<string, string[]> = {
  US: ['USA', 'US', 'U.S.', 'U.S.A.', 'United States', 'United States of America', 'America'],
  GB: ['UK', 'U.K.', 'United Kingdom', 'Britain', 'Great Britain', 'England', 'Scotland', 'Wales'],
  AE: ['UAE', 'U.A.E.', 'United Arab Emirates', 'Emirates'],
  SA: ['Saudi Arabia', 'KSA', 'Saudi'],
  KR: ['South Korea', 'Korea'],
  NL: ['Netherlands', 'Holland'],
  CZ: ['Czech Republic', 'Czechia'],
  HK: ['Hong Kong'],
  TW: ['Taiwan'],
};

/**
 * Towns under an old name in the gazetteer or the district lists, and the
 * name they go by now ("State|old name" → name): one town, found by either.
 * The hub cities' old names are their spellings (ingest/geo/india-location.ts).
 */
const TOWN_RENAMES: Record<string, string> = {
  'Karnataka|gulbarga': 'Kalaburagi',
  'Karnataka|shimoga': 'Shivamogga',
  'Karnataka|tumkur': 'Tumakuru',
  'Karnataka|bellary': 'Ballari',
  'Karnataka|bijapur': 'Vijayapura',
  'Karnataka|hospet': 'Hosapete',
  'Karnataka|hospete': 'Hosapete',
  'Karnataka|chikmagalur': 'Chikkamagaluru',
  'Karnataka|bagalkot': 'Bagalkote',
  'Karnataka|davangere': 'Davanagere',
  'Kerala|quilon': 'Kollam',
  'Kerala|alleppey': 'Alappuzha',
  'Kerala|palghat': 'Palakkad',
  'Kerala|cannanore': 'Kannur',
  'Kerala|kakkanad': 'Kochi',
  'Tamil Nadu|tuticorin': 'Thoothukudi',
  'Tamil Nadu|ooty': 'Udhagamandalam',
  'Tamil Nadu|ranipettai': 'Ranipet',
  'Andhra Pradesh|rajahmundry': 'Rajamahendravaram',
  'Andhra Pradesh|cuddapah': 'Kadapa',
  'Andhra Pradesh|ananthapuramu': 'Anantapur',
  'Andhra Pradesh|anantapuram': 'Anantapur',
  'Uttar Pradesh|faizabad': 'Ayodhya',
  'Maharashtra|osmanabad': 'Dharashiv',
  'Maharashtra|ahmednagar': 'Ahilyanagar',
  'Madhya Pradesh|hoshangabad': 'Narmadapuram',
  'Himachal Pradesh|simla': 'Shimla',
  'Puducherry|pondicherry': 'Puducherry',
};

/**
 * Old names and other names of towns the lists hold under their names of
 * today ("State|name" → names): "Poona" is Pune, "Benares" Varanasi. Only
 * names that are no other town's own ("Burdwan" and "Cambay" are towns of
 * their own in the gazetteer, so they aren't here).
 */
const TOWN_OLD_NAMES: Record<string, readonly string[]> = {
  'Maharashtra|Pune': ['Poona'],
  'Maharashtra|Navi Mumbai': ['New Bombay'],
  'Maharashtra|Thane': ['Thana'],
  'Maharashtra|Nashik': ['Nasik'],
  'Maharashtra|Solapur': ['Sholapur'],
  'Karnataka|Dharwad': ['Dharwar'],
  'Karnataka|Kolar Gold Fields': ['KGF'],
  'Kerala|Thalassery': ['Tellicherry'],
  'Kerala|Kodungallur': ['Cranganore'],
  'Kerala|Vadakara': ['Badagara'],
  'Tamil Nadu|Tiruchirappalli': ['Trichinopoly'],
  'Tamil Nadu|Thanjavur': ['Tanjore'],
  'Tamil Nadu|Udhagamandalam': ['Ootacamund'],
  'Tamil Nadu|Kanchipuram': ['Conjeevaram', 'Kanchi'],
  'Tamil Nadu|Coimbatore': ['Kovai'],
  'Tamil Nadu|Tirunelveli': ['Tinnevelly'],
  'Tamil Nadu|Chengalpattu': ['Chingleput'],
  'Tamil Nadu|Kanyakumari': ['Cape Comorin'],
  'Andhra Pradesh|Visakhapatnam': ['Waltair'],
  'Andhra Pradesh|Vijayawada': ['Bezwada'],
  'Andhra Pradesh|Machilipatnam': ['Masulipatnam'],
  'Assam|Guwahati': ['Gauhati'],
  'Uttar Pradesh|Kanpur': ['Cawnpore'],
  'Uttar Pradesh|Varanasi': ['Benares', 'Banaras', 'Benaras', 'Kashi'],
  'Uttar Pradesh|Greater Noida': ['Noida Extension', 'Noida Extn', 'Greater Noida West'],
  'Bihar|Munger': ['Monghyr'],
  'Odisha|Bhubaneswar': ['Bhubaneshwar'],
  'Odisha|Brahmapur': ['Berhampur'],
  'Madhya Pradesh|Jabalpur': ['Jubbulpore', 'Jubbalpore'],
  'Gujarat|Ahmedabad': ['Amdavad', 'Ahmadabad'],
  'Gujarat|Bharuch': ['Broach'],
  'Goa|Panaji': ['Panjim', 'Pangim'],
  'Goa|Vasco da Gama': ['Vasco'],
  'Himachal Pradesh|Shimla': ['Simla'],
  'Punjab|Jalandhar': ['Jullundur'],
  'Haryana|Hisar': ['Hissar'],
  'Jharkhand|Jamshedpur': ['Tatanagar', 'Tata Nagar'],
  'Uttarakhand|Dehradun': ['Dehra Dun'],
};

/** Other names of states and territories people write ("J&K", "Andaman") */
const STATE_OTHER_NAMES: Record<string, readonly string[]> = {
  'Jammu and Kashmir': ['J&K', 'J & K', 'J and K', 'Kashmir'],
  'Andaman and Nicobar Islands': [
    'A&N',
    'A & N',
    'A and N Islands',
    'Andaman',
    'Andamans',
    'Andaman Islands',
    'Andaman and Nicobar',
  ],
  'Dadra and Nagar Haveli and Daman and Diu': ['Dadra and Nagar Haveli', 'Daman and Diu', 'DNH'],
  'West Bengal': ['Bengal'],
  Uttarakhand: ['Uttaranchal'],
  'Uttar Pradesh': ['U.P.'],
  'Madhya Pradesh': ['M.P.'],
  'Himachal Pradesh': ['H.P.', 'Himachal'],
  'Andhra Pradesh': ['A.P.', 'Andhra'],
  'Arunachal Pradesh': ['Arunachal'],
};

/** Rank: how prominent a place is among those sharing a name */
export const RANK = {
  country: 100,
  state: 90,
  region: 85,
  hub: 80,
  remote: 75,
  district: 60,
  headquarters: 50,
  town: 40,
  subdistrict: 38,
  locality: 35,
  world: 30,
  abroad: 30,
  hybrid: 30,
  pincode: 25,
  area: 20,
  village: 15,
} as const;

/**
 * What each state calls a sub-district, for its name and label ("Phulpur
 * Tehsil", "Haveli Taluka", "Gajwel Mandal"); "Sub-district" elsewhere.
 */
const SUBDISTRICT_WORDS: Record<string, string> = {
  'Andaman and Nicobar Islands': 'Tehsil',
  'Andhra Pradesh': 'Mandal',
  'Arunachal Pradesh': 'Circle',
  Assam: 'Circle',
  Bihar: 'Block',
  Chandigarh: 'Tehsil',
  Chhattisgarh: 'Tehsil',
  'Dadra and Nagar Haveli and Daman and Diu': 'Taluka',
  Delhi: 'Tehsil',
  Goa: 'Taluka',
  Gujarat: 'Taluka',
  Haryana: 'Tehsil',
  'Himachal Pradesh': 'Tehsil',
  'Jammu and Kashmir': 'Tehsil',
  Jharkhand: 'Block',
  Karnataka: 'Taluk',
  Kerala: 'Taluk',
  Ladakh: 'Tehsil',
  'Madhya Pradesh': 'Tehsil',
  Maharashtra: 'Taluka',
  Nagaland: 'Circle',
  Odisha: 'Tehsil',
  Puducherry: 'Taluk',
  Punjab: 'Tehsil',
  Rajasthan: 'Tehsil',
  'Tamil Nadu': 'Taluk',
  Telangana: 'Mandal',
  'Uttar Pradesh': 'Tehsil',
  Uttarakhand: 'Tehsil',
  'West Bengal': 'Block',
};

/** What a state calls a sub-district ("Tehsil") */
export const subDistrictWord = (state: string) => SUBDISTRICT_WORDS[state] ?? 'Sub-district';

/** The words a sub-district goes by, written after or before its name ("Phulpur Tehsil", "Tehsil Phulpur") */
export const SUBDISTRICT_WORD_RE =
  /^(?:(?:tehsil|tahsil|tahasil|taluka|taluk|mandal|block|circle|sub[\s-]?district)\s+(.+)|(.+?)\s+(?:tehsil|tahsil|tahasil|taluka|taluk|mandal|block|circle|sub[\s-]?district))$/i;

/**
 * Whether two names are one written two ways: the same but for up to two
 * letters ("Mahabubnagar", "Mahbubnagar"), not two places ("Agar Malwa",
 * "Agar")
 */
function nearlySameName(a: string, b: string): boolean {
  const x = compactKey(a);
  const y = compactKey(b);
  if (x === y) return true;
  if (Math.abs(x.length - y.length) > 2) return false;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[y.length] <= 2;
}

/** A sub-district's name with its state's word ("Phulpur" → "Phulpur Tehsil"), unless it has one */
const withSubDistrictWord = (name: string, state: string) =>
  SUBDISTRICT_WORD_RE.test(name) ? name : `${name} ${subDistrictWord(state)}`;

/** How a name points at a place: its own name, or another it goes by */
export interface NameHit {
  place: Place;
  /** The place's own name (or its district's), not an old name, spelling or nickname */
  own: boolean;
}

export interface PlaceModel {
  byId: ReadonlyMap<string, Place>;
  /** placeKey(name) → places */
  byKey: ReadonlyMap<string, readonly NameHit[]>;
  /** compactKey(name) → places, for names written apart or together */
  byCompact: ReadonlyMap<string, readonly NameHit[]>;
  /** "state|city key" → the city or town place */
  cityIn: ReadonlyMap<string, Place>;
  /** "state|district key" → the district place */
  districtIn: ReadonlyMap<string, Place>;
  india: Place;
  remote: Place;
  abroad: Place;
  hybrid: Place;
  /** Places the job index files under the region ids (state, district and city ids) */
  regionOf: ReadonlyMap<string, readonly string[]>;
  /**
   * Ids of places that are another's now (8 Dec 2026): a town under another
   * name ("in.rajasthan.ganganagar" is Sri Ganganagar, "in.haryana.hisar-town"
   * Hisar), a sub-district LGD lists twice. Links and saved searches that
   * still carry them find the place they are.
   */
  aliasIds: ReadonlyMap<string, Place>;
}

export const INDIA_ID = 'in';
export const REMOTE_ID = 'remote';
export const ABROAD_ID = 'abroad';
export const HYBRID_ID = 'hybrid';

export const stateId = (state: string) => `${INDIA_ID}.${placeSlug(state)}`;
export const districtId = (state: string, district: string) =>
  `${stateId(state)}.${placeSlug(district)}-district`;
export const cityId = (state: string, city: string) => `${stateId(state)}.${placeSlug(city)}`;
export const regionId = (slug: string) => `${INDIA_ID}.region.${slug}`;
export const pincodeId = (pincode: string) => `pin.${pincode}`;
/** A sub-district's id: its Local Government Directory code ("sub.3011") */
export const subDistrictId = (code: number) => `sub.${code}`;
/** A village's id: its Local Government Directory code ("vil.405275") */
export const villageId = (code: number) => `vil.${code}`;

let model: PlaceModel | null = null;

/** The place model, built on first use and kept. */
export function placeModel(): PlaceModel {
  if (!model) model = buildModel();
  return model;
}

function buildModel(): PlaceModel {
  const byId = new Map<string, Place>();
  const byKey = new Map<string, NameHit[]>();
  const byCompact = new Map<string, NameHit[]>();
  const cityIn = new Map<string, Place>();
  const districtIn = new Map<string, Place>();
  const regionOf = new Map<string, string[]>();
  const aliasIds = new Map<string, Place>();

  const index = (place: Place, name: string, own: boolean) => {
    for (const [map, key] of [
      [byKey, placeKey(name)],
      [byCompact, compactKey(name)],
    ] as const) {
      // Two letters written together name nothing ("A&N" is no "an")
      if (!key || (map === byCompact && key.length <= 2)) continue;
      const hits = map.get(key) ?? [];
      const had = hits.find((h) => h.place.id === place.id);
      if (had) had.own ||= own;
      else hits.push({ place, own });
      map.set(key, hits);
    }
  };
  const add = (place: Place): Place => {
    byId.set(place.id, place);
    place.names.forEach((name, i) => index(place, name, i === 0));
    return place;
  };
  /** Another name for a place already made */
  const alsoNamed = (place: Place, name: string, own = false) => {
    if (!place.names.some((n) => placeKey(n) === placeKey(name))) {
      (place.names as string[]).push(name);
    }
    index(place, name, own);
  };

  const india = add({
    id: INDIA_ID,
    level: 'country',
    name: 'India',
    label: 'India',
    kind: 'Anywhere in India',
    names: INDIA_NAMES,
    parents: [],
    regions: [],
    country: 'IN',
    rank: RANK.country,
  });
  const remote = add({
    id: REMOTE_ID,
    level: 'remote',
    name: 'Remote',
    label: 'Remote',
    kind: 'Work from home',
    names: REMOTE_NAMES,
    parents: [],
    regions: [],
    country: '',
    rank: RANK.remote,
  });
  const abroad = add({
    id: ABROAD_ID,
    level: 'abroad',
    name: 'Abroad',
    label: 'Abroad',
    kind: 'Outside India',
    names: ABROAD_NAMES,
    parents: [],
    regions: [],
    country: '',
    rank: RANK.abroad,
  });
  const hybrid = add({
    id: HYBRID_ID,
    level: 'hybrid',
    name: 'Hybrid',
    label: 'Hybrid',
    kind: 'Work mode',
    names: HYBRID_NAMES,
    parents: [],
    regions: [],
    country: '',
    rank: RANK.hybrid,
  });

  // ── States ──
  const states = new Map<string, Place>();
  for (const state of INDIA_STATES) {
    const place = add({
      id: stateId(state),
      level: 'state',
      name: state,
      label: state,
      kind: [
        'Andaman and Nicobar Islands',
        'Chandigarh',
        'Dadra and Nagar Haveli and Daman and Diu',
        'Delhi',
        'Jammu and Kashmir',
        'Ladakh',
        'Lakshadweep',
        'Puducherry',
      ].includes(state)
        ? 'Union territory'
        : 'State',
      names: [state],
      parents: [INDIA_ID],
      regions: [],
      country: 'IN',
      rank: RANK.state,
    });
    states.set(state, place);
  }
  for (const [spelling, state] of stateSpellings()) {
    // "Delhi NCR" is the region, "New Delhi" the city
    if (spelling === 'delhi ncr' || spelling === 'new delhi') continue;
    const place = states.get(state);
    if (place) alsoNamed(place, spelling);
  }
  for (const [state, names] of Object.entries(STATE_OTHER_NAMES)) {
    const place = states.get(state);
    if (place) for (const name of names) alsoNamed(place, name);
  }
  // Their names in their own script ("महाराष्ट्र"): the places index takes them
  for (const [state, local] of stateLocalNames()) {
    const place = states.get(state);
    if (place) alsoNamed(place, local);
  }

  // ── Districts ──
  const cityDistricts: Array<{ state: string; city: string; names: string[] }> = [];
  const hqOf = new Map<string, string>(); // "state|town key" → district name
  for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
    const statePlace = states.get(state);
    if (!statePlace) continue;
    for (const d of districts) {
      const names = [d.name, ...(d.aliases ?? [])];
      if (d.city) {
        cityDistricts.push({ state, city: d.city, names });
        continue;
      }
      const place = add({
        id: districtId(state, d.name),
        level: 'district',
        name: `${d.name} District`,
        label: `${d.name} District, ${state}`,
        kind: `District in ${state}`,
        names: [
          `${d.name} District`,
          d.name,
          ...names.slice(1).flatMap((n) => [n, `${n} District`]),
        ],
        parents: [statePlace.id, INDIA_ID],
        regions: [],
        country: 'IN',
        state,
        district: d.name,
        rank: RANK.district,
      });
      // Its own name is as much its name as "… District"
      index(place, d.name, true);
      districtIn.set(`${state}|${compactKey(d.name)}`, place);
      for (const alias of d.aliases ?? []) districtIn.set(`${state}|${compactKey(alias)}`, place);
      const hqKey = `${state}|${compactKey(d.hq)}`;
      if (!hqOf.has(hqKey)) hqOf.set(hqKey, d.name);
    }
  }
  for (const [state, district, local] of districtLocalNames()) {
    const place = districtIn.get(`${state}|${compactKey(district)}`);
    if (place) alsoNamed(place, local);
  }
  const derived = new Map<string, string>();
  for (const [state, town, district] of derivedTowns()) {
    derived.set(`${state}|${compactKey(town)}`, district);
  }
  // Towns with a municipal body, by the district the directory puts them in (null: two of a name)
  const lgdTownDistrict = new Map<string, string | null>();
  for (const t of lgdTownRows()) {
    const key = `${t.state}|${compactKey(t.name)}`;
    const had = lgdTownDistrict.get(key);
    lgdTownDistrict.set(key, had === undefined || had === t.district ? t.district : null);
  }

  // Tehsils by name: a town named as a tehsil is, most often, its headquarters
  // ("Haveli", "Laukaha"), so in its district (null: tehsils of a name in two)
  const tehsilDistrict = new Map<string, string | null>();
  for (const s of subDistrictRows()) {
    const key = `${s.state}|${compactKey(s.name)}`;
    const had = tehsilDistrict.get(key);
    tehsilDistrict.set(key, had === undefined || had === s.district ? s.district : null);
  }

  /** The district a town is in: the landing pages' list, a headquarters, India Post, the LGD, a tehsil */
  const districtOfTown = (town: string, state: string): Place | undefined => {
    const key = `${state}|${compactKey(town)}`;
    const name =
      districtOf(town, state)?.name ??
      hqOf.get(key) ??
      derived.get(key) ??
      lgdTownDistrict.get(key) ??
      tehsilDistrict.get(key) ??
      undefined;
    return name ? districtIn.get(`${state}|${compactKey(name)}`) : undefined;
  };

  // ── Regions ──
  const regionPlaces: Place[] = [];
  const regionMembers: Array<{ id: string; spec: RegionSpec }> = [];
  for (const spec of REGIONS) {
    const place = add({
      id: regionId(spec.slug),
      level: 'region',
      name: spec.name,
      label: spec.name,
      kind: spec.kind,
      names: [spec.name, ...spec.names.filter((n) => n !== spec.name)],
      parents: [INDIA_ID],
      regions: [],
      country: 'IN',
      rank: RANK.region,
    });
    regionPlaces.push(place);
    regionMembers.push({ id: place.id, spec });
    for (const state of spec.states ?? []) {
      const sid = stateId(state);
      regionOf.set(sid, [...(regionOf.get(sid) ?? []), place.id]);
    }
    for (const [state, district] of spec.districts ?? []) {
      const did = districtId(state, district);
      regionOf.set(did, [...(regionOf.get(did) ?? []), place.id]);
    }
  }

  // ── Cities and towns ──
  const hubState = new Map(hubCities());
  const hubBySpelling = new Map(hubSpellings().map(([spelling, hub]) => [placeKey(spelling), hub]));
  /**
   * A town's name as the model files it: another spelling of a hub city is
   * the hub ("Bangalore" headquarters: Bengaluru), a town's old name the
   * town ("Gulbarga": Kalaburagi)
   */
  const canonicalTown = (name: string, state: string): string => {
    const hub = hubBySpelling.get(placeKey(name));
    return (
      (hub && hubState.get(hub) === state ? hub : undefined) ??
      TOWN_RENAMES[`${state}|${placeKey(name)}`] ??
      name
    );
  };
  // Every town the lists below make, by state and name
  const townNames = new Set<string>();
  const noteTown = (name: string, state: string) => {
    if (states.has(state)) townNames.add(`${state}|${compactKey(canonicalTown(name, state))}`);
  };
  for (const [hub, state] of hubCities()) if (hub !== 'Delhi NCR') noteTown(hub, state);
  for (const town of gazetteerTowns()) {
    if (!town.within && town.state !== 'Delhi') noteTown(town.city, town.state);
  }
  for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
    for (const d of districts) if (!d.city) noteTown(d.hq, state);
  }
  for (const t of lgdTownRows()) noteTown(t.name, t.state);

  /**
   * The town a name with "Town", "City" or "NP" after it is (the gazetteer's
   * "Hisar Town", "Patna City"; 8 Dec 2026, they were empty towns of their
   * own): the town of the name before it, in the same district, or, the
   * name's own district unknown, the state's only town of that name.
   * "Gangapur City" (Sawai Madhopur) is no Gangapur (Bhilwara). A
   * cantonment stays a town of its own (the owner, 8 Dec 2026): "Ambala
   * Cantt" is not Ambala.
   */
  const townBefore = (name: string, state: string): string | undefined => {
    const suffixed = /^(.+?)\s+(?:town|city|np)$/i.exec(name.trim());
    if (!suffixed) return undefined;
    const stem = canonicalTown(suffixed[1], state);
    const key = `${state}|${compactKey(stem)}`;
    if (!townNames.has(key)) return undefined;
    const own = districtOfTown(name, state);
    if (own) {
      const stemDistrict = districtOfTown(stem, state) ?? districtIn.get(key);
      return own.id === stemDistrict?.id ? stem : undefined;
    }
    return lgdTownDistrict.get(key) === null ? undefined : stem;
  };

  /**
   * Other names of a district's headquarters, where the district has the
   * headquarters' name ("Ganganagar" for Sri Ganganagar, "Purnea" for
   * Purnia, "Ropar" for Rupnagar, "Mahabubnagar" for Mahbubnagar): one town,
   * where the lists made two and split its jobs (8 Dec 2026). A district
   * named apart from its headquarters keeps its other names to itself:
   * Kanniyakumari's "Kanyakumari" is a town of its own, not Nagercoil.
   */
  const hqNames = new Map<string, string>(); // "state|name key" → the headquarters
  for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
    for (const d of districts) {
      if (d.city || !nearlySameName(d.name, d.hq)) continue;
      const district = districtIn.get(`${state}|${compactKey(d.name)}`);
      for (const other of [d.name, ...(d.aliases ?? [])]) {
        const key = `${state}|${compactKey(other)}`;
        if (compactKey(other) === compactKey(d.hq) || hqNames.has(key)) continue;
        // A town of that name in another district is a town of its own
        const elsewhere = districtOfTown(other, state);
        if (elsewhere && district && elsewhere.id !== district.id) continue;
        hqNames.set(key, d.hq);
      }
    }
  }

  const makeTown = (name: string, state: string, rank: number): Place | undefined => {
    const statePlace = states.get(state);
    if (!statePlace) return undefined;
    // Another name of a town the lists make anyway: that town
    const base = hqNames.get(`${state}|${compactKey(name)}`) ?? townBefore(name, state) ?? name;
    const town = canonicalTown(base, state);
    // A name that was a town of its own before 8 Dec 2026 ("Hisar Town",
    // "Ganganagar") stays an own name of the town it is: it reads as before,
    // and still stands for a village of its name there (`shadowed`), which
    // would otherwise come back as a second row for one place
    const folded = base !== name && canonicalTown(name, state) === name;
    const key = `${state}|${compactKey(town)}`;
    const had = cityIn.get(key);
    if (had) {
      if (rank > had.rank) had.rank = rank;
      if (town !== name) {
        alsoNamed(had, name, folded);
        cityIn.set(`${state}|${compactKey(name)}`, had);
        // Links and saved searches made when it was a town of its own
        if (folded) aliasIds.set(cityId(state, name), had);
      }
      return had;
    }
    // A town named like a district of its state is in it ("Raigad", "Kangra")
    const district = districtOfTown(town, state) ?? districtIn.get(`${state}|${compactKey(town)}`);
    const point = hubCoordinates(town);
    const place = add({
      id: cityId(state, town),
      level: 'city',
      name: town,
      label: town === state ? town : `${town}, ${state}`,
      kind: district ? `City in ${district.district} District, ${state}` : `City in ${state}`,
      names: [town],
      parents: [...(district ? [district.id] : []), statePlace.id, INDIA_ID],
      regions: [],
      country: 'IN',
      state,
      ...(district ? { district: district.district } : {}),
      ...(point ? { point } : {}),
      rank,
    });
    cityIn.set(key, place);
    if (town !== name) {
      alsoNamed(place, name, folded);
      cityIn.set(`${state}|${compactKey(name)}`, place);
      if (folded) aliasIds.set(cityId(state, name), place);
    }
    return place;
  };
  for (const [hub, state] of hubCities()) {
    if (hub === 'Delhi NCR') continue; // the region
    makeTown(hub, state, RANK.hub);
  }
  // Other spellings and nicknames of the hubs ("bangalore", "bombay", "secunderabad")
  for (const [spelling, hub] of hubSpellings()) {
    if (hub === 'Delhi NCR') {
      const ncr = byId.get(regionId('delhi-ncr'));
      if (ncr) alsoNamed(ncr, spelling);
      continue;
    }
    const state = hubState.get(hub);
    const place = state ? cityIn.get(`${state}|${compactKey(hub)}`) : undefined;
    if (place) alsoNamed(place, spelling);
  }

  const localities: Array<{ name: string; state: string; within: string }> = [];
  for (const town of gazetteerTowns()) {
    if (!states.has(town.state)) continue;
    if (town.within) {
      localities.push({ name: town.city, state: town.state, within: town.within });
    } else if (town.state === 'Delhi') {
      // Delhi's gazetteer entries are its neighbourhoods (the resolver says Delhi)
      localities.push({ name: town.city, state: 'Delhi', within: 'Delhi' });
    } else {
      makeTown(
        town.city,
        town.state,
        hqOf.has(`${town.state}|${compactKey(town.city)}`) ? RANK.headquarters : RANK.town
      );
    }
  }
  // Headquarters the gazetteer lacks
  for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
    for (const d of districts) {
      if (!d.city && states.has(state)) makeTown(d.hq, state, RANK.headquarters);
    }
  }
  // Every other town with a municipal body (corporation, municipality, nagar panchayat…)
  for (const t of lgdTownRows()) {
    const place = makeTown(t.name, t.state, RANK.town);
    if (place && t.alias) alsoNamed(place, t.alias);
    if (place && t.local) alsoNamed(place, t.local);
  }
  // Districts that are part of one city (Mumbai City, South Delhi): names of the city
  for (const { state, city, names } of cityDistricts) {
    const place = cityIn.get(`${state}|${compactKey(city)}`) ?? makeTown(city, state, RANK.hub);
    if (!place) continue;
    for (const name of names) {
      alsoNamed(place, name);
      alsoNamed(place, `${name} District`);
    }
  }
  // Towns' old names ("Poona": Pune)
  for (const [key, names] of Object.entries(TOWN_OLD_NAMES)) {
    const [state, town] = key.split('|');
    const place = cityIn.get(`${state}|${compactKey(town)}`);
    if (!place) continue;
    for (const name of names) {
      alsoNamed(place, name);
      if (!cityIn.has(`${state}|${compactKey(name)}`)) {
        cityIn.set(`${state}|${compactKey(name)}`, place);
      }
    }
  }

  // ── Neighbourhoods ──
  for (const { name, state, within } of localities) {
    const city = cityIn.get(`${state}|${compactKey(within)}`);
    if (!city || compactKey(name) === compactKey(within)) continue;
    const id = `${city.id}.${placeSlug(name)}`;
    if (byId.has(id)) continue;
    add({
      id,
      level: 'locality',
      name,
      label: `${name}, ${city.name}`,
      kind: `Area of ${city.name}`,
      names: [name],
      parents: [city.id, ...city.parents],
      regions: [],
      country: 'IN',
      state,
      ...(city.district ? { district: city.district } : {}),
      city: city.name,
      ...(city.point ? { point: city.point } : {}),
      rank: RANK.locality,
      // Delhi's neighbourhoods are filed under Delhi itself
      ...(state === 'Delhi' ? { filterId: city.id } : {}),
    });
  }

  // ── Sub-districts (tehsils, talukas, mandals…): in their district, or their city ──
  const cityOfDistrict = new Map<string, Place>();
  for (const { state, city, names } of cityDistricts) {
    const place = cityIn.get(`${state}|${compactKey(city)}`);
    if (place) for (const name of names) cityOfDistrict.set(`${state}|${compactKey(name)}`, place);
  }
  const subDistrictIn = new Map<string, Place>(); // "parent id|name key" → the sub-district
  /** A name without the word that tells namesakes apart ("Nagpur Urban": "Nagpur") */
  const plainOf = (name: string) =>
    name.replace(/\s+(?:\([^)]*\)|urban|rural|north|south|east|west|central)$/i, '').trim();
  for (const s of subDistrictRows()) {
    const parent =
      districtIn.get(`${s.state}|${compactKey(s.district)}`) ??
      cityOfDistrict.get(`${s.state}|${compactKey(s.district)}`);
    if (!parent) continue;
    const name = withSubDistrictWord(s.name, s.state);
    // One LGD lists twice in a district under one name (Dwarka: an old code
    // and the one its villages use) is one place, by either code
    const twin = subDistrictIn.get(`${parent.id}|${compactKey(name)}`);
    if (twin) {
      aliasIds.set(subDistrictId(s.code), twin);
      continue;
    }
    const where = parent.level === 'city' ? parent.name : `${parent.district} District`;
    // Its name alone is as much its name as "… Tehsil", unless it is a
    // town's with "City" or "Urban" after it ("Pune City" taluka): that's the town
    const stem = /^(.+?)\s+(?:city|urban|town)$/i.exec(s.name)?.[1];
    const bare = name !== s.name && !(stem && cityIn.has(`${s.state}|${compactKey(stem)}`));
    // One of namesakes LGD names alike in a district, told apart since 8 Dec
    // 2026 by its bracket word ("Nagpur Urban" and "Nagpur Rural"; the build
    // writes the name they share as its other name): that name stays its
    // own, so "Nagpur Taluka" and "Shankarampet" name them all, as before
    const shared =
      s.alias &&
      compactKey(s.alias) !== compactKey(s.name) &&
      compactKey(s.alias) === compactKey(plainOf(s.name))
        ? [s.alias, withSubDistrictWord(s.alias, s.state)]
        : [];
    const place = add({
      id: subDistrictId(s.code),
      level: 'subdistrict',
      name,
      label: `${name}, ${where}`,
      kind: `${subDistrictWord(s.state)} in ${where}, ${s.state}`,
      names: [
        name,
        ...(bare ? [s.name] : []),
        ...(shared.length > 0 ? shared : s.alias ? [s.alias] : []),
        ...(s.local ? [s.local] : []),
      ],
      parents: [parent.id, ...parent.parents],
      regions: [],
      country: 'IN',
      state: s.state,
      ...(parent.district ? { district: parent.district } : {}),
      ...(parent.level === 'city' ? { city: parent.name } : {}),
      rank: RANK.subdistrict,
      // A search for it is a search for its district (or its city), as a pincode's is
      filterId: filterIdOf(parent),
    });
    if (bare) index(place, s.name, true);
    for (const n of shared) index(place, n, true);
    subDistrictIn.set(`${parent.id}|${compactKey(name)}`, place);
  }

  // ── Regions: their cities, and every place in them ──
  for (const { id, spec } of regionMembers) {
    for (const [state, city] of spec.cities ?? []) {
      const place = cityIn.get(`${state}|${compactKey(city)}`);
      if (place) regionOf.set(place.id, [...(regionOf.get(place.id) ?? []), id]);
    }
  }
  for (const place of byId.values()) {
    const regions = new Set<string>();
    for (const pid of [place.id, ...place.parents]) {
      for (const r of regionOf.get(pid) ?? []) regions.add(r);
    }
    if (regions.size) place.regions = [...regions];
  }

  // ── Other countries and their cities ──
  const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const countries = new Map<string, Place>();
  const countryOf = (code: string): Place => {
    const had = countries.get(code);
    if (had) return had;
    const name = regionNames.of(code) ?? code;
    const place = add({
      id: code.toLowerCase(),
      level: 'country',
      name,
      label: name,
      kind: 'Country',
      names: [name, ...(COUNTRY_NAMES[code] ?? [])],
      parents: [ABROAD_ID],
      regions: [],
      country: code,
      rank: RANK.world,
    });
    countries.set(code, place);
    return place;
  };
  for (const city of WORLD_CITIES) {
    if (city.region === 'IN') continue;
    const country = countryOf(city.region);
    const parts = city.text.split(',').map((p) => p.trim());
    const name = parts[0];
    const last = parts[parts.length - 1];
    if (last && parts.length > 1) alsoNamed(country, last);
    if (!name || compactKey(name) === compactKey(country.name)) continue;
    let id = `${country.id}.${placeSlug(name)}`;
    if (byId.has(id) && city.state) {
      id = `${country.id}.${placeSlug(city.state)}.${placeSlug(name)}`;
    }
    if (byId.has(id)) continue;
    add({
      id,
      level: 'city',
      name,
      label: city.text,
      kind: `City in ${country.name}`,
      names: [name],
      parents: [country.id, ABROAD_ID],
      regions: [],
      country: city.region,
      ...(city.state ? { state: city.state } : {}),
      rank: RANK.world,
    });
  }

  return {
    byId,
    byKey,
    byCompact,
    cityIn,
    districtIn,
    india,
    remote,
    abroad,
    hybrid,
    regionOf,
    aliasIds,
  };
}

/** A place by id: one of the model's, a village ("vil.405275"), or a pincode or a post-office area ("pin.411057"). */
export function placeById(id: string): Place | null {
  const m = placeModel();
  const known = m.byId.get(id) ?? m.aliasIds.get(id);
  if (known) return known;
  const village = /^vil\.(\d{1,9})$/.exec(id);
  if (village) return villagePlace(Number(village[1]));
  const pin = /^pin\.([1-9]\d{5})(?:\.([a-z0-9-]+))?$/.exec(id);
  if (!pin) return null;
  const place = pincodePlace(pin[1]);
  if (!place || !pin[2]) return place;
  const info = pincodeInfo(pin[1]);
  const area = [...(info?.areas ?? []), ...(info?.branches ?? [])].find(
    (a) => placeSlug(a) === pin[2]
  );
  return area ? areaPlace(place, area) : place;
}

/** A pincode as a place: in its district (what a search for it filters on). */
export function pincodePlace(pincode: string): Place | null {
  const info = pincodeInfo(pincode);
  if (!info || !info.state) return null;
  const m = placeModel();
  const district = info.district
    ? m.districtIn.get(`${info.state}|${compactKey(info.district)}`)
    : undefined;
  const state = m.byId.get(stateId(info.state));
  if (!state) return null;
  const where = district ? `${district.district} District, ${info.state}` : info.state;
  return {
    id: pincodeId(pincode),
    level: 'pincode',
    name: pincode,
    label: `${pincode} · ${where}`,
    kind:
      info.areas.length + info.branches.length
        ? `Pincode of ${[...info.areas, ...info.branches].slice(0, 2).join(', ')}`
        : `Pincode in ${where}`,
    names: [pincode],
    parents: district ? [district.id, ...district.parents] : [state.id, INDIA_ID],
    regions: district?.regions ?? state.regions,
    country: 'IN',
    state: info.state,
    ...(district?.district ? { district: district.district } : {}),
    pincode,
    rank: RANK.pincode,
    filterId: district?.id ?? state.id,
  };
}

/** A post-office area of a pincode ("Kothrud" of 411038) as a place: it searches its district. */
export function areaPlace(pincode: Place, area: string): Place {
  return {
    ...pincode,
    id: `${pincode.id}.${placeSlug(area)}`,
    level: 'area',
    name: area,
    label: `${area}, ${pincode.district ? `${pincode.district} District` : pincode.state} · ${pincode.pincode}`,
    kind: `Area, pincode ${pincode.pincode}`,
    names: [area],
    rank: RANK.area,
  };
}

/** The place itself or what a search for it filters on */
export const filterIdOf = (place: Place) => place.filterId ?? place.id;

/**
 * The town (or neighbourhood) a post-office area or a sub-district is to a
 * search, when it bears its name where it lies (8 Dec 2026): the "Suratgarh"
 * and "Suratgarh City" post offices of 335804 and Suratgarh Tehsil are the
 * town Suratgarh, whose jobs are filed under it, where theirs aren't. Null
 * when no town of the name stands there ("Hisar Kty" is a part of Hisar,
 * not Hisar).
 */
export function townOfSameName(place: Place): Place | null {
  if (place.level !== 'area' && place.level !== 'subdistrict') return null;
  const within = filterIdOf(place);
  const names = new Set<string>();
  if (place.level === 'area') {
    names.add(place.name);
    const stem = /^(.+?)\s+(?:city|town)$/i.exec(place.name)?.[1];
    if (stem) names.add(stem);
  } else {
    for (const name of place.names) names.add(subDistrictNamePart(name) ?? name);
  }
  const m = placeModel();
  for (const name of names) {
    const key = compactKey(name);
    if (!key) continue;
    const hits = (m.byCompact.get(key) ?? []).filter(
      ({ place: p }) =>
        (p.level === 'city' || p.level === 'locality') &&
        p.country === 'IN' &&
        (p.id === within || p.parents.includes(within))
    );
    if (hits.length === 0) continue;
    const own = hits.filter((h) => h.own);
    return (own.length > 0 ? own : hits).map((h) => h.place).sort((a, b) => b.rank - a.rank)[0];
  }
  return null;
}

/**
 * The wider place a search for this one is, when not itself (8 Dec 2026): a
 * post-office area's, a pincode's, a sub-district's or a village's district,
 * a Delhi neighbourhood's Delhi. Records aren't filed under those, so the
 * search and its counts are the wider place's, and the suggestions and the
 * results header say so ("18 jobs in Sri Ganganagar District").
 */
export function searchedPlaceOf(
  place: Place
): { id: string; name: string; label: string; level: PlaceLevel } | undefined {
  const id = filterIdOf(place);
  if (id === place.id) return undefined;
  const wider = placeById(id);
  return wider && wider.id !== place.id
    ? { id: wider.id, name: wider.name, label: wider.label, level: wider.level }
    : undefined;
}

/**
 * A place written out as an address, for a form that keeps text (a
 * profile's city, a job's location): its name, then where it is, down to
 * the state: "Bagha Kusmar, Madhubani District, Bihar", "Phulpur Tehsil,
 * Prayagraj District, Uttar Pradesh", "Hinjewadi, Pune, Maharashtra",
 * "Pune, Maharashtra" (as the Places list writes towns), "Pune District,
 * Maharashtra". The place search reads it back as the same place
 * (locate.ts: a village is read with the district named after it).
 */
export function placeText(place: Place): string {
  const parts: string[] = [];
  const add = (part: string | undefined) => {
    if (part && !parts.some((p) => placeKey(p) === placeKey(part))) parts.push(part);
  };
  switch (place.level) {
    case 'village':
    case 'subdistrict':
    case 'area':
    case 'pincode':
      add(place.name);
      add(place.city ?? (place.district ? `${place.district} District` : undefined));
      add(place.state);
      break;
    case 'locality':
      add(place.name);
      add(place.city);
      add(place.state);
      break;
    case 'city':
      if (place.country !== 'IN') return place.label;
      add(place.name);
      add(place.state);
      break;
    case 'district':
      add(place.name);
      add(place.state);
      break;
    default:
      return place.label;
  }
  return parts.join(', ');
}

/** A village's place from its row: in its sub-district, searching its district */
function villagePlaceOf(row: VillageRow): Place | null {
  const m = placeModel();
  // A sub-district LGD lists twice is one place (aliasIds)
  const sub = m.byId.get(subDistrictId(row.sub)) ?? m.aliasIds.get(subDistrictId(row.sub));
  if (!sub) return null;
  const where = sub.city ?? (sub.district ? `${sub.district} District` : sub.state);
  const pin = row.pin ? String(row.pin) : undefined;
  return {
    id: villageId(row.code),
    level: 'village',
    name: row.name,
    label: `${row.name}, ${where}`,
    kind: `Village in ${sub.name}, ${sub.state}${pin ? ` · ${pin}` : ''}`,
    names: [row.name, ...(row.alias ? [row.alias] : []), ...(row.local ? [row.local] : [])],
    parents: [sub.id, ...sub.parents],
    regions: sub.regions,
    country: 'IN',
    ...(sub.state ? { state: sub.state } : {}),
    ...(sub.district ? { district: sub.district } : {}),
    ...(sub.city ? { city: sub.city } : {}),
    ...(pin ? { pincode: pin } : {}),
    rank: RANK.village,
    filterId: filterIdOf(sub),
  };
}

/**
 * Whether a town or neighbourhood of the village's name already stands where
 * it does (a census town the directory lists as a village, Mumbai's
 * "villages" that are its neighbourhoods): that place answers for the name.
 */
function shadowed(village: Place): boolean {
  const where = village.filterId;
  return (placeModel().byCompact.get(compactKey(village.name)) ?? []).some(
    ({ place, own }) =>
      own &&
      (place.level === 'city' || place.level === 'locality') &&
      Boolean(where) &&
      (place.id === where || place.parents.includes(where as string))
  );
}

/** A village by its LGD code ("vil.405275" is 405275), or null */
export function villagePlace(code: number): Place | null {
  const row = villageByCode(code);
  return row ? villagePlaceOf(row) : null;
}

/**
 * The villages a name is, written apart or together ("Rampur": a few
 * thousand), but not those a town or neighbourhood of the name answers for.
 */
export function villagesNamedAs(name: string): Place[] {
  const out: Place[] = [];
  for (const row of villagesNamed(name)) {
    const place = villagePlaceOf(row);
    if (place && !shadowed(place)) out.push(place);
  }
  return out;
}

/** A village from a full row (the places index reads every one, with its local name) */
export function villagePlaceForIndex(row: VillageRow): Place | null {
  const place = villagePlaceOf(row);
  return place && !shadowed(place) ? place : null;
}

/**
 * Villages that all search the same place (one district, or one city): the
 * name is as good as read, whichever of them it is. Villages of a name in
 * different districts are no reading at all ("Rampur": thousands).
 */
export function oneDistrictsVillages(villages: readonly Place[]): Place[] {
  if (villages.length === 0) return [];
  const where = filterIdOf(villages[0]);
  return villages.every((v) => filterIdOf(v) === where) ? villages.slice(0, 4) : [];
}

/** A sub-district written with its word ("Phulpur Tehsil", "Taluka Haveli"): its name alone, or null */
export function subDistrictNamePart(text: string): string | null {
  const match = SUBDISTRICT_WORD_RE.exec(text.trim());
  return match ? (match[1] ?? match[2] ?? '').trim() || null : null;
}

/** Sub-districts by their own name, without the word ("Phulpur" for Phulpur Tehsil) */
export function subDistrictsNamed(name: string): Place[] {
  return (placeModel().byCompact.get(compactKey(name)) ?? [])
    .filter((h) => h.own && h.place.level === 'subdistrict')
    .map((h) => h.place);
}

let within: Map<string, Array<{ name: string; rank: number }>> | null = null;

/**
 * Every name a place within this one goes by, the more prominent first: a
 * state's towns, cities and neighbourhoods (and its own names), a district's
 * towns, a city's neighbourhoods and spellings, a region's cities. For the
 * searches that match stored names rather than place ids (the database's:
 * vendors, the data desk, the fallback when search is down). India and
 * Remote have none: every record is in India, and remote work isn't a name.
 */
export function namesWithin(place: Place, limit = 2000): string[] {
  if (!within) {
    within = new Map();
    for (const p of placeModel().byId.values()) {
      if (p.country !== 'IN' || p.level === 'country') continue;
      for (const id of [p.id, ...p.parents, ...p.regions]) {
        if (id === INDIA_ID) continue;
        const list = within.get(id) ?? [];
        for (const name of p.names) {
          // A district's "… District" name isn't how records name a place
          if (p.level === 'district' && / District$/.test(name)) continue;
          list.push({ name, rank: p.id === id ? 1000 : p.rank });
        }
        within.set(id, list);
      }
    }
  }
  const base = placeById(filterIdOf(place)) ?? place;
  const seen = new Set<string>();
  const names: string[] = [];
  for (const { name } of [...(within.get(base.id) ?? [])].sort((a, b) => b.rank - a.rank)) {
    const key = placeKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length >= limit) break;
  }
  return names;
}

/** The ids a record placed here is filed under: itself, the places it is in, its regions */
export function idsWithin(place: Place): string[] {
  return [place.id, ...place.parents, ...place.regions];
}

/** The parent a place widens to ("Pune" → Pune District → Maharashtra → India) */
export function widerPlace(place: Place): Place | null {
  const parentId = place.parents[0];
  return parentId ? placeById(parentId) : null;
}

let version: string | null = null;

/**
 * The place data's version: the jobs, candidates and companies indices carry
 * it in their layout, so a change to the places (a district added, a town
 * moved) rebuilds them with every record filed afresh on the next deploy.
 * Bump MODEL_RULES when the rules that file records change.
 */
export function placeModelVersion(): string {
  if (version) return version;
  // 2 (3 Dec 2026): "Pune & Mumbai" and "Pune - Mumbai" are two places
  // 3 (8 Dec 2026): a town's other names are the town ("Ganganagar" is Sri
  // Ganganagar, "Hisar Town" Hisar); a sub-district listed twice is one
  const MODEL_RULES = 3;
  version = createHash('sha256')
    .update(
      JSON.stringify([
        MODEL_RULES,
        INDIA_DISTRICTS_ALL,
        INDIAN_DISTRICTS,
        gazetteerTowns(),
        hubSpellings(),
        hubCities(),
        stateSpellings(),
        REGIONS,
        TOWN_OLD_NAMES,
        STATE_OTHER_NAMES,
        derivedTowns(),
        WORLD_CITIES.map((c) => c.text),
        // Sub-districts, towns and villages file records too
        adminDataVersion(),
        villageDataVersion(),
        SUBDISTRICT_WORDS,
      ])
    )
    .digest('hex')
    .slice(0, 12);
  return version;
}

/** The pincode data's version, for the indices that file records by pincode. */
export { pincodeDataVersion };
