import { hubSpellings, indiaHubOf } from '../geo/india-location';
import { resolveIndiaPlace, stateOf } from '../geo/india-places';
import { arr, obj, str } from './types';

/**
 * The workplace an Oracle requisition names within its city
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A requisition's details carry its work location: a branch or an office with
 * an id, a name and an address (`workLocation`); its list row gives only the
 * city. Kotak opens one requisition per branch with the same title and text,
 * so without the branch, 29 "Premier Acquisition Manager" openings in Mumbai
 * at 21 branches read as one job repeated, and 1,341 openings at other
 * branches were hidden as copies (18 Nov 2026). The location's id tells one
 * opening from another (dedupe/resolve.ts); its name, where it reads as a
 * place, shows before the city on the job.
 *
 * Employers name their workplaces their own way: Kotak by branch code, city,
 * building, road and locality ("1520-Mumbai-ECO Residency-Makwana Rd-Marol-
 * Andheri-Br-MAH"), others with office codes, floors and plot numbers ("IN MH
 * Pune Plot No 23", "INBA02 533 ON INDIA INZ", "NLIAM-MU - Andheri"). What
 * shows is the last two parts left once the codes, numbers, words like
 * "Branch Office", states and the city itself are gone ("Marol, Andheri"),
 * and nothing when the workplace is in another city than the job (Nippon's
 * Mumbai office on a job in Satna).
 */

export interface Workplace {
  /** What the job shows before its city, e.g. "Dadar (East)"; null when the name says no more */
  site: string | null;
  /** The source's own id for the place: one branch always the same, another never */
  siteKey: string | null;
}

/** The longest workplace shown */
const MAX_SHOWN = 40;

/** Words that say what kind of place it is, never which one */
const GENERIC = new Set(
  (
    'branch br bo office offices hub unit units sales common plant new main greater facility ' +
    'site campus building bldg floor flr fl ground first second third fourth fifth sixth ' +
    'seventh eighth ninth tenth mezzanine basement plot no nos shop phase block wing tower ' +
    'towers complex parcel gate opp near india ind in the of and &'
  ).split(' ')
);
/** A road's words: before one, a short code is a name ("MG Road", "GT Road") */
const ROAD = new Set(
  'road rd marg street st lane salai path chowk cross highway bypass'.split(' ')
);
/** Sides of a place: a name with a road ("East Street"), else no name alone */
const SIDE = new Set('east west north south e w'.split(' '));
/** A road named after a city ("Mysore Road" in Bengaluru, "Delhi Gate" in Udaipur) */
const ROAD_NAMED = /\b[a-z]+\s+(?:road|rd|marg|highway|bypass|gate)\b/gi;

const letters = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '');
const plain = (word: string) => word.toLowerCase().replace(/[^a-z&]/g, '');
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Two spellings of one name: alike but for a letter, or two in a long name ("Kolkatta", "Siddhpur") */
function near(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const allowed = Math.min(a.length, b.length) >= 8 ? 2 : 1;
  if (Math.abs(a.length - b.length) > allowed) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > allowed) return false;
    prev = cur;
  }
  return prev[b.length] <= allowed;
}

/** Whether a workplace's town is the job's city ("Bangalore" is Bengaluru, "Chennai-II" Chennai) */
function sameCity(town: string, city: string): boolean {
  const a = letters(town);
  const b = letters(city);
  if (!a || !b || near(a, b)) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 5 && long.includes(short)) return true;
  const hub = indiaHubOf(town);
  return Boolean(hub) && hub === indiaHubOf(city);
}

/** Each hub city's spellings ("Bangalore", "Bengaluru") */
const SPELLINGS = (() => {
  const map = new Map<string, string[]>();
  for (const [spelling, hub] of hubSpellings()) {
    const list = map.get(hub) ?? [];
    list.push(spelling);
    map.set(hub, list);
  }
  return map;
})();

/** The job's city by any of its names, and the workplace's town, as words of a name */
function cityNames(city: string, town: string | null): RegExp {
  const hub = indiaHubOf(city);
  const names = new Set(
    [city, town ?? '', ...(hub ? (SPELLINGS.get(hub) ?? []) : [])]
      .map((n) => n.trim().toLowerCase())
      .filter((n) => n.length >= 3)
  );
  const alternatives = [...names].sort((a, b) => b.length - a.length).map(escapeRe);
  return new RegExp(`(?<![a-z])(?:${alternatives.join('|')})(?![a-z])`, 'gi');
}

/** A part that names another city: the workplace isn't in the job's */
const ELSEWHERE = Symbol('elsewhere');

/** One part of a name, as shown; null when it isn't a place's name */
function shownPart(
  raw: string,
  names: RegExp,
  keys: { city: string; town: string },
  mixedCase: boolean
): string | null | typeof ELSEWHERE {
  let part = raw
    .replace(/[?_*"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!part || /\bdo not use\b/i.test(part)) return null;
  // Gurugram's, Noida's and Chandigarh's localities are numbered ("Sector 49", "Sec 9")
  const sector = /^sec(?:tor)?\.?\s*(\d+\s*[a-z]?)$/i.exec(part);
  if (sector) return `Sector ${sector[1].toUpperCase()}`;
  part = part.replace(names, ' ').replace(/\s+/g, ' ').trim();
  if (!part) return null;
  if (indiaHubOf(part.replace(ROAD_NAMED, ' '))) return ELSEWHERE;
  // A closing number or letter ("Airoli 4", "Platina Block 3", "Towers A"); any other number is an address
  part = part
    .replace(
      /(?:\s+(?:block|wing|phase|floor|plot|unit|shop))?(?:\s+(?:no\.?\s*)?\d+[a-z]?|\s+[a-z])+$/i,
      ''
    )
    .trim();
  if (/\d/.test(part)) return null;
  part = part.replace(/(?:^|\s+)(?:branch office|branch|br\.?|bo)$/i, '').trim();
  const words = part.split(' ').filter(Boolean);
  if (words.length === 0 || words.every((w) => plain(w).length <= 3)) return null;
  const road = words.some((w) => ROAD.has(plain(w)));
  const naming = words.filter((w) => {
    const word = plain(w);
    if (!word || GENERIC.has(word) || ROAD.has(word) || SIDE.has(word)) return false;
    // An office code ("NLIAM", "AIF", "MAA") in a name written in mixed case
    return road || !mixedCase || !/^[A-Z]{2,5}$/.test(w);
  });
  const sideOfRoad = road && words.some((w) => SIDE.has(plain(w)));
  if (naming.length === 0 && !sideOfRoad) return null;
  const key = letters(part);
  if (near(key, keys.city) || near(key, keys.town) || stateOf(part)) return null;
  // A name in capitals, in title case ("LOWER PALACE ORCHARDS"); short codes stay ("MG")
  return /[a-z]/.test(part)
    ? part
    : part.replace(/[A-Z]{4,}/g, (w) => w[0] + w.slice(1).toLowerCase());
}

/**
 * What a location name says beyond the job's city, for showing:
 * "1354-Mumbai - Dadar (East)-MAH" in Mumbai is "Dadar (East)", and
 * "1520-Mumbai-ECO Residency-Makwana Rd-Marol-Andheri-Br-MAH" is "Marol, Andheri".
 * Null when nothing readable is left, and when the workplace's town or name
 * is another city.
 */
export function workplaceLabel(
  name: string | null,
  place: { city: string | null; town?: string | null }
): string | null {
  const city = place.city?.trim();
  if (!name || !city) return null;
  const town = place.town?.trim() || null;
  if (town && !sameCity(town, city)) return null;
  const names = cityNames(city, town);
  const keys = { city: letters(city), town: letters(town ?? '') };
  const mixedCase = /[a-z]/.test(name);
  const text = name
    .replace(/\s+/g, ' ')
    .trim()
    // The branch code, an office code ("NLIAM-MU - Andheri"), the country and
    // state codes ("IN MH Pune …"), the state code, a closing "Br"
    .replace(/^\d{2,6}\s*-\s*/, '')
    .replace(/^[A-Z]{2,6}-[A-Z]{2,3}(?=\s*-)/, '')
    .replace(/^(?:IN|IND|INDIA)\s+(?:[A-Z]{2}\s+)?(?=\S)/, '')
    .replace(/\s*-\s*[A-Z]{2,4}$/, '')
    .replace(/\s*-\s*(?:br|branch)\.?$/i, '')
    // "Sector-49" is one part
    .replace(/\b(sec(?:tor)?\.?)\s*-\s*(?=\d)/gi, '$1 ')
    // Brackets say which side of a place ("Dadar (East)"), or hold codes and floors
    .replace(/\(([^)]*)\)/g, (_, inner: string) =>
      /^(?:east|west|north|south|e|w)$/i.test(inner.trim()) ? `(${inner.trim()})` : ' '
    );
  const parts: string[] = [];
  for (const raw of text.split(/\s*[-,]\s*/)) {
    const part = shownPart(raw, names, keys, mixedCase);
    if (part === ELSEWHERE) return null;
    if (part && !parts.some((p) => p.toLowerCase() === part.toLowerCase())) parts.push(part);
  }
  let shown = parts.slice(-2).join(', ');
  if (shown.length > MAX_SHOWN) shown = parts[parts.length - 1];
  return shown && shown.length <= MAX_SHOWN ? shown : null;
}

/**
 * The workplace a requisition's details name, or null when they name none.
 * `primary` is the requisition's own place ("Mumbai, Maharashtra, India"):
 * without it the workplace is keyed but not shown.
 */
export function oracleWorkplace(detail: unknown, primary?: string | null): Workplace | null {
  const place = obj(arr(obj(detail).workLocation)[0]);
  const id = str(place.LocationId);
  const name = str(place.LocationName);
  if (!id && !name) return null;
  const city = primary
    ? (resolveIndiaPlace(/\bindia\b/i.test(primary) ? primary : `${primary}, India`)?.city ?? null)
    : null;
  return {
    site: workplaceLabel(name, { city, town: str(place.TownOrCity) }),
    siteKey: id ? `oracle:${id}` : `oracle-name:${name!.replace(/\s+/g, ' ').trim().toLowerCase()}`,
  };
}
