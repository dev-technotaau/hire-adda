import { INDIAN_CITIES } from '../../data/indian-cities';
import type { RawLocation } from '../types';

/**
 * Is a job location in India?
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Sources describe places in different ways: an ISO country code (Lever's
 * `country`, Breezy's `location.country.id`, Workable's `<country>`), a
 * country name (Ashby's `addressCountry`), or free text only (Greenhouse's
 * "Bengaluru", "Remote - India", "Gurgaon, HR", "Bangalore, Karnataka,
 * India"). The census and every connector's India filter read them through
 * these helpers, so "India" means the same thing for every source.
 *
 * Free text is split into one segment per place ("Bangalore; London" is two),
 * and a text is in India when any segment is. A segment counts when it names
 * India, an Indian state or territory, or a city from the hub list, unless it
 * also names another country or a US state ("Delhi, NY", "Salem, Oregon").
 * Bare town names from the full gazetteer only count as a whole segment,
 * because many are common words or places elsewhere.
 */

const INDIA_CODES = new Set(['in', 'ind']);
const INDIA_WORDS = /\b(india|bharat)\b/;

/** States and union territories, with older spellings still seen in feeds. */
const STATES = [
  'andhra pradesh',
  'arunachal pradesh',
  'assam',
  'bihar',
  'chhattisgarh',
  'chattisgarh',
  'goa',
  'gujarat',
  'haryana',
  'himachal pradesh',
  'jharkhand',
  'karnataka',
  'kerala',
  'madhya pradesh',
  'maharashtra',
  'manipur',
  'meghalaya',
  'mizoram',
  'nagaland',
  'odisha',
  'orissa',
  'punjab',
  'rajasthan',
  'sikkim',
  'tamil nadu',
  'tamilnadu',
  'telangana',
  'tripura',
  'uttar pradesh',
  'uttarakhand',
  'uttaranchal',
  'west bengal',
  'andaman and nicobar',
  'chandigarh',
  'dadra and nagar haveli',
  'daman and diu',
  'delhi',
  'delhi ncr',
  'jammu and kashmir',
  'jammu & kashmir',
  'ladakh',
  'lakshadweep',
  'puducherry',
  'pondicherry',
];

/**
 * Cities where most jobs are, keyed by every spelling feeds use, mapped to one
 * display name. Names that are also common elsewhere (Salem, Kota, Kochi in
 * Japan, Surat Thani, Hyderabad in Sindh) are either left out or caught by the
 * other-country check below.
 */
const HUBS: Record<string, string> = {
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  'bengaluru urban': 'Bengaluru',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  'navi mumbai': 'Navi Mumbai',
  thane: 'Thane',
  pune: 'Pune',
  hyderabad: 'Hyderabad',
  secunderabad: 'Hyderabad',
  chennai: 'Chennai',
  madras: 'Chennai',
  kolkata: 'Kolkata',
  calcutta: 'Kolkata',
  'new delhi': 'Delhi',
  delhi: 'Delhi',
  ncr: 'Delhi NCR',
  'delhi ncr': 'Delhi NCR',
  gurugram: 'Gurugram',
  gurgaon: 'Gurugram',
  noida: 'Noida',
  'greater noida': 'Greater Noida',
  ghaziabad: 'Ghaziabad',
  faridabad: 'Faridabad',
  ahmedabad: 'Ahmedabad',
  gandhinagar: 'Gandhinagar',
  'gift city': 'Gandhinagar',
  surat: 'Surat',
  vadodara: 'Vadodara',
  baroda: 'Vadodara',
  rajkot: 'Rajkot',
  jaipur: 'Jaipur',
  jodhpur: 'Jodhpur',
  udaipur: 'Udaipur',
  indore: 'Indore',
  bhopal: 'Bhopal',
  gwalior: 'Gwalior',
  jabalpur: 'Jabalpur',
  lucknow: 'Lucknow',
  kanpur: 'Kanpur',
  agra: 'Agra',
  varanasi: 'Varanasi',
  prayagraj: 'Prayagraj',
  allahabad: 'Prayagraj',
  meerut: 'Meerut',
  nagpur: 'Nagpur',
  nashik: 'Nashik',
  aurangabad: 'Aurangabad',
  'chhatrapati sambhajinagar': 'Aurangabad',
  kolhapur: 'Kolhapur',
  solapur: 'Solapur',
  coimbatore: 'Coimbatore',
  madurai: 'Madurai',
  tiruchirappalli: 'Tiruchirappalli',
  trichy: 'Tiruchirappalli',
  tiruppur: 'Tiruppur',
  vellore: 'Vellore',
  hosur: 'Hosur',
  kochi: 'Kochi',
  cochin: 'Kochi',
  ernakulam: 'Kochi',
  kakkanad: 'Kochi',
  thiruvananthapuram: 'Thiruvananthapuram',
  trivandrum: 'Thiruvananthapuram',
  kozhikode: 'Kozhikode',
  calicut: 'Kozhikode',
  thrissur: 'Thrissur',
  mysuru: 'Mysuru',
  mysore: 'Mysuru',
  mangaluru: 'Mangaluru',
  mangalore: 'Mangaluru',
  manipal: 'Manipal',
  hubballi: 'Hubballi',
  hubli: 'Hubballi',
  belagavi: 'Belagavi',
  belgaum: 'Belagavi',
  visakhapatnam: 'Visakhapatnam',
  vizag: 'Visakhapatnam',
  vijayawada: 'Vijayawada',
  guntur: 'Guntur',
  tirupati: 'Tirupati',
  nellore: 'Nellore',
  warangal: 'Warangal',
  chandigarh: 'Chandigarh',
  mohali: 'Mohali',
  panchkula: 'Panchkula',
  ludhiana: 'Ludhiana',
  amritsar: 'Amritsar',
  jalandhar: 'Jalandhar',
  dehradun: 'Dehradun',
  haridwar: 'Haridwar',
  roorkee: 'Roorkee',
  shimla: 'Shimla',
  jammu: 'Jammu',
  srinagar: 'Srinagar',
  patna: 'Patna',
  ranchi: 'Ranchi',
  jamshedpur: 'Jamshedpur',
  dhanbad: 'Dhanbad',
  bhubaneswar: 'Bhubaneswar',
  cuttack: 'Cuttack',
  raipur: 'Raipur',
  bhilai: 'Bhilai',
  guwahati: 'Guwahati',
  shillong: 'Shillong',
  panaji: 'Panaji',
  'vasco da gama': 'Vasco da Gama',
  siliguri: 'Siliguri',
  durgapur: 'Durgapur',
  sonipat: 'Sonipat',
  panipat: 'Panipat',
  karnal: 'Karnal',
  rohtak: 'Rohtak',
  manesar: 'Manesar',
  'navi-mumbai': 'Navi Mumbai',
  // Localities and a misspelling employers' careers systems use
  sarjapur: 'Bengaluru',
  juinagar: 'Navi Mumbai',
  guhwathi: 'Guwahati',
};

/** Every spelling of a hub city feeds use, with the hub it names ("bangalore" → Bengaluru). */
export function hubSpellings(): ReadonlyArray<[spelling: string, hub: string]> {
  return Object.entries(HUBS);
}

/**
 * Towns the gazetteer (data/indian-cities, shared with sign-up forms) lacks
 * that employers' careers systems name, as "Town, State": industrial towns and
 * another spelling of one it has ("Kancheepuram").
 */
export const EXTRA_INDIA_TOWNS = [
  'Kanchipuram, Tamil Nadu',
  'Padappai, Tamil Nadu',
  'Ranjangaon, Maharashtra',
];

/**
 * Other countries (and cities that share a name or a state with Indian ones:
 * Pakistan's Punjab and Sindh), and the US states job feeds abbreviate. A
 * segment naming one of these and not India is somewhere else.
 */
const OTHER_COUNTRIES =
  /\b(united states|usa|u\.s\.a?|united kingdom|england|scotland|wales|ireland|germany|france|spain|portugal|italy|netherlands|belgium|switzerland|austria|sweden|norway|denmark|finland|poland|czech|romania|hungary|greece|turkey|israel|egypt|south africa|nigeria|kenya|canada|mexico|brazil|argentina|chile|colombia|peru|australia|new zealand|singapore|malaysia|indonesia|philippines|vietnam|thailand|japan|china|hong kong|taiwan|korea|pakistan|sindh|lahore|karachi|islamabad|rawalpindi|faisalabad|multan|bangladesh|dhaka|sri lanka|colombo|nepal|kathmandu|uae|united arab emirates|dubai|abu dhabi|saudi arabia|riyadh|qatar|doha|kuwait|bahrain|oman|ukraine|lithuania|latvia|estonia|bulgaria|serbia|croatia|luxembourg|thani|kinabalu)\b/;
const US_STATE_NAMES =
  /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|wisconsin|wyoming|ontario|quebec|british columbia|alberta)\b/;
const US_STATE_CODES = new Set(
  'AL AK AZ AR CA CO CT DE FL GA HI ID IL IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(
    ' '
  )
);
/**
 * Indian state codes feeds write after a city ("Chennai, TN", "Gurgaon, HR").
 * Several are also US codes (TN, GA, OR, UT, MN, CT), so a city from the hub
 * list plus one of these is India.
 */
const INDIAN_STATE_CODES = new Set(
  'AN AP AR AS BR CG CH CT DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TG TN TR TS UK UP UT WB'.split(
    ' '
  )
);

/**
 * Codes a site's location can open with ("US CT EAST HARTFORD", "CA QC LONGUEUIL").
 * Indian state codes (BR, CH, TN…) and short words (IT, AT, NO…) are left out, so
 * that a location is never ruled out by one of those by mistake.
 */
const LEADING_COUNTRY_CODES = new Set(
  'US USA CA CAN GB GBR DE DEU FR FRA ES ESP ITA PL POL CN CHN JP JPN SG SGP MX MEX AU AUS PH PHL MYS KR KOR TW TWN CZ CZE HU HUN RO ROU IE IRL SE SWE AUT BEL DK DNK FI FIN NOR PT PRT IL ISR ZA ZAF CR CRI TH THA VN VNM'.split(
    ' '
  )
);
/** US state codes that aren't also Indian ones: "Boise ID Main Site", "Burlington NC". */
const US_ONLY_STATE_CODES = new Set([...US_STATE_CODES].filter((c) => !INDIAN_STATE_CODES.has(c)));

/** Whole-segment town names that are also common elsewhere or common words. */
export const AMBIGUOUS_TOWNS = new Set([
  'salem',
  'kota',
  'una',
  'ara',
  'mau',
  'dhar',
  'pali',
  'sur',
]);

const STATE_RE = new RegExp(`\\b(${STATES.map(escapeRe).join('|')})\\b`);
const HUB_RE = new RegExp(
  `\\b(${Object.keys(HUBS)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|')})\\b`
);
// "City, State" entries only: the list also holds work arrangements ("Remote",
// "Hybrid", "Overseas") for the profile forms, which say nothing about India.
const TOWNS = new Set(
  [...INDIAN_CITIES, ...EXTRA_INDIA_TOWNS]
    .filter((entry) => entry.includes(','))
    .map((entry) => normalise(entry.split(',')[0] ?? ''))
);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9&.\-,\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split "Bangalore; London | Remote (US)" into one segment per place. */
function segments(text: string): string[] {
  return text
    .split(/\s*(?:;|\||\/|\n|\bor\b|\+)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The India hub a segment names, if any (e.g. "Bangalore, KA" → "Bengaluru"). */
function hubOf(norm: string): string | undefined {
  const hit = norm.match(HUB_RE)?.[1];
  return hit ? HUBS[hit] : undefined;
}

function segmentInIndia(raw: string): boolean {
  const norm = normalise(raw);
  if (!norm) return false;
  if (INDIA_WORDS.test(norm)) return true;
  if (OTHER_COUNTRIES.test(norm) || US_STATE_NAMES.test(norm)) return false;
  const hub = hubOf(norm);
  const code = raw.match(/,\s*([A-Za-z]{2})\s*$/)?.[1]?.toUpperCase();
  if (code && US_STATE_CODES.has(code) && !(hub && INDIAN_STATE_CODES.has(code))) return false;
  if (hub || STATE_RE.test(norm)) return true;
  // A whole segment that is exactly a gazetteer town ("Bhimavaram").
  return TOWNS.has(norm) && !AMBIGUOUS_TOWNS.has(norm);
}

/** True for an ISO code ("IN", "IND") or a country name ("India") meaning India. */
export function isIndiaCountry(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return INDIA_CODES.has(v) || INDIA_WORDS.test(v);
}

/** True when free-text location text names a place in India. */
export function isIndiaLocationText(text: string | null | undefined): boolean {
  if (!text) return false;
  return segments(text).some(segmentInIndia);
}

export type PlaceVerdict = 'india' | 'elsewhere' | 'unclear';

/**
 * Where a short place name points, for deciding whether a job's own page is worth
 * a request. "elsewhere" has to be sure, because that page is then never read: it
 * names another country or state, or opens with a country's code, and no Indian
 * city or state. Anything else that isn't India ("Remote", "Greenville") is unclear.
 */
export function placeVerdict(text: string | null | undefined): PlaceVerdict {
  if (isIndiaLocationText(text)) return 'india';
  const norm = normalise(text ?? '');
  if (hubOf(norm) || STATE_RE.test(norm)) return 'unclear';
  if (OTHER_COUNTRIES.test(norm) || US_STATE_NAMES.test(norm)) return 'elsewhere';
  const words = (text ?? '').trim().split(/[\s,]+/);
  if (words.length < 2) return 'unclear';
  const last = words[words.length - 1] ?? '';
  const codedElsewhere =
    LEADING_COUNTRY_CODES.has(words[0] ?? '') ||
    last === 'US' ||
    last === 'USA' ||
    US_ONLY_STATE_CODES.has(words[1] ?? '') ||
    US_ONLY_STATE_CODES.has(last);
  return codedElsewhere ? 'elsewhere' : 'unclear';
}

/**
 * The display name of the first Indian hub named in the text ("Bangalore,
 * Karnataka" → "Bengaluru"), or undefined. For city breakdowns, not filtering.
 */
export function indiaHubOf(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  for (const seg of segments(text)) {
    if (!segmentInIndia(seg)) continue;
    const hub = hubOf(normalise(seg));
    if (hub) return hub;
  }
  return undefined;
}

/**
 * Whether a job is in India, from whatever the source gives: country codes or
 * names first (exact), then any free-text location.
 */
export function isIndiaJob(input: {
  countries?: Array<string | null | undefined>;
  texts?: Array<string | null | undefined>;
}): boolean {
  if (input.countries?.some(isIndiaCountry)) return true;
  return Boolean(input.texts?.some(isIndiaLocationText));
}

/** One raw location as a line of text: its own text, or its parts joined. */
export function locationText(loc: RawLocation): string {
  const parts = [loc.city, loc.region, loc.country].filter((p) => p && String(p).trim());
  const joined = parts.join(', ');
  return (loc.text?.trim() || joined).trim();
}

/**
 * The pipeline's India check on a job's raw locations (pipeline/normalise). A
 * connector that makes a request per job asks it first when its list already
 * gives the locations: a job this rejects needs no request of its own.
 */
export function locationsInIndia(locations: RawLocation[] | null | undefined): boolean {
  const usable = (locations ?? []).filter((l) => locationText(l));
  return isIndiaJob({ countries: usable.map((l) => l.country), texts: usable.map(locationText) });
}
