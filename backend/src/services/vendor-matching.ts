import { resolveIndiaPlace } from '../ingest/geo/india-places';

/**
 * How well a recruitment partner fits an employer's requirement
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Auto-match (vendor.service `previewMatches`) sends a requirement only to
 * vendors that share at least one service, location or industry with it.
 * Before 4 Nov 2026 every listed vendor got a +5 "priority" bonus (all of them
 * hold the plan that grants it), which also passed the "scored above zero"
 * check, so a requirement could go to vendors with nothing in common with it.
 *
 * Values are free text on both sides, so they match when they are the same
 * words, when one names the other in whole words ("Staffing" and "Permanent
 * staffing"), or, for places, the same Indian city under another name
 * ("Bangalore", "Bengaluru") or a city inside a state the other names. A
 * vendor that serves all of India matches any place, at a lower weight.
 */

export interface MatchRequest {
  services?: string[];
  locations?: string[];
  industries?: string[];
}

export interface VendorCoverage {
  services: string[];
  locations: string[];
  industries: string[];
}

export interface Relevance {
  /** Services × 3 + places × 2 (all-India × 1) + industries × 1 */
  score: number;
  /** The requested values the vendor covers, as the employer typed them */
  matched: { services: string[]; locations: string[]; industries: string[] };
}

const WEIGHT = { service: 3, place: 2, wholeCountry: 1, industry: 1 } as const;

/** Lower case, punctuation as spaces, single spaces ("C++" and "C#" keep their marks). */
export function normaliseValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

/** Same words, or one names the other in whole words. */
export function sameOrWithin(a: string, b: string): boolean {
  const x = normaliseValue(a);
  const y = normaliseValue(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}

const ALL_INDIA = new Set([
  'pan india',
  'all india',
  'all over india',
  'across india',
  'anywhere in india',
  'india',
  'pan india remote',
]);

/** "Pan India", "All India", "India": a vendor that places people anywhere in the country. */
export function coversAllIndia(value: string): boolean {
  return ALL_INDIA.has(normaliseValue(value));
}

/** How a vendor's place meets a requested one: 2 the same place, 1 all-India or same state, 0 not at all. */
export function placeWeight(vendorPlace: string, requested: string): number {
  if (coversAllIndia(vendorPlace)) return WEIGHT.wholeCountry;
  if (sameOrWithin(vendorPlace, requested)) return WEIGHT.place;
  const v = resolveIndiaPlace(vendorPlace);
  const r = resolveIndiaPlace(requested);
  if (!v || !r) return 0;
  if (v.city && r.city) return v.city === r.city ? WEIGHT.place : 0;
  // One of them names a state only: a city in it is covered, less precisely.
  if (v.state && r.state && v.state === r.state) return WEIGHT.wholeCountry;
  return 0;
}

/** The requested values as typed, without blanks or repeats ("Staffing" and "staffing " are one). */
function clean(values: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    const value = raw.trim();
    const key = normaliseValue(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/**
 * Each requested value counts once, by the vendor's best match for it, so a
 * vendor listing "IT staffing" and "Staffing" isn't counted twice for one ask.
 */
export function relevanceOf(vendor: VendorCoverage, request: MatchRequest): Relevance {
  const matched: Relevance['matched'] = { services: [], locations: [], industries: [] };
  let score = 0;
  for (const service of clean(request.services)) {
    if (vendor.services.some((v) => sameOrWithin(v, service))) {
      score += WEIGHT.service;
      matched.services.push(service);
    }
  }
  for (const place of clean(request.locations)) {
    const best = Math.max(0, ...vendor.locations.map((v) => placeWeight(v, place)));
    if (best > 0) {
      score += best;
      matched.locations.push(place);
    }
  }
  for (const industry of clean(request.industries)) {
    if (vendor.industries.some((v) => sameOrWithin(v, industry))) {
      score += WEIGHT.industry;
      matched.industries.push(industry);
    }
  }
  return { score, matched };
}
