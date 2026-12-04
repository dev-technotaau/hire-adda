/**
 * Build data/india-pincodes.json from India Post's pincode directory
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The place search's pincodes and post-office areas (services/places), and
 * the district of every town the district lists don't name, come from India
 * Post's "All India Pincode Directory" on data.gov.in (Government Open Data
 * Licence - India). Read 3 Dec 2026 from
 * https://www.data.gov.in/sites/default/files/dataurl31052019/Pincode_30052019.csv
 * (16.4 MB, 155,599 offices, 19,252 pincodes, the May 2019 edition).
 *
 * The directory names districts as they were in 2019, often misspelt, and
 * sometimes files an office under the wrong state or a sub-district. Each is
 * mapped onto data/india-districts-all.ts: by name and aliases, then by the
 * corrections below. A pincode is in the district of its head or sub office's
 * town when that town is a known town of a district (it follows districts
 * made after 2019), else in the district most of its offices name.
 *
 * Usage (from backend/, with the CSV downloaded first):
 *   npx ts-node --transpile-only src/scripts/build-place-data.ts <path to the CSV>
 *
 * Then commit data/india-pincodes.json. Nothing else is needed: the place
 * index and the jobs, candidates and companies indices rebuild on the next
 * deploy by themselves, because this data's version is part of their layout
 * (services/places/version.ts). The Places suggestion list is not touched:
 * pincodes and post offices are search places, not entries people pick for
 * their profiles.
 */
import { createHash } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { INDIAN_CITIES } from '../data/indian-cities';
import { INDIAN_DISTRICTS } from '../data/indian-districts';
import { INDIA_DISTRICTS_ALL } from '../data/india-districts-all';
import { EXTRA_INDIA_TOWNS } from '../ingest/geo/india-location';
import { INDIA_STATES, stateNamed } from '../ingest/geo/india-places';
import { compactKey, postOfficePlaceName } from '../services/places/normalize';

const OUT = path.join(__dirname, '../data/india-pincodes.json');

/** The directory's state names that aren't spelt as ours. */
const STATE_FIX: Record<string, string> = {
  'Andaman and Nico.In.': 'Andaman and Nicobar Islands',
  Chattisgarh: 'Chhattisgarh',
  'Dadra and Nagar Hav.': 'Dadra and Nagar Haveli and Daman and Diu',
  'Daman and Diu': 'Dadra and Nagar Haveli and Daman and Diu',
  Megalaya: 'Meghalaya',
  Pondicherry: 'Puducherry',
};

/**
 * The directory's district names our list can't place by name, as
 * "state as filed|district as filed" → [state, district]: misspellings,
 * sub-districts and towns filed as districts, offices filed under the
 * neighbouring state, and districts renamed or split since 2019.
 */
const DISTRICT_FIX: Record<string, [string, string]> = {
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
  'Chattisgarh|BALOD BAZER': ['Chhattisgarh', 'Baloda Bazar'],
  'Chattisgarh|BALRAMPUR': ['Chhattisgarh', 'Balrampur-Ramanujganj'],
  'Chattisgarh|JASPUR': ['Chhattisgarh', 'Jashpur'],
  'Chattisgarh|Jagdalpur': ['Chhattisgarh', 'Bastar'],
  'Chattisgarh|Makdi': ['Chhattisgarh', 'Kondagaon'],
  'Dadra and Nagar Hav.|DADRA  NAGAR HAVELI': [
    'Dadra and Nagar Haveli and Daman and Diu',
    'Dadra and Nagar Haveli',
  ],
  'Gujarat|Ahmedabad City': ['Gujarat', 'Ahmedabad'],
  'Gujarat|BOTAB': ['Gujarat', 'Botad'],
  'Gujarat|DEVBHOOMI DWERKA': ['Gujarat', 'Devbhumi Dwarka'],
  'Haryana|Ambala City': ['Haryana', 'Ambala'],
  'Jammu and Kashmir|BANDIPUR': ['Jammu and Kashmir', 'Bandipore'],
  'Jammu and Kashmir|Bandipur': ['Jammu and Kashmir', 'Bandipore'],
  'Jammu and Kashmir|Leh': ['Ladakh', 'Leh'],
  'Jammu and Kashmir|KARGIL': ['Ladakh', 'Kargil'],
  'Jammu and Kashmir|Kargil': ['Ladakh', 'Kargil'],
  'Jharkhand|GIRIDH': ['Jharkhand', 'Giridih'],
  'Karnataka|Arsikere': ['Karnataka', 'Hassan'],
  'Karnataka|Athani': ['Karnataka', 'Belagavi'],
  'Karnataka|BENGALURU': ['Karnataka', 'Bengaluru Urban'],
  'Karnataka|Bangalore': ['Karnataka', 'Bengaluru Urban'],
  'Karnataka|Bengaluru': ['Karnataka', 'Bengaluru Urban'],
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
  'Megalaya|Jaintia Hills': ['Meghalaya', 'West Jaintia Hills'],
  'Megalaya|Shillong': ['Meghalaya', 'East Khasi Hills'],
  'Megalaya|Tura': ['Meghalaya', 'West Garo Hills'],
  'Mizoram|Aizawal': ['Mizoram', 'Aizawl'],
  'Mizoram|Mammit': ['Mizoram', 'Mamit'],
  'Nagaland|Zunhebotto': ['Nagaland', 'Zunheboto'],
  'Odisha|JAGATSINGHAPUR': ['Odisha', 'Jagatsinghpur'],
  'Pondicherry|VILLUPURAM': ['Tamil Nadu', 'Viluppuram'],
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
};

/** One CSV line's fields (the directory quotes fields that hold a comma). */
function csvFields(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      fields.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  fields.push(field);
  return fields.map((f) => f.trim());
}

interface Office {
  name: string | null;
  kind: string;
  district: string | null;
  state: string | null;
}

function main(): void {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error('Usage: ts-node src/scripts/build-place-data.ts <Pincode CSV>');
    process.exit(1);
  }

  // Districts by state, by every name they go by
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
  for (const [key, [state, district]] of Object.entries(DISTRICT_FIX)) {
    if (!knownDistrict(state, district))
      throw new Error(`DISTRICT_FIX ${key}: unknown ${state} / ${district}`);
  }

  // Towns a district list names, with their district (null: two districts of a state share the name)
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
    for (const [district, towns] of Object.entries(districts)) {
      for (const town of towns) addTown(state, town, district);
    }
  }
  for (const [state, districts] of Object.entries(INDIA_DISTRICTS_ALL)) {
    for (const d of districts) if (!d.city) addTown(state, d.hq, d.name);
  }

  const offices = new Map<string, Office[]>();
  const lines = readFileSync(csvPath, 'utf8').split(/\r?\n/);
  const header = csvFields(lines[0] ?? '');
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`The CSV has no "${name}" column`);
    return i;
  };
  const [cOffice, cPin, cKind, cDistrict, cState] = [
    col('Office Name'),
    col('Pincode'),
    col('OfficeType'),
    col('District'),
    col('StateName'),
  ];
  let unplaced = 0;
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const f = csvFields(line);
    const pin = f[cPin];
    if (!/^[1-9]\d{5}$/.test(pin ?? '')) continue;
    const rawState = f[cState] ?? '';
    const rawDistrict = f[cDistrict] ?? '';
    const state = STATE_FIX[rawState] ?? stateNamed(rawState);
    let place: [string, string] | null = DISTRICT_FIX[`${rawState}|${rawDistrict}`] ?? null;
    if (!place && state) {
      const district = districtsByKey.get(state)?.get(compactKey(rawDistrict));
      if (district) place = [state, district];
    }
    if (!place) unplaced++;
    const list = offices.get(pin) ?? [];
    list.push({
      name: postOfficePlaceName(f[cOffice] ?? ''),
      kind: (f[cKind] ?? '').toUpperCase(),
      district: place ? `${place[0]}|${place[1]}` : null,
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

  // Each pincode's district: its head or sub office's town's, else most offices'
  const pinDistrict = new Map<string, string | null>();
  const pinState = new Map<string, string | null>();
  for (const [pin, list] of offices) {
    const byTown = new Map<string, number>();
    const byFiled = new Map<string, number>();
    const byState = new Map<string, number>();
    for (const o of list) {
      if (o.state) byState.set(o.state, (byState.get(o.state) ?? 0) + 1);
      if (o.district) byFiled.set(o.district, (byFiled.get(o.district) ?? 0) + 1);
      if (o.name && o.state && (o.kind === 'HO' || o.kind === 'SO')) {
        const district = knownTowns.get(o.state)?.get(compactKey(o.name));
        if (district)
          byTown.set(`${o.state}|${district}`, (byTown.get(`${o.state}|${district}`) ?? 0) + 1);
      }
    }
    const district = top(byTown) ?? top(byFiled);
    pinDistrict.set(pin, district);
    pinState.set(pin, district ? district.split('|')[0] : top(byState));
  }

  // Towns of the gazetteer no district list places: the district of the
  // pincodes whose offices bear the town's name, when they agree
  const pinsByOffice = new Map<string, Set<string>>();
  for (const [pin, list] of offices) {
    for (const o of list) {
      if (!o.name || !o.state) continue;
      const key = `${o.state}|${compactKey(o.name)}`;
      const set = pinsByOffice.get(key) ?? new Set<string>();
      set.add(pin);
      pinsByOffice.set(key, set);
    }
  }
  const towns: string[] = [];
  for (const entry of [...INDIAN_CITIES, ...EXTRA_INDIA_TOWNS]) {
    const comma = entry.indexOf(',');
    if (comma < 0) continue;
    const town = entry.slice(0, comma).trim();
    const state = stateNamed(entry.slice(comma + 1).trim());
    if (!state || knownTowns.get(state)?.has(compactKey(town))) continue;
    const pins = pinsByOffice.get(`${state}|${compactKey(town)}`);
    if (!pins) continue;
    const districts = new Set([...pins].map((p) => pinDistrict.get(p)).filter(Boolean) as string[]);
    if (districts.size !== 1) continue;
    const [district] = [...districts];
    if (district.split('|')[0] !== state) continue;
    towns.push(`${state}|${town}|${district.split('|')[1]}`);
  }
  towns.sort();

  // Compact rows: "pincode|district index|state index|areas"
  const districtList = [...new Set([...pinDistrict.values()].filter(Boolean) as string[])].sort();
  const districtIndex = new Map(districtList.map((d, i) => [d, i]));
  const states = [...INDIA_STATES].sort();
  const stateIndex = new Map(states.map((s, i) => [s, i]));
  const rows: string[] = [];
  let withDistrict = 0;
  for (const pin of [...offices.keys()].sort()) {
    const list = offices.get(pin) ?? [];
    const district = pinDistrict.get(pin) ?? null;
    if (district) withDistrict++;
    const state = pinState.get(pin) ?? null;
    const areas = [
      ...new Set(
        list
          .filter((o) => o.name && (o.kind === 'HO' || o.kind === 'SO'))
          .map((o) => (o.name as string).replace(/[|;]/g, ' ').trim())
      ),
    ];
    rows.push(
      [
        pin,
        district ? districtIndex.get(district) : '',
        state && stateIndex.has(state) ? stateIndex.get(state) : '',
        areas.join(';'),
      ].join('|')
    );
  }

  const content = { states, districts: districtList, pincodes: rows, towns };
  const version = createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 12);
  writeFileSync(
    OUT,
    JSON.stringify({
      version,
      source:
        'India Post, All India Pincode Directory (data.gov.in, Pincode_30052019.csv), mapped onto data/india-districts-all.ts by scripts/build-place-data.ts',
      ...content,
    }) + '\n'
  );
  console.info(
    `${rows.length} pincodes (${withDistrict} with a district), ${districtList.length} districts, ` +
      `${towns.length} towns placed in a district; offices the directory files in no known district: ${unplaced}. ` +
      `Version ${version} → ${OUT}`
  );
}

main();
