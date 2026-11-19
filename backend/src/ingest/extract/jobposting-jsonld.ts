import { isIndiaJob } from '../geo/india-location';
import { markupJobPostings } from './jobposting-markup';

/**
 * schema.org `JobPosting` markup read from a page's JSON-LD blocks
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers publish this markup for Google; it is the only part of a careers
 * page the ingest reads (D21, D25: no HTML scraping). Used by the census,
 * the Workday reader (task 3.1) and the JSON-LD careers-site crawler (3.8).
 *
 * Handles the shapes seen in practice: a single object, an array, an
 * `@graph`, `@type` as a string or an array, and locations given as one
 * `Place`, a list, `applicantLocationRequirements` or `jobLocationType:
 * TELECOMMUTE`.
 */

export interface JobPostingSummary {
  title?: string;
  datePosted?: string;
  validThrough?: string;
  /** Country codes or names, as published. */
  countries: string[];
  /** Locality / region / free-text location strings, as published. */
  places: string[];
  remote: boolean;
  hiringOrganization?: string;
  url?: string;
  identifier?: string;
  directApply?: boolean;
  india: boolean;
}

export type Json = Record<string, unknown>;

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function str(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object' && 'name' in value) return str((value as Json).name);
  return undefined;
}

function isType(node: Json, type: string): boolean {
  return asArray(node['@type'] as string | string[]).some(
    (t) => typeof t === 'string' && t.toLowerCase() === type.toLowerCase()
  );
}

/** Every JSON-LD object on the page, flattened out of arrays and `@graph`s. */
function nodes(blocks: unknown[]): Json[] {
  const out: Json[] = [];
  const visit = (v: unknown, depth: number) => {
    if (depth > 6 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const item of v) visit(item, depth + 1);
      return;
    }
    const node = v as Json;
    out.push(node);
    if (node['@graph']) visit(node['@graph'], depth + 1);
    // ItemList of postings (some careers pages list jobs this way)
    for (const el of asArray(node.itemListElement as unknown[])) {
      visit((el as Json)?.item ?? el, depth + 1);
    }
  };
  for (const block of blocks) visit(block, 0);
  return out;
}

function readPlace(place: unknown, countries: string[], places: string[]): void {
  for (const p of asArray(place)) {
    if (!p || typeof p !== 'object') {
      const s = str(p);
      if (s) places.push(s);
      continue;
    }
    const obj = p as Json;
    const address = (obj.address ?? obj) as Json | string;
    if (typeof address === 'string') {
      places.push(address);
      continue;
    }
    const country = str(address.addressCountry);
    if (country) countries.push(country);
    for (const key of ['addressLocality', 'addressRegion', 'streetAddress']) {
      const s = str(address[key]);
      if (s) places.push(s);
    }
    const name = str(obj.name);
    if (name) {
      // A Country (the usual shape of applicantLocationRequirements) is named,
      // not addressed; a typed area's or a Place's name is location text.
      const types = asArray(obj['@type'] as string | string[] | undefined);
      if (types.some((t) => typeof t === 'string' && /^country$/i.test(t))) countries.push(name);
      else if (obj !== address || types.length > 0) places.push(name);
    }
  }
}

/** A JobPosting (any form, or read from page text) summarised for discovery */
export function summarisePosting(node: Json): JobPostingSummary {
  const countries: string[] = [];
  const places: string[] = [];
  readPlace(node.jobLocation, countries, places);
  readPlace(node.applicantLocationRequirements, countries, places);
  const remote = asArray(node.jobLocationType as string | string[]).some(
    (t) => typeof t === 'string' && /telecommute/i.test(t)
  );
  const identifier = node.identifier as Json | string | undefined;
  return {
    title: str(node.title),
    datePosted: str(node.datePosted),
    validThrough: str(node.validThrough),
    countries,
    places,
    remote,
    hiringOrganization: str(node.hiringOrganization),
    url: str(node.url),
    identifier: typeof identifier === 'object' ? str(identifier?.value) : str(identifier),
    directApply: typeof node.directApply === 'boolean' ? node.directApply : undefined,
    india: isIndiaJob({ countries, texts: places }),
  };
}

/**
 * The raw text of every `<script type="application/ld+json">` block in an
 * HTML document. A regex is enough here: script contents can't contain
 * `</script>`, and nothing else on the page is read.
 */
export function jsonLdBlocks(html: string): string[] {
  const out: string[] = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[1]?.trim()) out.push(m[1]);
  }
  return out;
}

/** Parse JSON-LD text leniently (pages often leave HTML comments or control characters in). */
function parseLenient(text: string): unknown {
  const cleaned = text
    .replace(/^\s*<!--/, '')
    .replace(/-->\s*$/, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0019]+/g, ' ');
  try {
    return JSON.parse(cleaned);
  } catch {
    return undefined;
  }
}

/** Every JSON-LD object on a page, of any type, as published. */
export function extractJsonLdNodes(html: string): Json[] {
  const parsed = jsonLdBlocks(html)
    .map(parseLenient)
    .filter((v) => v !== undefined);
  return nodes(parsed);
}

/**
 * Every `JobPosting` object on a page, as published (for the ingest's field
 * map): its JSON-LD, else the same markup as microdata or RDFa
 * (jobposting-markup.ts), shaped alike. `baseUrl` resolves the latter's links.
 */
export function extractJobPostingNodes(html: string, baseUrl?: string): Json[] {
  const parsed = jsonLdBlocks(html)
    .map(parseLenient)
    .filter((v) => v !== undefined);
  const fromJsonLd = nodes(parsed).filter((node) => isType(node, 'JobPosting'));
  return fromJsonLd.length ? fromJsonLd : markupJobPostings(html, baseUrl);
}

/** Every `JobPosting` on a page, summarised (any of the three forms). */
export function extractJobPostings(html: string, baseUrl?: string): JobPostingSummary[] {
  return extractJobPostingNodes(html, baseUrl).map(summarisePosting);
}
