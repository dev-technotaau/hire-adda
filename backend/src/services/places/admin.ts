import { readFileSync } from 'fs';
import path from 'path';
import logger from '../../config/logger';

/**
 * The government's sub-districts and towns (data/india-admin.json)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built by scripts/build-place-data.ts from the Local Government Directory
 * (Ministry of Panchayati Raj, on data.gov.in): every sub-district (tehsil,
 * taluka, taluk, mandal, circle…) with its district, every town with a
 * municipal body (corporation, municipality, nagar panchayat, cantonment…)
 * with its district, and the local-script names of states and districts
 * ("महाराष्ट्र", "पुणे"), which the places index takes as other names.
 * Read on first use and kept.
 */

const FILE = path.join(__dirname, '../../data/india-admin.json');

export interface SubDistrictRow {
  /** Its Local Government Directory code (villages name it) */
  code: number;
  state: string;
  /** Its district, as data/india-districts-all.ts names it */
  district: string;
  name: string;
  /** Its name in the state's script, or "" */
  local: string;
  /** Another name the directory gives it ("X Urf Y"), or "" */
  alias: string;
}

export interface LgdTownRow {
  code: number;
  state: string;
  district: string;
  name: string;
  local: string;
  alias: string;
}

interface AdminFile {
  version: string;
  /** "code|State|District|Name|Local name|Other name" */
  subdistricts: string[];
  /** "code|State|District|Town|Local name|Other name" */
  towns: string[];
  /** "State|District|Local name" */
  districtNames: string[];
  /** "State|Local name" */
  stateNames: string[];
}

interface AdminData {
  version: string;
  subdistricts: SubDistrictRow[];
  towns: LgdTownRow[];
  districtNames: Array<[state: string, district: string, local: string]>;
  stateNames: Array<[state: string, local: string]>;
}

let data: AdminData | null = null;

const row = (line: string): [number, string, string, string, string, string] | null => {
  const [code, state, district, name, local, alias] = line.split('|');
  const n = Number(code);
  return Number.isInteger(n) && state && district && name
    ? [n, state, district, name, local ?? '', alias ?? '']
    : null;
};

function load(): AdminData {
  if (data) return data;
  let file: AdminFile;
  try {
    file = JSON.parse(readFileSync(FILE, 'utf8')) as AdminFile;
  } catch (err) {
    // Without the file the place search still works: no sub-districts or extra towns
    logger.error(`Places: ${FILE} could not be read; sub-districts are off`, err);
    data = { version: 'none', subdistricts: [], towns: [], districtNames: [], stateNames: [] };
    return data;
  }
  const subdistricts: SubDistrictRow[] = [];
  for (const line of file.subdistricts ?? []) {
    const r = row(line);
    if (r) {
      subdistricts.push({
        code: r[0],
        state: r[1],
        district: r[2],
        name: r[3],
        local: r[4],
        alias: r[5],
      });
    }
  }
  const towns: LgdTownRow[] = [];
  for (const line of file.towns ?? []) {
    const r = row(line);
    if (r) {
      towns.push({ code: r[0], state: r[1], district: r[2], name: r[3], local: r[4], alias: r[5] });
    }
  }
  const districtNames = (file.districtNames ?? [])
    .map((line) => line.split('|'))
    .filter((p): p is [string, string, string] => p.length === 3 && p.every(Boolean));
  const stateNames = (file.stateNames ?? [])
    .map((line) => line.split('|'))
    .filter((p): p is [string, string] => p.length === 2 && p.every(Boolean));
  data = { version: file.version, subdistricts, towns, districtNames, stateNames };
  return data;
}

/** The file's version (part of the place model's: new data rebuilds the search indices) */
export function adminDataVersion(): string {
  return load().version;
}

/** Every sub-district, by its LGD code */
export function subDistrictRows(): readonly SubDistrictRow[] {
  return load().subdistricts;
}

/** Every town with a municipal body, with its district */
export function lgdTownRows(): readonly LgdTownRow[] {
  return load().towns;
}

/** Districts' names in their state's script */
export function districtLocalNames(): ReadonlyArray<
  readonly [state: string, district: string, local: string]
> {
  return load().districtNames;
}

/** States' names in their own script */
export function stateLocalNames(): ReadonlyArray<readonly [state: string, local: string]> {
  return load().stateNames;
}
