import { readFileSync } from 'fs';
import path from 'path';
import logger from '../../config/logger';

/**
 * India Post's pincodes and post-office areas (data/india-pincodes.json)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built by scripts/build-place-data.ts from India Post's directory: every
 * pincode with its district and state, the names of its head and sub post
 * offices (areas such as "Kothrud" or "Gachibowli"), of its branch offices
 * that are no village of the same name (hamlets, estates, colonies), and
 * the district of towns the district lists don't place. Read on first use
 * and kept: about 2 MB on disk.
 */

const FILE = path.join(__dirname, '../../data/india-pincodes.json');

interface PincodeFile {
  version: string;
  states: string[];
  /** "State|District" */
  districts: string[];
  /** "pincode|district index|state index|area;area|branch;branch" */
  pincodes: string[];
  /** "State|Town|District" */
  towns: string[];
}

export interface PincodeInfo {
  pincode: string;
  state: string | null;
  district: string | null;
  /** Its head and sub post offices' areas */
  areas: readonly string[];
  /**
   * Its branch offices' places that no village of the name answers for:
   * suggested, and read with the place they are in ("Kothimir Asifabad"),
   * but a name typed alone is never taken for one (they're many, and some
   * are spelt as big towns are misspelt)
   */
  branches: readonly string[];
}

let data: {
  version: string;
  byCode: Map<string, PincodeInfo>;
  towns: Array<[string, string, string]>;
} | null = null;

function load(): NonNullable<typeof data> {
  if (data) return data;
  let file: PincodeFile;
  try {
    file = JSON.parse(readFileSync(FILE, 'utf8')) as PincodeFile;
  } catch (err) {
    // Without the file the place search still works: no pincodes or areas
    logger.error(`Places: ${FILE} could not be read; pincodes are off`, err);
    data = { version: 'none', byCode: new Map(), towns: [] };
    return data;
  }
  const byCode = new Map<string, PincodeInfo>();
  for (const row of file.pincodes) {
    const [pincode, districtIndex, stateIndex, areas, branches] = row.split('|');
    if (!pincode) continue;
    const districtKey = districtIndex ? file.districts[Number(districtIndex)] : undefined;
    const [districtState, district] = districtKey ? districtKey.split('|') : [];
    byCode.set(pincode, {
      pincode,
      state: districtState ?? (stateIndex ? (file.states[Number(stateIndex)] ?? null) : null),
      district: district ?? null,
      areas: areas ? areas.split(';').filter(Boolean) : [],
      branches: branches ? branches.split(';').filter(Boolean) : [],
    });
  }
  const towns = file.towns
    .map((t) => t.split('|'))
    .filter((t): t is [string, string, string] => t.length === 3);
  data = { version: file.version, byCode, towns };
  return data;
}

/** The pincode data's version (part of the search indices' layout: a new file rebuilds them). */
export function pincodeDataVersion(): string {
  return load().version;
}

/** A pincode's district, state and areas, or null when India Post doesn't list it. */
export function pincodeInfo(pincode: string): PincodeInfo | null {
  return load().byCode.get(pincode.trim()) ?? null;
}

/** Every pincode India Post lists. */
export function allPincodes(): IterableIterator<PincodeInfo> {
  return load().byCode.values();
}

/** Towns of the gazetteer placed in a district through India Post ("State", "Town", "District"). */
export function derivedTowns(): ReadonlyArray<
  readonly [state: string, town: string, district: string]
> {
  return load().towns;
}

/** A six-digit Indian pincode ("411057", "411 057"), or null. */
export function asPincode(text: string): string | null {
  const digits = text.replace(/\s+/g, '');
  return /^[1-9]\d{5}$/.test(digits) ? digits : null;
}
