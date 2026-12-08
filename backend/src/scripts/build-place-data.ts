/**
 * Build the place search's data from the government's directories
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every tehsil, town, village, pincode and post office the place search
 * knows (services/places) comes from five datasets on data.gov.in
 * (Government Open Data Licence - India), fetched as NDJSON by
 * scripts/fetch-place-sources.ts:
 *
 *   subdistricts/subdistricts.ndjson   Local Government Directory (LGD): sub-districts
 *   villages/villages.ndjson           LGD: villages
 *   village-pins/village-pins.ndjson   LGD: villages with PIN codes
 *   localbodies/localbodies.ndjson     LGD: local bodies (the urban ones are towns)
 *   pincodes/pincodes.ndjson           India Post: All India Pincode Directory
 *
 * It writes:
 * - data/india-pincodes.json: every pincode with its district and state, its
 *   post offices' areas (head and sub offices, and branch offices that are
 *   no village of the same name), and the district of gazetteer towns no
 *   district list places;
 * - data/india-admin.json: every sub-district (tehsil, taluka, mandal…) and
 *   every town with a municipal body, with its district, and the local-script
 *   names of states and districts;
 * - data/india-villages.json: every village, with its sub-district and
 *   pincode, sorted by name (services/places/villages.ts looks names up by
 *   halving).
 *
 * The directories name districts their own way, sometimes as they were years
 * ago. Each is mapped onto data/india-districts-all.ts by name and aliases,
 * then by the corrections below; the script lists what it couldn't place.
 *
 * Usage (from backend/, with the sources fetched first):
 *   npx ts-node --transpile-only src/scripts/fetch-place-sources.ts <folder>
 *   node --max-old-space-size=6144 -r ts-node/register/transpile-only \
 *     src/scripts/build-place-data.ts <folder>
 *
 * Then commit the three files. Nothing else is needed: the places index and
 * the jobs, candidates and companies indices rebuild on the next deploy by
 * themselves, because these files' versions are part of their layout. The
 * Places suggestion list is not touched: these are search places, not
 * entries people pick for their profiles.
 */
import { createHash } from 'crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { createInterface } from 'readline';
import { INDIAN_CITIES } from '../data/indian-cities';
import { INDIAN_DISTRICTS } from '../data/indian-districts';
import { INDIA_DISTRICTS_ALL } from '../data/india-districts-all';
import { EXTRA_INDIA_TOWNS } from '../ingest/geo/india-location';
import { INDIA_STATES, stateNamed } from '../ingest/geo/india-places';
import { compactKey, postOfficePlaceName, titleCaseName } from '../services/places/normalize';

/** Where the files go: data/, or PLACE_DATA_OUT for a trial run */
const DATA = process.env.PLACE_DATA_OUT || path.join(__dirname, '../data');
const OUT_PINCODES = path.join(DATA, 'india-pincodes.json');
const OUT_ADMIN = path.join(DATA, 'india-admin.json');
const OUT_VILLAGES = path.join(DATA, 'india-villages.json');

/** State names the directories write their own way. */
const STATE_FIX: Record<string, string> = {
  // India Post
  'Andaman and Nico.In.': 'Andaman and Nicobar Islands',
  Chattisgarh: 'Chhattisgarh',
  'Dadra and Nagar Hav.': 'Dadra and Nagar Haveli and Daman and Diu',
  'Daman and Diu': 'Dadra and Nagar Haveli and Daman and Diu',
  Megalaya: 'Meghalaya',
  Pondicherry: 'Puducherry',
  // LGD
  'The Dadra And Nagar Haveli And Daman And Diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'Andaman And Nicobar Islands': 'Andaman and Nicobar Islands',
};

/**
 * India Post's district names our list can't place by name, as "state|name
 * as filed" → [state, district]: misspellings, sub-districts and towns filed
 * as districts, offices filed under the neighbouring state, and districts
 * renamed or split since.
 */
const POST_DISTRICT_FIX: Record<string, [string, string]> = {
  'Andhra Pradesh|AMLAPURAM': ['Andhra Pradesh', 'Konaseema'],
  'Andhra Pradesh|Avanigadda': ['Andhra Pradesh', 'Krishna'],
  'Andhra Pradesh|Bhadrachalam': ['Telangana', 'Bhadradri Kothagudem'],
  'Andhra Pradesh|Bhongir': ['Telangana', 'Yadadri Bhuvanagiri'],
  'Andhra Pradesh|Dharmavaram': ['Andhra Pradesh', 'Sri Sathya Sai'],
  'Andhra Pradesh|Hindupur': ['Andhra Pradesh', 'Sri Sathya Sai'],
  'Andhra Pradesh|Karim Nagar': ['Telangana', 'Karimnagar'],
  'Andhra Pradesh|Kovvur': ['Andhra Pradesh', 'East Godavari'],
  'Andhra Pradesh|Machilipatnam': ['Andhra Pradesh', 'Krishna'],
  'Andhra Pradesh|Madanapalle': ['Andhra Pradesh', 'Annamayya'],
  'Andhra Pradesh|Mahabub Nagar': ['Telangana', 'Mahabubnagar'],
  'Andhra Pradesh|Palakol': ['Andhra Pradesh', 'West Godavari'],
  'Andhra Pradesh|RANGAREDDY': ['Telangana', 'Rangareddy'],
  'Andhra Pradesh|Srikalahasti': ['Andhra Pradesh', 'Tirupati'],
  'Andhra Pradesh|Tadepalligudem': ['Andhra Pradesh', 'West Godavari'],
  'Andhra Pradesh|Warangal': ['Telangana', 'Warangal'],
  'Andhra Pradesh|YANAM': ['Puducherry', 'Yanam'],
  'Arunachal Pradesh|Dibang Valley': ['Arunachal Pradesh', 'Upper Dibang Valley'],
  'Assam|DIMA HASSO - NORTH CACHAR HILL': ['Assam', 'Dima Hasao'],
  'Assam|Sonapur': ['Assam', 'Kamrup Metropolitan'],
  'Bihar|AURANAGABAD': ['Bihar', 'Aurangabad'],
  'Chandigarh|CHANDIGHAR': ['Chandigarh', 'Chandigarh'],
  'Chandigarh|MOHALI': ['Punjab', 'Mohali'],
  'Chhattisgarh|BALOD BAZER': ['Chhattisgarh', 'Baloda Bazar'],
  'Chhattisgarh|BALRAMPUR': ['Chhattisgarh', 'Balrampur-Ramanujganj'],
  'Chhattisgarh|JASPUR': ['Chhattisgarh', 'Jashpur'],
  'Chhattisgarh|Jagdalpur': ['Chhattisgarh', 'Bastar'],
  'Chhattisgarh|Makdi': ['Chhattisgarh', 'Kondagaon'],
  'Dadra and Nagar Haveli and Daman and Diu|DADRA  NAGAR HAVELI': [
    'Dadra and Nagar Haveli and Daman and Diu',
    'Dadra and Nagar Haveli',
  ],
  'Gujarat|Ahmedabad City': ['Gujarat', 'Ahmedabad'],
  'Gujarat|BOTAB': ['Gujarat', 'Botad'],
  'Gujarat|DEVBHOOMI DWERKA': ['Gujarat', 'Devbhumi Dwarka'],
  'Haryana|Ambala City': ['Haryana', 'Ambala'],
  'Jammu and Kashmir|BANDIPUR': ['Jammu and Kashmir', 'Bandipore'],
  'Jammu and Kashmir|Leh': ['Ladakh', 'Leh'],
  'Jammu and Kashmir|KARGIL': ['Ladakh', 'Kargil'],
  'Jharkhand|GIRIDH': ['Jharkhand', 'Giridih'],
  'Karnataka|Arsikere': ['Karnataka', 'Hassan'],
  'Karnataka|Athani': ['Karnataka', 'Belagavi'],
  'Karnataka|BENGALURU': ['Karnataka', 'Bengaluru Urban'],
  'Karnataka|Bangalore': ['Karnataka', 'Bengaluru Urban'],
  'Karnataka|Bailhongal': ['Karnataka', 'Belagavi'],
  'Karnataka|Hanagodu': ['Karnataka', 'Mysuru'],
  'Karnataka|Hubballi': ['Karnataka', 'Dharwad'],
  'Karnataka|Hunsur': ['Karnataka', 'Mysuru'],
  'Karnataka|Jamkhandi': ['Karnataka', 'Bagalkote'],
  'Karnataka|Joida': ['Karnataka', 'Uttara Kannada'],
  'Karnataka|Kalghatgi': ['Karnataka', 'Dharwad'],
  'Karnataka|Kollegal': ['Karnataka', 'Chamarajanagar'],
  'Karnataka|Kundgol': ['Karnataka', 'Dharwad'],
  'Karnataka|Madikeri': ['Karnataka', 'Kodagu'],
  'Karnataka|Nanjangud': ['Karnataka', 'Mysuru'],
  'Karnataka|Ramdurg': ['Karnataka', 'Belagavi'],
  'Karnataka|Sagar': ['Karnataka', 'Shivamogga'],
  'Karnataka|Saraswathipuram': ['Karnataka', 'Mysuru'],
  'Karnataka|Siddapur': ['Karnataka', 'Uttara Kannada'],
  'Kerala|MAHE': ['Puducherry', 'Mahe'],
  'Kerala|MALAPPURM': ['Kerala', 'Malappuram'],
  'Kerala|Thalassery': ['Kerala', 'Kannur'],
  'Lakshadweep|Kochi': ['Lakshadweep', 'Lakshadweep'],
  'Maharashtra|BHUSAWAL': ['Maharashtra', 'Jalgaon'],
  'Maharashtra|JALGOAN': ['Maharashtra', 'Jalgaon'],
  'Maharashtra|MUMBAI': ['Maharashtra', 'Mumbai City'],
  'Maharashtra|MUMBAI SUBUEBAN': ['Maharashtra', 'Mumbai Suburban'],
  'Maharashtra|Malegaon': ['Maharashtra', 'Nashik'],
  'Maharashtra|Miraj': ['Maharashtra', 'Sangli'],
  'Maharashtra|RAIGARH': ['Maharashtra', 'Raigad'],
  'Maharashtra|RAIGARH(MH)': ['Maharashtra', 'Raigad'],
  'Maharashtra|Shrirampur': ['Maharashtra', 'Ahilyanagar'],
  'Manipur|Imphal': ['Manipur', 'Imphal West'],
  'Manipur|THANLON': ['Manipur', 'Pherzawl'],
  'Meghalaya|Jaintia Hills': ['Meghalaya', 'West Jaintia Hills'],
  'Meghalaya|Shillong': ['Meghalaya', 'East Khasi Hills'],
  'Meghalaya|Tura': ['Meghalaya', 'West Garo Hills'],
  'Mizoram|Aizawal': ['Mizoram', 'Aizawl'],
  'Mizoram|Mammit': ['Mizoram', 'Mamit'],
  'Nagaland|Zunhebotto': ['Nagaland', 'Zunheboto'],
  'Odisha|JAGATSINGHAPUR': ['Odisha', 'Jagatsinghpur'],
  'Puducherry|VILLUPURAM': ['Tamil Nadu', 'Viluppuram'],
  'Punjab|CHANDIGHAR': ['Punjab', 'Mohali'],
  'Rajasthan|JHUJHUNU': ['Rajasthan', 'Jhunjhunu'],
  'Rajasthan|PRATAPGHAR': ['Rajasthan', 'Pratapgarh'],
  'Rajasthan|SRIGANGANAGAR': ['Rajasthan', 'Sri Ganganagar'],
  'Sikkim|EAST SIKKIM': ['Sikkim', 'Gangtok'],
  'Sikkim|NORTH SIKKIM': ['Sikkim', 'Mangan'],
  'Sikkim|SOUTH SIKKIM': ['Sikkim', 'Namchi'],
  'Sikkim|WEST SIKKIM': ['Sikkim', 'Gyalshing'],
  'Tamil Nadu|KARAIKAL': ['Puducherry', 'Karaikal'],
  'Tamil Nadu|PONDICHERRY': ['Puducherry', 'Pondicherry'],
  'Telangana|BHADRACHALAM': ['Telangana', 'Bhadradri Kothagudem'],
  'Telangana|BHUPALPALLI': ['Telangana', 'Jayashankar Bhupalpally'],
  'Telangana|KOTHAGUDEM COLLS': ['Telangana', 'Bhadradri Kothagudem'],
  'Telangana|Mahabuababad': ['Telangana', 'Mahabubabad'],
  'Telangana|Parkal': ['Telangana', 'Hanumakonda'],
  'Telangana|STN. JADCHERLA': ['Telangana', 'Mahabubnagar'],
  'Telangana|Secunderabad': ['Telangana', 'Hyderabad'],
  'Telangana|Trimulgherry': ['Telangana', 'Hyderabad'],
  'Telangana|ZAHEERABAD': ['Telangana', 'Sangareddy'],
  'Tripura|Agartala': ['Tripura', 'West Tripura'],
  'Tripura|Dharmanagar': ['Tripura', 'North Tripura'],
  'Tripura|Gomti': ['Tripura', 'Gomati'],
  'Uttar Pradesh|HARIDWAR': ['Uttarakhand', 'Haridwar'],
  'Uttar Pradesh|MAHRAJGANJ': ['Uttar Pradesh', 'Maharajganj'],
  'Uttar Pradesh|Prayagraj Allahabad': ['Uttar Pradesh', 'Prayagraj'],
  'Uttar Pradesh|SHRAWASTI': ['Uttar Pradesh', 'Shravasti'],
  'West Bengal|DARJILING': ['West Bengal', 'Darjeeling'],
  'West Bengal|EAST SIKKIM': ['Sikkim', 'Gangtok'],
  'West Bengal|MEDINIPUR': ['West Bengal', 'Paschim Medinipur'],
  'West Bengal|NORTH SIKKIM': ['Sikkim', 'Mangan'],
  'West Bengal|PURULIYA': ['West Bengal', 'Purulia'],
  'West Bengal|Port Blair': ['Andaman and Nicobar Islands', 'South Andaman'],
  'West Bengal|SOUTH SIKKIM': ['Sikkim', 'Namchi'],
  // The 2025 directory's
  'Andaman and Nicobar Islands|NICOBARS': ['Andaman and Nicobar Islands', 'Nicobar'],
  'Andaman and Nicobar Islands|SOUTH ANDAMANS': ['Andaman and Nicobar Islands', 'South Andaman'],
  'Andhra Pradesh|VISAKHAPATANAM': ['Andhra Pradesh', 'Visakhapatnam'],
  'Assam|SOUTH SALMARA MANCACHAR': ['Assam', 'South Salmara-Mankachar'],
  'Bihar|PURBI CHAMPARAN': ['Bihar', 'East Champaran'],
  'Chhattisgarh|GARIYABAND': ['Chhattisgarh', 'Gariaband'],
  'Chhattisgarh|Gaurella Pendra Marwahi': ['Chhattisgarh', 'Gaurela-Pendra-Marwahi'],
  'Delhi|CENTRAL': ['Delhi', 'Central Delhi'],
  'Delhi|EAST': ['Delhi', 'East Delhi'],
  'Delhi|NORTH': ['Delhi', 'North Delhi'],
  'Delhi|NORTH EAST': ['Delhi', 'North East Delhi'],
  'Delhi|NORTH WEST': ['Delhi', 'North West Delhi'],
  'Delhi|SOUTH': ['Delhi', 'South Delhi'],
  'Delhi|SOUTH EAST': ['Delhi', 'South East Delhi'],
  'Delhi|SOUTH WEST': ['Delhi', 'South West Delhi'],
  'Delhi|WEST': ['Delhi', 'West Delhi'],
  'Gujarat|AHMADABAD': ['Gujarat', 'Ahmedabad'],
  'Gujarat|ARVALLI': ['Gujarat', 'Aravalli'],
  'Gujarat|DOHAD': ['Gujarat', 'Dahod'],
  'Haryana|CHARKI DADRI': ['Haryana', 'Charkhi Dadri'],
  'Jharkhand|EAST SINGHBUM': ['Jharkhand', 'East Singhbhum'],
  'Karnataka|VIJAYNAGAR': ['Karnataka', 'Vijayanagara'],
  'Ladakh|LEH LADAKH': ['Ladakh', 'Leh'],
  'Punjab|FIROZEPUR': ['Punjab', 'Firozpur'],
  'Sikkim|EAST DISTRICT': ['Sikkim', 'Gangtok'],
  'Sikkim|NORTH DISTRICT': ['Sikkim', 'Mangan'],
  'Sikkim|SOUTH DISTRICT': ['Sikkim', 'Namchi'],
  'Sikkim|WEST DISTRICT': ['Sikkim', 'Gyalshing'],
  'Tamil Nadu|Tirupathur': ['Tamil Nadu', 'Tirupattur'],
  'Telangana|JANGOAN': ['Telangana', 'Jangaon'],
  'Telangana|JAYASHANKAR BHUPALAPALLY': ['Telangana', 'Jayashankar Bhupalpally'],
  'Telangana|Jagitial': ['Telangana', 'Jagtial'],
  'Uttar Pradesh|SANT KABEER NAGAR': ['Uttar Pradesh', 'Sant Kabir Nagar'],
  'Uttarakhand|UDAM SINGH NAGAR': ['Uttarakhand', 'Udham Singh Nagar'],
  'West Bengal|24 PARAGANAS NORTH': ['West Bengal', 'North 24 Parganas'],
  'West Bengal|24 PARAGANAS SOUTH': ['West Bengal', 'South 24 Parganas'],
  'West Bengal|DINAJPUR DAKSHIN': ['West Bengal', 'Dakshin Dinajpur'],
  'West Bengal|DINAJPUR UTTAR': ['West Bengal', 'Uttar Dinajpur'],
  'West Bengal|MEDINIPUR EAST': ['West Bengal', 'Purba Medinipur'],
  'West Bengal|MEDINIPUR WEST': ['West Bengal', 'Paschim Medinipur'],
};

/**
 * LGD's district names our list can't place by name, as "state|LGD name" →
 * [state, district]: other spellings, and districts LGD still lists that
 * were merged back (Rajasthan's nine of 2023, abolished in December 2024:
 * their tehsils went back where they came from; SUBDISTRICT_FIX places the
 * ones that went back to another district).
 */
const LGD_DISTRICT_FIX: Record<string, [string, string]> = {
  'Andaman and Nicobar Islands|Nicobars': ['Andaman and Nicobar Islands', 'Nicobar'],
  'Andaman and Nicobar Islands|South Andamans': ['Andaman and Nicobar Islands', 'South Andaman'],
  'Arunachal Pradesh|Dibang Valley': ['Arunachal Pradesh', 'Upper Dibang Valley'],
  'Assam|South Salmara Mancachar': ['Assam', 'South Salmara-Mankachar'],
  'Bihar|Purbi Champaran': ['Bihar', 'East Champaran'],
  'Chhattisgarh|Gariyaband': ['Chhattisgarh', 'Gariaband'],
  'Chhattisgarh|Kabeerdham': ['Chhattisgarh', 'Kabirdham'],
  'Chhattisgarh|Manendragarh-Chirmiri-Bharatpur(M C B)': [
    'Chhattisgarh',
    'Manendragarh-Chirmiri-Bharatpur',
  ],
  'Chhattisgarh|Mohla-Manpur-Ambagarh Chouki': ['Chhattisgarh', 'Mohla-Manpur-Ambagarh Chowki'],
  'Delhi|Central': ['Delhi', 'Central Delhi'],
  'Delhi|East': ['Delhi', 'East Delhi'],
  'Delhi|North': ['Delhi', 'North Delhi'],
  'Delhi|North East': ['Delhi', 'North East Delhi'],
  'Delhi|North West': ['Delhi', 'North West Delhi'],
  'Delhi|South': ['Delhi', 'South Delhi'],
  'Delhi|South East': ['Delhi', 'South East Delhi'],
  'Delhi|South West': ['Delhi', 'South West Delhi'],
  'Delhi|West': ['Delhi', 'West Delhi'],
  'Gujarat|Arvalli': ['Gujarat', 'Aravalli'],
  'Haryana|Charki Dadri': ['Haryana', 'Charkhi Dadri'],
  'Jharkhand|East Singhbum': ['Jharkhand', 'East Singhbhum'],
  'Karnataka|Vijayanagar': ['Karnataka', 'Vijayanagara'],
  'Ladakh|Leh Ladakh': ['Ladakh', 'Leh'],
  'Madhya Pradesh|Khandwa (East Nimar)': ['Madhya Pradesh', 'Khandwa'],
  'Madhya Pradesh|Khargone (West Nimar)': ['Madhya Pradesh', 'Khargone'],
  'Madhya Pradesh|Narsimhapur': ['Madhya Pradesh', 'Narsinghpur'],
  'Mizoram|Siaha': ['Mizoram', 'Saiha'],
  'Odisha|Jagatsinghapur': ['Odisha', 'Jagatsinghpur'],
  'Rajasthan|Anupgarh': ['Rajasthan', 'Sri Ganganagar'],
  'Rajasthan|Dudu': ['Rajasthan', 'Jaipur'],
  'Rajasthan|Gangapurcity': ['Rajasthan', 'Sawai Madhopur'],
  'Rajasthan|Jaipur (Gramin)': ['Rajasthan', 'Jaipur'],
  'Rajasthan|Jodhpur (Gramin)': ['Rajasthan', 'Jodhpur'],
  'Rajasthan|Kekri': ['Rajasthan', 'Ajmer'],
  'Rajasthan|Neem Ka Thana': ['Rajasthan', 'Sikar'],
  'Rajasthan|Sanchore': ['Rajasthan', 'Jalore'],
  'Rajasthan|Shahpura': ['Rajasthan', 'Bhilwara'],
  'Tamil Nadu|Thoothukkudi': ['Tamil Nadu', 'Thoothukudi'],
  'Tamil Nadu|Tirupathur': ['Tamil Nadu', 'Tirupattur'],
  'Telangana|Jagitial': ['Telangana', 'Jagtial'],
  'Telangana|Jangoan': ['Telangana', 'Jangaon'],
  'Telangana|Jayashankar Bhupalapally': ['Telangana', 'Jayashankar Bhupalpally'],
  'Uttar Pradesh|Mahrajganj': ['Uttar Pradesh', 'Maharajganj'],
  'Uttar Pradesh|Shrawasti': ['Uttar Pradesh', 'Shravasti'],
  'Uttarakhand|Udam Singh Nagar': ['Uttarakhand', 'Udham Singh Nagar'],
};

/**
 * Sub-districts in a district other than the one LGD files them under, by
 * LGD code: tehsils of an abolished district that went back to another
 * district than most of its tehsils, and Ladakh's tehsils in the districts
 * made since 2024 (LGD still files them under Leh and Kargil).
 */
const SUBDISTRICT_FIX: Record<number, [string, string]> = {
  // Gangapur City (abolished 2024): Todabhim, Nadoti and Balghat were Karauli's
  520: ['Rajasthan', 'Karauli'],
  521: ['Rajasthan', 'Karauli'],
  7360: ['Rajasthan', 'Karauli'],
  // Kekri (abolished 2024): Todaraisingh was Tonk's
  619: ['Rajasthan', 'Tonk'],
  // Neem Ka Thana (abolished 2024): Khetri and Udaipurwati were Jhunjhunu's
  490: ['Rajasthan', 'Jhunjhunu'],
  492: ['Rajasthan', 'Jhunjhunu'],
  // Ladakh: Leh's tehsils
  7231: ['Ladakh', 'Nubra'], // Diskit
  11: ['Ladakh', 'Nubra'], // Sumoor
  7162: ['Ladakh', 'Changthang'], // Nyoma
  7158: ['Ladakh', 'Changthang'], // Durbuk
  12: ['Ladakh', 'Sham'], // Khaltsi
  7160: ['Ladakh', 'Sham'], // Saspol
  // Ladakh: Kargil's tehsils
  6191: ['Ladakh', 'Drass'],
  14: ['Ladakh', 'Sankoo'],
  7306: ['Ladakh', 'Sankoo'], // Taisuru, in the Suru valley
  15: ['Ladakh', 'Zanskar'],
};

/**
 * Pincodes India Post itself files in the wrong state or district, by
 * pincode → [state, district]. The build lists the likely ones ("Pincodes
 * filed far from their state's others") for review.
 */
const PINCODE_FIX: Record<number, [string, string]> = {
  // "NDC BIKANER" filed under Raipur, Chhattisgarh: 334002 is Bikaner's
  334002: ['Rajasthan', 'Bikaner'],
  // Agartala's head office filed under Nirmal, Telangana
  799001: ['Tripura', 'West Tripura'],
  // Indervelli (Adilabad) filed under Prakasam, Andhra Pradesh
  504346: ['Telangana', 'Adilabad'],
  // Kansa (Visnagar, Mehsana) filed under Nagaur, Rajasthan
  384316: ['Gujarat', 'Mehsana'],
  // Melanikuzhi (Ariyalur) filed under Kozhikode, Kerala
  612906: ['Tamil Nadu', 'Ariyalur'],
};

/** A field as text, spaces tidied ("" for null) */
const text = (v: unknown): string =>
  (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim();

/** A field as a whole number (0 when it isn't one) */
const int = (v: unknown): number => {
  const n = Number(text(v));
  return Number.isInteger(n) ? n : 0;
};

/** A six-digit pincode, or 0 */
const pincodeOf = (v: unknown): number => {
  const digits = text(v).replace(/\s+/g, '');
  return /^[1-9]\d{5}$/.test(digits) ? Number(digits) : 0;
};

/** One record per line of an NDJSON file */
async function* records(file: string): AsyncGenerator<Record<string, unknown>> {
  const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.trim()) yield JSON.parse(line) as Record<string, unknown>;
  }
}

const stateFixes = new Map(Object.entries(STATE_FIX).map(([k, v]) => [compactKey(k), v]));

/** Our name of a state as a directory writes it, or null */
function stateOf(raw: unknown): string | null {
  const name = text(raw);
  if (!name || /^n\.?\s?a\.?$/i.test(name)) return null;
  return stateFixes.get(compactKey(name)) ?? stateNamed(name);
}

/** Districts by state, by every name they go by (compactKey → our name) */
const districtsByKey = new Map<string, Map<string, string>>();
for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
  const byKey = new Map<string, string>();
  for (const d of districts) {
    for (const name of [d.name, ...(d.aliases ?? [])]) {
      if (!byKey.has(compactKey(name))) byKey.set(compactKey(name), d.name);
    }
  }
  districtsByKey.set(state, byKey);
}

const knownDistrict = (state: string, district: string) =>
  INDIA_DISTRICTS_ALL[state]?.some((d) => d.name === district) ?? false;

/** A fixes table keyed by our state and the filed name's compactKey */
function fixTable(
  table: Record<string, [string, string]>,
  label: string
): Map<string, [string, string]> {
  const out = new Map<string, [string, string]>();
  for (const [key, [state, district]] of Object.entries(table)) {
    if (!knownDistrict(state, district)) {
      throw new Error(`${label} ${key}: unknown ${state} / ${district}`);
    }
    const bar = key.indexOf('|');
    const filedState = stateOf(key.slice(0, bar)) ?? key.slice(0, bar);
    out.set(`${filedState}|${compactKey(key.slice(bar + 1))}`, [state, district]);
  }
  return out;
}

const postFixes = fixTable(POST_DISTRICT_FIX, 'POST_DISTRICT_FIX');
const lgdFixes = fixTable(LGD_DISTRICT_FIX, 'LGD_DISTRICT_FIX');
for (const [label, table] of [
  ['SUBDISTRICT_FIX', SUBDISTRICT_FIX],
  ['PINCODE_FIX', PINCODE_FIX],
] as const) {
  for (const [code, [state, district]] of Object.entries(table)) {
    if (!knownDistrict(state, district)) {
      throw new Error(`${label} ${code}: unknown ${state} / ${district}`);
    }
  }
}

/** Our [state, district] for a district as a directory files it, or null */
function districtOf(
  state: string | null,
  filed: string,
  fixes: Map<string, [string, string]>
): [string, string] | null {
  if (!state || !filed) return null;
  const key = compactKey(filed);
  const fixed = fixes.get(`${state}|${key}`);
  if (fixed) return fixed;
  const name = districtsByKey.get(state)?.get(key);
  return name ? [state, name] : null;
}

/** A name tidied: spaces, marks at its ends, capitals ("" when it holds no letter) */
function tidy(raw: string): string {
  let name = raw
    .replace(/[|;*`"[\]{}_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,\-/:]+|[\s.,\-/:]+$/g, '')
    .trim();
  if (!/[a-z]/i.test(name) || /^n\.?\s?a\.?$/i.test(name)) return '';
  if (name === name.toUpperCase()) name = titleCaseName(name);
  return name;
}

/**
 * A directory's name for a place, and another name it gives: brackets go
 * ("Bibipur (183)", "Dungamal (Ct)", "Rampur (Part)", "Nawabganj (Bara
 * Banki)"), and "Naurangwala Urf Naraingarh", "Rampur @ Ramnagar" and
 * "Kalyanpur/Kalyanpura" are a name and another.
 */
function namesOf(raw: string): { name: string; alias: string } {
  let text = raw.replace(/\s*\([^)]*\)?/g, ' ').replace(/\s+/g, ' ');
  let alias = '';
  const other = /\s+urf\.?\s+|\s*@\s*|(?<=\p{L}{3})\s*\/\s*(?=\p{L}{3})/iu.exec(text);
  if (other) {
    alias = text.slice(other.index + other[0].length);
    text = text.slice(0, other.index);
  }
  const name = tidy(text);
  const second = tidy(alias);
  return { name, alias: second && compactKey(second) !== compactKey(name) ? second : '' };
}

/**
 * The word in a name's brackets ("Nagpur (Urban)": "Urban", "Sambalpur (M)":
 * "M"), or "": what tells two sub-districts of one name in one district apart
 */
function bracketWord(raw: string): string {
  const inside = /\(([^)]*)\)/.exec(raw)?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
  return /[a-z]/i.test(inside) ? inside : '';
}

/** Bracket words written out, as names say them ("Srinagar North") */
const SIDE_WORDS: Record<string, string> = {
  n: 'North',
  s: 'South',
  e: 'East',
  w: 'West',
  north: 'North',
  south: 'South',
  east: 'East',
  west: 'West',
  central: 'Central',
  rural: 'Rural',
  urban: 'Urban',
};

/** A name with the word that tells it from its namesake: "Nagpur Urban", "Sambalpur (M)" */
function withBracketWord(name: string, word: string): string {
  const side = SIDE_WORDS[word.toLowerCase().replace(/[^a-z]/g, '')];
  return side ? `${name} ${side}` : `${name} (${word})`;
}

/** A name in a script other than Latin ("पुणे"), or "" (LGD often repeats the English name) */
function localName(raw: unknown, english: string): string {
  // Brackets go, as in English names ("रामपुर (220)")
  const name = text(raw)
    .replace(/\s*\([^)]*\)?/g, ' ')
    .replace(/[|;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || name === english) return '';
  const other = [...name].some((ch) => /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch));
  return other ? name : '';
}

/** Rows as a JSON array, one per line (diffs stay readable), after a header */
function writeRows(
  file: string,
  header: Record<string, unknown>,
  lists: Record<string, readonly string[]>
): void {
  const head = JSON.stringify(header).slice(0, -1);
  const parts = Object.entries(lists).map(
    ([key, rows]) =>
      `${JSON.stringify(key)}:[${rows.length ? '\n' : ''}${rows.map((r) => JSON.stringify(r)).join(',\n')}${rows.length ? '\n' : ''}]`
  );
  writeFileSync(file, `${head},${parts.join(',\n')}}\n`);
}

const versionOf = (content: unknown) =>
  createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 12);

/** Counts of a name, for the "couldn't place" lists */
const tally = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

const printTally = (title: string, map: Map<string, number>, max = 60) => {
  if (map.size === 0) return;
  console.info(`\n${title} (${map.size}):`);
  for (const [key, n] of [...map].sort((a, b) => b[1] - a[1]).slice(0, max)) {
    console.info(`  ${n}\t${key}`);
  }
};

const printList = (title: string, list: readonly string[], max = 60) => {
  if (list.length === 0) return;
  console.info(`\n${title} (${list.length}):`);
  for (const line of list.slice(0, max)) console.info(`  ${line}`);
};

/**
 * Local body types that are towns (LGD's names): municipal corporations,
 * municipalities and councils, town panchayats (nagar panchayats) and
 * notified area councils. Not the panchayats of districts, blocks and
 * villages, nor councils of villages and areas.
 */
const URBAN_TYPES = new Set(
  [
    'Municipal Corporations',
    'Municipal Corporation',
    'Municipality',
    'Town Panchayat',
    'Notified Area Council',
    'Town Municipal Council',
    'City Municipal Council',
    'NCT Municipal Council',
  ].map((t) => t.toLowerCase())
);

/** Words of a local body's name that say what it is, not where ("Pune Municipal Corporation") */
const BODY_WORDS =
  /\b(?:municipal\s+(?:corporation|council|board|committee)|municipality|mahanagar\s*palika|mahanagara\s*palike|nagar\s*(?:panchayat|palika\s*parishad|palika|parishad|nigam)|town\s*(?:panchayat|area\s*committee|area|committee|council)|notified\s*area\s*(?:council|committee)|cantonment\s*board|industrial\s*township|city\s*(?:council|corporation)|corporation(?:\s+of)?|co-?operation|munc?ipal(?:\s+council)?|ina|tc|mb)\b/gi;

/** Body names that are a city by another name */
const TOWN_NAME_FIX: Record<string, string> = {
  'Maharashtra|brihanmumbai': 'Mumbai',
  'Karnataka|bruhat bengaluru': 'Bengaluru',
  'Karnataka|bangalore': 'Bengaluru',
  'Rajasthan|jaipur heritage': 'Jaipur',
};

/**
 * A local body's town name: "Pune Municipal Corporation" → "Pune",
 * "Municipal Committee Chrari Sharief" → "Chrari Sharief", "Nawabganj
 * (Bara Banki)" → "Nawabganj", "Greater Hyderabad" → "Hyderabad", a
 * corporation's half ("Jodhpur North") → the city. "" for none.
 */
function townName(raw: string, state: string, type: string): { name: string; alias: string } {
  // A file reference where a name should be ("KV 33 of 2024 UDUHD-CMO-e-file-…"): no town
  if (/\bof\s+(?:19|20)\d\d\b|e-file/i.test(raw)) return { name: '', alias: '' };
  // "No. 4 Veerapandi": Veerapandi
  const { name, alias } = namesOf(raw.replace(BODY_WORDS, ' ').replace(/^\s*no\.?\s*\d+\s+/i, ''));
  if (!name) return { name: '', alias: '' };
  let town = TOWN_NAME_FIX[`${state}|${name.toLowerCase()}`] ?? name;
  town = town.replace(/^greater\s+(?=\S)/i, '');
  if (/corporation/i.test(type)) town = town.replace(/\s+(?:north|south|east|west|heritage)$/i, '');
  return { name: tidy(town), alias };
}

interface SubDistrict {
  code: number;
  state: string;
  district: string;
  name: string;
  local: string;
  alias: string;
}

interface Village {
  code: number;
  name: string;
  sub: number;
  pin: number;
  local: string;
  alias: string;
}

interface Town {
  code: number;
  state: string;
  name: string;
  local: string;
  alias: string;
  /** Votes for its district from what it covers ("State|District" → count) */
  votes: Map<string, number>;
}

interface Office {
  name: string | null;
  kind: string;
  district: string | null;
  state: string | null;
}

async function main(): Promise<void> {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: build-place-data.ts <folder with the fetched sources>');
    process.exit(1);
  }
  const source = (name: string) => {
    const file = path.join(folder, name, `${name}.ndjson`);
    if (!existsSync(file)) throw new Error(`Missing ${file}: run fetch-place-sources.ts first`);
    return file;
  };

  // ── Sub-districts, and LGD's district codes ──
  const subs = new Map<number, SubDistrict>();
  // Each sub-district's bracket word ("Urban"), for namesakes in one district
  const subWords = new Map<number, string>();
  const lgdDistricts = new Map<number, [string, string] | null>();
  const districtLocal = new Map<string, string>(); // "State|District" → local name
  const stateLocal = new Map<string, string>();
  const unplacedDistricts = new Map<string, number>();
  for await (const r of records(source('subdistricts'))) {
    const state = stateOf(r.state_name_english);
    const filed = text(r.district_name_english);
    const place = districtOf(state, filed, lgdFixes);
    const districtCode = int(r.district_code);
    if (!lgdDistricts.has(districtCode)) lgdDistricts.set(districtCode, place);
    if (!place) {
      tally(unplacedDistricts, `${state ?? text(r.state_name_english)}|${filed}`);
      continue;
    }
    const subCode = int(r.subdistrict_code);
    // A tehsil now in another district than LGD files it under
    const home = SUBDISTRICT_FIX[subCode] ?? place;
    // A district's local name only from tehsils LGD files under that very district
    const dLocal = home === place ? localName(r.district_name_local, filed) : '';
    if (dLocal && !districtLocal.has(home.join('|'))) districtLocal.set(home.join('|'), dLocal);
    const sLocal = localName(r.state_name_local, home[0]);
    if (sLocal && !stateLocal.has(home[0])) stateLocal.set(home[0], sLocal);
    // "Balsamand St": a sub-tehsil; the name is the place
    const rawName = text(r.subdistrict_name_english).replace(/\s+st\.?$/i, '');
    const { name, alias } = namesOf(rawName);
    if (!name) continue;
    if (bracketWord(rawName)) subWords.set(subCode, bracketWord(rawName));
    subs.set(subCode, {
      code: subCode,
      state: home[0],
      district: home[1],
      name,
      local: localName(r.subdistrict_name_local, name),
      alias,
    });
  }

  // ── Villages, with their pincodes ──
  const villagePins = new Map<number, number>();
  for await (const r of records(source('village-pins'))) {
    const pin = pincodeOf(r.pincode);
    if (pin) villagePins.set(int(r.villageCode), pin);
  }
  const villages: Village[] = [];
  const villageSub = new Map<number, number>(); // every village's sub-district, for local bodies
  const sameName = new Map<string, Village>(); // "sub|key" → the village kept
  let withoutSub = 0;
  let subsFromVillages = 0;
  let unnamed = 0;
  let twins = 0;
  const villageCodes = new Set<number>();
  let repeated = 0;
  for await (const r of records(source('villages'))) {
    const code = int(r.villageCode);
    const subCode = int(r.subdistrictCode);
    if (!code) continue;
    // A village LGD lists under two sub-districts (it straddles them): the first
    if (villageCodes.has(code)) {
      repeated++;
      continue;
    }
    villageCodes.add(code);
    villageSub.set(code, subCode);
    const districtCode = int(r.districtCode);
    if (!lgdDistricts.has(districtCode)) {
      lgdDistricts.set(
        districtCode,
        districtOf(stateOf(r.stateNameEnglish), text(r.districtNameEnglish), lgdFixes)
      );
    }
    // A tehsil newer than LGD's list of them: made from the village's own fields
    if (!subs.has(subCode) && subCode > 0) {
      const place = districtOf(stateOf(r.stateNameEnglish), text(r.districtNameEnglish), lgdFixes);
      const home = SUBDISTRICT_FIX[subCode] ?? place;
      const rawName = text(r.subdistrictNameEnglish).replace(/\s+st\.?$/i, '');
      const sub = namesOf(rawName);
      if (home && sub.name) {
        if (bracketWord(rawName)) subWords.set(subCode, bracketWord(rawName));
        subs.set(subCode, {
          code: subCode,
          state: home[0],
          district: home[1],
          name: sub.name,
          local: localName(r.subdistrictNameLocal, sub.name),
          alias: sub.alias,
        });
        subsFromVillages++;
      }
    }
    if (!subs.has(subCode)) {
      withoutSub++;
      continue;
    }
    const { name, alias } = namesOf(text(r.villageNameEnglish));
    if (!name) {
      unnamed++;
      continue;
    }
    // Two villages of one name in one sub-district are one place to a search
    const key = `${subCode}|${compactKey(name)}`;
    const had = sameName.get(key);
    if (had) {
      twins++;
      if (!had.pin) had.pin = villagePins.get(code) ?? 0;
      if (!had.alias && alias) had.alias = alias;
      continue;
    }
    const village: Village = {
      code,
      name,
      sub: subCode,
      pin: villagePins.get(code) ?? 0,
      local: localName(r.villageNameLocal, name),
      alias,
    };
    sameName.set(key, village);
    villages.push(village);
  }

  // Sub-districts of one name in one district ("Nagpur (Urban)" and "Nagpur
  // (Rural)" were two "Nagpur Taluka"s): the bracket word that tells them
  // apart stays in the name (8 Dec 2026)
  const namesakes = new Map<string, SubDistrict[]>();
  for (const s of subs.values()) {
    const key = `${s.state}|${s.district}|${compactKey(s.name)}`;
    namesakes.set(key, [...(namesakes.get(key) ?? []), s]);
  }
  let subsToldApart = 0;
  const subsStillAlike: string[] = [];
  for (const group of namesakes.values()) {
    if (group.length < 2) continue;
    for (const s of group) {
      const word = subWords.get(s.code);
      if (!word) continue;
      // The name they share stays its other name: "Nagpur Taluka" still names both
      if (!s.alias) s.alias = s.name;
      s.name = withBracketWord(s.name, word);
      subsToldApart++;
    }
    const names = new Set(group.map((s) => compactKey(s.name)));
    if (names.size < group.length) {
      subsStillAlike.push(group.map((s) => `${s.code} ${s.name}`).join(' = '));
    }
  }

  // ── Towns: the urban local bodies, in the district most of what they cover is in ──
  const towns = new Map<number, Town>();
  const bodyTypes = new Map<string, number>();
  const coverageTypes = new Map<string, number>();
  for await (const r of records(source('localbodies'))) {
    const type = text(r.localBodyTypeName);
    tally(bodyTypes, type);
    if (!URBAN_TYPES.has(type.toLowerCase())) continue;
    const code = int(r.localBodyCode);
    let town = towns.get(code);
    if (!town) {
      const state = stateOf(r.stateNameEnglish);
      if (!state) continue;
      const { name, alias } = townName(text(r.localBodyNameEnglish), state, type);
      if (!name) continue;
      town = {
        code,
        state,
        name,
        local: localName(r.localBodyNameLocal, name),
        alias,
        votes: new Map(),
      };
      towns.set(code, town);
    }
    const entityType = text(r.entityType).toLowerCase();
    tally(coverageTypes, entityType);
    const entity = int(r.entityCode);
    let place: [string, string] | null | undefined = null;
    if (entityType === 'district') place = lgdDistricts.get(entity);
    // LGD writes it "subistrict"
    else if (entityType.startsWith('sub')) {
      const sub = subs.get(entity);
      place = sub ? [sub.state, sub.district] : null;
    } else if (entityType === 'village') {
      const sub = subs.get(villageSub.get(entity) ?? -1);
      place = sub ? [sub.state, sub.district] : null;
    }
    if (place) tally(town.votes, place.join('|'));
  }
  const townRows: string[] = [];
  const townDistricts = new Map<string, string | null>(); // "State|town key" → district (null: two)
  let townsUnplaced = 0;
  for (const town of towns.values()) {
    let best: string | null = null;
    let most = 0;
    for (const [key, n] of town.votes) {
      if (n > most || (n === most && best !== null && key < best)) {
        best = key;
        most = n;
      }
    }
    if (!best) {
      townsUnplaced++;
      continue;
    }
    const [state, district] = best.split('|');
    // A town of a district that is part of one city (Mumbai, Delhi) is that city
    if (INDIA_DISTRICTS_ALL[state]?.find((d) => d.name === district)?.city) continue;
    if (state !== town.state && town.state) {
      // Covered areas in another state: trust the body's own state
      continue;
    }
    const key = `${state}|${compactKey(town.name)}`;
    const had = townDistricts.get(key);
    if (had === undefined) townDistricts.set(key, district);
    else if (had !== district) townDistricts.set(key, null);
    townRows.push(
      [town.code, state, district, town.name, town.local, town.alias].join('|').replace(/\|+$/, '')
    );
  }
  townRows.sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1]) || a.localeCompare(b));

  // ── Post offices: pincodes, their districts and areas ──
  const knownTowns = new Map<string, Map<string, string | null>>();
  const addTown = (state: string, town: string, district: string) => {
    let byKey = knownTowns.get(state);
    if (!byKey) knownTowns.set(state, (byKey = new Map()));
    const key = compactKey(town);
    const had = byKey.get(key);
    if (had === undefined) byKey.set(key, district);
    else if (had !== district) byKey.set(key, null);
  };
  for (const [state, districts] of Object.entries(INDIAN_DISTRICTS)) {
    for (const [district, list] of Object.entries(districts)) {
      for (const town of list) addTown(state, town, district);
    }
  }
  for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
    for (const d of districts) if (!d.city) addTown(state, d.hq, d.name);
  }
  for (const [key, district] of townDistricts) {
    if (!district) continue;
    const [state, townKey] = key.split('|');
    if (!knownTowns.get(state)?.has(townKey)) addTown(state, townKey, district);
  }

  const offices = new Map<number, Office[]>();
  const unplacedOffices = new Map<string, number>();
  const officeKinds = new Map<string, number>();
  for await (const r of records(source('pincodes'))) {
    const pin = pincodeOf(r.pincode);
    if (!pin) continue;
    const filedState = text(r.statename);
    const filedDistrict = text(r.district);
    const state = stateOf(filedState);
    const place = districtOf(state, filedDistrict, postFixes);
    if (!place) tally(unplacedOffices, `${state ?? filedState}|${filedDistrict}`);
    const kind = text(r.officetype).toUpperCase();
    tally(officeKinds, kind);
    const list = offices.get(pin) ?? [];
    list.push({
      name: postOfficePlaceName(text(r.officename)),
      // Sub offices are "PO" in the 2025 directory, "SO" before
      kind: kind === 'SO' ? 'PO' : kind,
      district: place ? place.join('|') : null,
      state: place ? place[0] : state,
    });
    offices.set(pin, list);
  }

  const top = (counts: Map<string, number>): string | null => {
    let best: string | null = null;
    let most = 0;
    for (const [key, n] of counts) {
      if (n > most || (n === most && best !== null && key < best)) {
        best = key;
        most = n;
      }
    }
    return best;
  };

  // The first three digits of the pincodes India Post files under each
  // district: the area of the country its post offices are in
  const filedAreas = new Map<string, Set<string>>();
  for (const [pin, list] of offices) {
    for (const o of list) {
      if (!o.district) continue;
      const areas = filedAreas.get(o.district) ?? new Set<string>();
      areas.add(String(pin).slice(0, 3));
      filedAreas.set(o.district, areas);
    }
  }
  /**
   * Whether a town's district can be a pincode's: India Post files pincodes
   * of its area there, or files none there at all (a district made since,
   * whose offices it still files under the one it came from). A sub office
   * named like a town far away isn't that town: "Suraj Pur SO" (276306, Mau)
   * isn't Surajpur, Gautam Buddh Nagar (8 Dec 2026).
   */
  const townFits = (district: string, pin: number) => {
    const areas = filedAreas.get(district);
    return !areas || areas.has(String(pin).slice(0, 3));
  };

  // Each pincode's district: its head or sub office's town's where that
  // fits (India Post's own name can be one from before a district split),
  // else the one India Post files most of its offices under, else the town's
  const pinDistrict = new Map<number, string | null>();
  const pinState = new Map<number, string | null>();
  const townRefused: string[] = [];
  let pinsFixed = 0;
  for (const [pin, list] of offices) {
    const byTown = new Map<string, number>();
    const byFiled = new Map<string, number>();
    const byState = new Map<string, number>();
    for (const o of list) {
      if (o.state) tally(byState, o.state);
      if (o.district) tally(byFiled, o.district);
      if (o.name && o.state && (o.kind === 'HO' || o.kind === 'PO')) {
        const district = knownTowns.get(o.state)?.get(compactKey(o.name));
        if (district) tally(byTown, `${o.state}|${district}`);
      }
    }
    const fitting = new Map([...byTown].filter(([district]) => townFits(district, pin)));
    const fixed = PINCODE_FIX[pin];
    if (fixed) pinsFixed++;
    const district = fixed ? fixed.join('|') : (top(fitting) ?? top(byFiled) ?? top(byTown));
    const town = top(byTown);
    if (!fixed && town && town !== district) townRefused.push(`${pin}: ${town} → ${district}`);
    pinDistrict.set(pin, district);
    pinState.set(pin, district ? district.split('|')[0] : top(byState));
  }

  // Pincodes filed in a state none of whose other pincodes begin with the
  // same two digits: likely India Post's own slip ("NDC BIKANER", 334002,
  // filed under Raipur, Chhattisgarh), for PINCODE_FIX. Enclaves (Mahe,
  // Yanam) are real and stay as filed
  const firstTwo = new Map<string, Map<string, number>>(); // state → first two digits → pincodes
  for (const [pin, state] of pinState) {
    if (!state) continue;
    const counts = firstTwo.get(state) ?? new Map<string, number>();
    tally(counts, String(pin).slice(0, 2));
    firstTwo.set(state, counts);
  }
  const strayPins: string[] = [];
  for (const [pin, state] of pinState) {
    if (!state || PINCODE_FIX[pin]) continue;
    if ((firstTwo.get(state)?.get(String(pin).slice(0, 2)) ?? 0) <= 2) {
      strayPins.push(
        `${pin}: ${pinDistrict.get(pin) ?? state} (${(offices.get(pin) ?? []).map((o) => o.name).join(', ')})`
      );
    }
  }

  // Branch offices that are a village of the same name (its pincode's, or its district's) aren't areas too
  const villageAt = new Set<string>();
  for (const v of villages) {
    const key = compactKey(v.name);
    const sub = subs.get(v.sub);
    if (v.pin) villageAt.add(`${v.pin}|${key}`);
    if (sub) villageAt.add(`${sub.state}|${sub.district}|${key}`);
  }
  let branchVillages = 0;
  let branchAreas = 0;

  // Towns of the gazetteer no district list places: the district of the
  // pincodes whose offices bear the town's name, when they agree
  const pinsByOffice = new Map<string, Set<number>>();
  for (const [pin, list] of offices) {
    for (const o of list) {
      if (!o.name || !o.state) continue;
      const key = `${o.state}|${compactKey(o.name)}`;
      const set = pinsByOffice.get(key) ?? new Set<number>();
      set.add(pin);
      pinsByOffice.set(key, set);
    }
  }
  const derivedTowns: string[] = [];
  for (const entry of [...INDIAN_CITIES, ...EXTRA_INDIA_TOWNS]) {
    const comma = entry.indexOf(',');
    if (comma < 0) continue;
    const town = entry.slice(0, comma).trim();
    const state = stateNamed(entry.slice(comma + 1).trim());
    if (!state || knownTowns.get(state)?.has(compactKey(town))) continue;
    const pins = pinsByOffice.get(`${state}|${compactKey(town)}`);
    if (!pins) continue;
    const districts = new Set(
      [...pins].map((p) => pinDistrict.get(p)).filter((d): d is string => Boolean(d))
    );
    if (districts.size !== 1) continue;
    const [district] = [...districts];
    if (district.split('|')[0] !== state) continue;
    derivedTowns.push(`${state}|${town}|${district.split('|')[1]}`);
  }
  derivedTowns.sort();

  const districtList = [
    ...new Set([...pinDistrict.values()].filter((d): d is string => Boolean(d))),
  ].sort();
  const districtIndex = new Map(districtList.map((d, i) => [d, i]));
  const states = [...INDIA_STATES].sort();
  const stateIndex = new Map(states.map((s, i) => [s, i]));
  const pinRows: string[] = [];
  let withDistrict = 0;
  for (const pin of [...offices.keys()].sort((a, b) => a - b)) {
    const list = offices.get(pin) ?? [];
    const district = pinDistrict.get(pin) ?? null;
    if (district) withDistrict++;
    const state = pinState.get(pin) ?? null;
    const areas: string[] = [];
    const branches: string[] = [];
    const seen = new Set<string>();
    const add = (to: string[], name: string) => {
      const key = compactKey(name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      to.push(name.replace(/[|;]/g, ' ').trim());
    };
    for (const o of list) if (o.name && (o.kind === 'HO' || o.kind === 'PO')) add(areas, o.name);
    // Branch offices, mostly villages': those no village of the name answers for
    for (const o of list) {
      if (!o.name || o.kind !== 'BO') continue;
      const key = compactKey(o.name);
      if (
        villageAt.has(`${pin}|${key}`) ||
        (o.district ? villageAt.has(`${o.district}|${key}`) : false)
      ) {
        branchVillages++;
        continue;
      }
      branchAreas++;
      add(branches, o.name);
    }
    pinRows.push(
      [
        pin,
        district ? districtIndex.get(district) : '',
        state && stateIndex.has(state) ? stateIndex.get(state) : '',
        areas.join(';'),
        branches.join(';'),
      ]
        .join('|')
        .replace(/\|+$/, '')
    );
  }

  // ── Write ──
  // The day the sources were fetched (their meta.json), not the day of the build
  const fetchedOn = (...names: string[]): string => {
    let newest = '';
    for (const name of names) {
      try {
        const meta = JSON.parse(readFileSync(path.join(folder, name, 'meta.json'), 'utf8')) as {
          fetched?: string;
        };
        const day = String(meta.fetched ?? '').slice(0, 10);
        if (/^\d{4}-\d\d-\d\d$/.test(day) && day > newest) newest = day;
      } catch {
        // No meta.json: the day of the build
      }
    }
    return newest || new Date().toISOString().slice(0, 10);
  };
  const pinContent = { states, districts: districtList, pincodes: pinRows, towns: derivedTowns };
  writeRows(
    OUT_PINCODES,
    {
      version: versionOf(pinContent),
      source: `India Post, All India Pincode Directory (data.gov.in, GODL-India), read ${fetchedOn('pincodes')}; mapped onto data/india-districts-all.ts by scripts/build-place-data.ts`,
      states,
      districts: districtList,
    },
    // "pincode|district index|state index|head and sub offices|branch offices"
    { pincodes: pinRows, towns: derivedTowns }
  );

  const subRows = [...subs.values()]
    .sort((a, b) => a.code - b.code)
    .map((s) =>
      [s.code, s.state, s.district, s.name, s.local, s.alias].join('|').replace(/\|+$/, '')
    );
  const districtLocalRows = [...districtLocal].map(([k, v]) => `${k}|${v}`).sort();
  const stateLocalRows = [...stateLocal].map(([k, v]) => `${k}|${v}`).sort();
  const adminContent = { subRows, townRows, districtLocalRows, stateLocalRows };
  writeRows(
    OUT_ADMIN,
    {
      version: versionOf(adminContent),
      source: `Local Government Directory, Ministry of Panchayati Raj (data.gov.in, GODL-India), read ${fetchedOn('subdistricts', 'localbodies')}; sub-districts and urban local bodies, mapped onto data/india-districts-all.ts by scripts/build-place-data.ts`,
    },
    {
      // "LGD code|State|District|Name|Local name|Other name"
      subdistricts: subRows,
      // "LGD code|State|District|Town|Local name|Other name"
      towns: townRows,
      // "State|District|Local name"
      districtNames: districtLocalRows,
      // "State|Local name"
      stateNames: stateLocalRows,
    }
  );

  // Villages sorted by name as services/places/villages.ts halves them: compactKey, then code
  const keyed = villages.map((v) => ({ v, key: compactKey(v.name) }));
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.v.code - b.v.code));
  const villageRows = keyed.map(({ v }) =>
    [v.code, v.name, v.sub, v.pin || '', v.local, v.alias].join('|').replace(/\|+$/, '')
  );
  writeRows(
    OUT_VILLAGES,
    {
      version: versionOf(villageRows),
      source: `Local Government Directory, Ministry of Panchayati Raj (data.gov.in, GODL-India), villages and villages with PIN codes, read ${fetchedOn('villages', 'village-pins')}; built by scripts/build-place-data.ts`,
    },
    // "LGD code|Name|Sub-district LGD code|Pincode|Local name|Other name", by name
    { villages: villageRows }
  );

  console.info(
    `Sub-districts: ${subs.size} (${subsFromVillages} known only from their villages). Villages: ${villages.length} kept (${twins} twins of a name in one sub-district, ${repeated} listed twice, ` +
      `${withoutSub} in no known sub-district, ${unnamed} unnamed), ${villages.filter((v) => v.pin).length} with a pincode.\n` +
      `Towns: ${townRows.length} (${towns.size} urban bodies, ${townsUnplaced} without a district).\n` +
      `Pincodes: ${pinRows.length} (${withDistrict} with a district); branch offices: ${branchVillages} are villages, ${branchAreas} kept as areas; ` +
      `gazetteer towns placed: ${derivedTowns.length}.`
  );
  console.info(
    `Pincode districts: ${townRefused.length} kept as India Post files them over a sub office's namesake town elsewhere, ${pinsFixed} from PINCODE_FIX.\n` +
      `Sub-districts: ${subsToldApart} named apart by their bracket word; ${subsStillAlike.length} groups still alike (the place model keeps one of each).`
  );
  printList("Pincodes left in India Post's district, not a namesake town's", townRefused, 40);
  printList("Pincodes filed far from their state's others (check them; PINCODE_FIX)", strayPins);
  printList('Sub-districts of one district still alike', subsStillAlike, 40);
  printTally('LGD districts not placed (sub-districts)', unplacedDistricts);
  printTally('India Post districts not placed (offices)', unplacedOffices);
  printTally('Local body types (all)', bodyTypes, 80);
  printTally('Coverage entity types (urban bodies)', coverageTypes);
  printTally('Office types', officeKinds);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
