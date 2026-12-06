import { readFileSync } from 'fs';
import path from 'path';
import logger from '../../config/logger';
import { compactKey } from './normalize';

/**
 * Every village of India (data/india-villages.json)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built by scripts/build-place-data.ts from the Local Government Directory:
 * about 7 lakh villages (remote, forest and island villages too), each with
 * its sub-district and, for most, its pincode. Too many to make a Place of
 * each up front, so this keeps them as arrays (model.ts makes a village's
 * Place when one is asked for): a village is found by its LGD code at once,
 * and by its name by halving, because the file lists them by name
 * (compactKey, then code). Read on first use (about half a second) and
 * kept: about 25 MB.
 */

const FILE = path.join(__dirname, '../../data/india-villages.json');

interface VillageFile {
  version: string;
  /** "LGD code|Name|Sub-district LGD code|Pincode|Local name|Other name", by name */
  villages: string[];
}

export interface VillageRow {
  /** Its Local Government Directory code */
  code: number;
  name: string;
  /** Its sub-district's LGD code */
  sub: number;
  /** Its pincode, or 0 */
  pin: number;
  /** Its name in the state's script ("" when not read, or none) */
  local: string;
  /** Another name the directory gives it ("X Urf Y": Y; "" when not read, or none) */
  alias: string;
}

interface Store {
  version: string;
  count: number;
  /** Every name, one after another */
  names: string;
  /** Where each name starts in `names` (count + 1 entries) */
  starts: Int32Array;
  codes: Int32Array;
  subs: Int32Array;
  pins: Int32Array;
  /** LGD code → position + 1 (0: none) */
  byCode: Int32Array;
}

let store: Store | null = null;

function readFile(): VillageFile | null {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as VillageFile;
  } catch (err) {
    // Without the file the place search still works: no villages
    logger.error(`Places: ${FILE} could not be read; villages are off`, err);
    return null;
  }
}

/** A row's fields ("code|name|sub|pin|local|alias", trailing empties left off) */
function fields(line: string): VillageRow | null {
  const [code, name, sub, pin, local, alias] = line.split('|');
  const c = Number(code);
  const s = Number(sub);
  if (!Number.isInteger(c) || c <= 0 || !name || !Number.isInteger(s)) return null;
  const p = Number(pin);
  return {
    code: c,
    name,
    sub: s,
    pin: Number.isInteger(p) ? p : 0,
    local: local ?? '',
    alias: alias ?? '',
  };
}

function load(): Store {
  if (store) return store;
  const file = readFile();
  const rows = file?.villages ?? [];
  const codes = new Int32Array(rows.length);
  const subs = new Int32Array(rows.length);
  const pins = new Int32Array(rows.length);
  const starts = new Int32Array(rows.length + 1);
  const names: string[] = [];
  let count = 0;
  let length = 0;
  let maxCode = 0;
  for (const line of rows) {
    const row = fields(line);
    if (!row) continue;
    codes[count] = row.code;
    subs[count] = row.sub;
    pins[count] = row.pin;
    starts[count] = length;
    names.push(row.name);
    length += row.name.length;
    if (row.code > maxCode) maxCode = row.code;
    count++;
  }
  starts[count] = length;
  const byCode = new Int32Array(maxCode + 1);
  for (let i = 0; i < count; i++) byCode[codes[i]] = i + 1;
  store = {
    version: file?.version ?? 'none',
    count,
    // One string for every name: far smaller than 7 lakh of them
    names: names.join(''),
    starts,
    codes: codes.subarray(0, count),
    subs: subs.subarray(0, count),
    pins: pins.subarray(0, count),
    byCode,
  };
  return store;
}

const nameAt = (s: Store, i: number) => s.names.slice(s.starts[i], s.starts[i + 1]);

const rowAt = (s: Store, i: number): VillageRow => ({
  code: s.codes[i],
  name: nameAt(s, i),
  sub: s.subs[i],
  pin: s.pins[i],
  local: '',
  alias: '',
});

/** The village data's version (part of the place model's: new data rebuilds the search indices) */
export function villageDataVersion(): string {
  return load().version;
}

/** How many villages there are */
export function villageCount(): number {
  return load().count;
}

/** A village by its LGD code, or null */
export function villageByCode(code: number): VillageRow | null {
  const s = load();
  const at = Number.isInteger(code) && code > 0 && code < s.byCode.length ? s.byCode[code] : 0;
  return at > 0 ? rowAt(s, at - 1) : null;
}

/** Every village whose name is this one, written apart or together ("Rampur", "Ram Pur") */
export function villagesNamed(name: string): VillageRow[] {
  const key = compactKey(name);
  if (!key) return [];
  const s = load();
  // The first name not before the key
  let lo = 0;
  let hi = s.count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compactKey(nameAt(s, mid)) < key) lo = mid + 1;
    else hi = mid;
  }
  const out: VillageRow[] = [];
  for (let i = lo; i < s.count && compactKey(nameAt(s, i)) === key; i++) out.push(rowAt(s, i));
  return out;
}

/**
 * Every village, with its name in its state's script and any other name:
 * read afresh from the file, for the places index (which a deploy rebuilds
 * when the data changes). The arrays above keep neither: a village found
 * by its code or name has its main name only.
 */
export function* allVillages(): Generator<VillageRow> {
  const file = readFile();
  for (const line of file?.villages ?? []) {
    const row = fields(line);
    if (row) yield row;
  }
}

/** Whether the file's names are in the order the halving needs (a test checks it) */
export function villageOrderHolds(): boolean {
  const s = load();
  let before = '';
  let beforeCode = 0;
  for (let i = 0; i < s.count; i++) {
    const key = compactKey(nameAt(s, i));
    if (key < before || (key === before && s.codes[i] < beforeCode)) return false;
    before = key;
    beforeCode = s.codes[i];
  }
  return true;
}
