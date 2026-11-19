import * as cheerio from 'cheerio';

/** cheerio's parsed nodes (its parser's types, which cheerio doesn't re-export) */
type AnyNode = Exclude<Parameters<typeof cheerio.load>[0], string | Buffer | unknown[]>;
type Element = Extract<AnyNode, { attribs: Record<string, string> }>;

/**
 * schema.org `JobPosting` published as microdata or RDFa
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The same markup employers publish for Google, in the two other forms
 * schema.org allows: HTML attributes (`itemscope itemtype=…/JobPosting` with
 * `itemprop`, or `typeof="JobPosting"` with `property`) instead of a JSON-LD
 * block. SAP SuccessFactors career sites publish it this way (Asian Paints'
 * 522 job pages, 19 Nov 2026), and until then the engine read JSON-LD only.
 *
 * Each posting comes back shaped as its JSON-LD would be (nested items as
 * objects, a repeated property as an array), so the JSON-LD field map reads
 * it unchanged.
 */

type Json = Record<string, unknown>;

/** Cheap test before parsing: does the page carry either form at all? */
const HAS_MARKUP = /(itemtype|typeof)\s*=\s*["']?[^"'>]*JobPosting/i;

/** Properties whose value is the element's markup, not just its text */
const HTML_PROPS = new Set([
  'description',
  'responsibilities',
  'qualifications',
  'experienceRequirements',
  'educationRequirements',
  'jobBenefits',
  'incentiveCompensation',
]);

/** Properties a posting has one of: the first value counts */
const SINGLE_PROPS = new Set([
  'title',
  'datePosted',
  'validThrough',
  'url',
  'identifier',
  'directApply',
  'totalJobOpenings',
]);

interface Syntax {
  /** Marks an item, and its type */
  isItem: (el: Element) => boolean;
  typeOf: (el: Element) => string | undefined;
  /** The property names an element carries */
  props: (el: Element) => string[];
}

const MICRODATA: Syntax = {
  isItem: (el) => el.attribs.itemscope !== undefined,
  typeOf: (el) => el.attribs.itemtype,
  props: (el) => (el.attribs.itemprop ?? '').split(/\s+/).filter(Boolean),
};

const RDFA: Syntax = {
  isItem: (el) => el.attribs.typeof !== undefined,
  typeOf: (el) => el.attribs.typeof,
  // "schema:title" and "title" alike
  props: (el) =>
    (el.attribs.property ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p.replace(/^[a-z]+:/i, '').replace(/^https?:\/\/schema\.org\//i, '')),
};

/** The last path segment of a type URL or CURIE: "http://schema.org/JobPosting" → "JobPosting" */
function shortType(type: string | undefined): string | undefined {
  const first = type?.trim().split(/\s+/)[0];
  if (!first) return undefined;
  return first.replace(/^.*[/#:]/, '') || undefined;
}

function isJobPostingType(type: string | undefined): boolean {
  return (type ?? '').split(/\s+/).some((t) => /(^|[/#:])JobPosting$/i.test(t));
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A property element's value, by the element (the microdata rules; RDFa's `content` first). */
function valueOf($: cheerio.CheerioAPI, el: Element, name: string, baseUrl?: string): string {
  const a = el.attribs;
  if (a.content !== undefined) return collapse(a.content);
  const tag = el.name.toLowerCase();
  const resolve = (url: string | undefined): string => {
    if (!url) return '';
    try {
      return baseUrl ? new URL(url, baseUrl).toString() : url;
    } catch {
      return url;
    }
  };
  if (tag === 'meta') return collapse(a.content ?? '');
  if (['a', 'area', 'link'].includes(tag)) return resolve(a.href ?? a.resource);
  if (['img', 'audio', 'video', 'source', 'embed', 'iframe', 'track'].includes(tag)) {
    return resolve(a.src);
  }
  if (tag === 'object') return resolve(a.data);
  if (tag === 'data' || tag === 'meter') return collapse(a.value ?? $(el).text());
  if (tag === 'time') return collapse(a.datetime ?? $(el).text());
  if (a.resource !== undefined) return resolve(a.resource);
  if (HTML_PROPS.has(name)) return ($(el).html() ?? '').trim();
  return collapse($(el).text());
}

function addValue(item: Json, name: string, value: unknown): void {
  if (value === '' || value === undefined || value === null) return;
  const current = item[name];
  if (current === undefined) {
    item[name] = value;
    return;
  }
  if (SINGLE_PROPS.has(name)) return;
  item[name] = Array.isArray(current) ? [...current, value] : [current, value];
}

/** An item's properties: its descendants' up to the next item, which becomes a nested value. */
function readItem(
  $: cheerio.CheerioAPI,
  root: Element,
  syntax: Syntax,
  baseUrl: string | undefined,
  depth = 0
): Json {
  const item: Json = {};
  const type = shortType(syntax.typeOf(root));
  if (type) item['@type'] = type;
  const visit = (node: AnyNode): void => {
    if (node.type !== 'tag' && node.type !== 'script' && node.type !== 'style') return;
    const el = node as Element;
    const names = syntax.props(el);
    if (el !== root && syntax.isItem(el)) {
      // A nested item: the value of the property it carries, else another item altogether
      if (names.length && depth < 5) {
        const nested = readItem($, el, syntax, baseUrl, depth + 1);
        for (const name of names) addValue(item, name, nested);
      }
      return;
    }
    if (el !== root) {
      for (const name of names) addValue(item, name, valueOf($, el, name, baseUrl));
    }
    for (const child of el.children ?? []) visit(child);
  };
  visit(root);
  // A description given in parts (SuccessFactors splits it) reads as one
  if (Array.isArray(item.description)) {
    item.description = [...new Set(item.description.filter((d) => typeof d === 'string'))].join(
      '\n'
    );
  }
  return item;
}

/** UTC offsets of the zone names Java's Date.toString writes ("Wed Oct 28 07:00:00 IST 2026") */
const ZONE_OFFSETS: Record<string, string> = {
  UTC: '+00:00',
  GMT: '+00:00',
  IST: '+05:30',
  SGT: '+08:00',
  GST: '+04:00',
  CET: '+01:00',
  CEST: '+02:00',
  BST: '+01:00',
  EST: '-05:00',
  EDT: '-04:00',
  CST: '-06:00',
  CDT: '-05:00',
  PST: '-08:00',
  PDT: '-07:00',
};
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const JAVA_DATE = /^[A-Za-z]{3} ([A-Za-z]{3}) (\d{1,2}) (\d{2}:\d{2}:\d{2}) ([A-Z]{2,5}) (\d{4})$/;

/** A date as ISO 8601 when the page wrote it Java's way; anything else as it was. */
export function normaliseMarkupDate(value: string): string {
  const m = JAVA_DATE.exec(value.trim());
  if (!m) return value;
  const month = MONTHS.indexOf(m[1]!);
  const offset = ZONE_OFFSETS[m[4]!];
  if (month < 0 || !offset) return value;
  const iso = `${m[5]}-${String(month + 1).padStart(2, '0')}-${m[2]!.padStart(2, '0')}T${m[3]}${offset}`;
  return Number.isFinite(Date.parse(iso)) ? iso : value;
}

/** The shape the JSON-LD field map reads: an employer named by a string becomes an organization. */
function tidy(item: Json): Json {
  if (typeof item.hiringOrganization === 'string') {
    item.hiringOrganization = { '@type': 'Organization', name: item.hiringOrganization };
  }
  for (const key of ['datePosted', 'validThrough']) {
    if (typeof item[key] === 'string') item[key] = normaliseMarkupDate(item[key] as string);
  }
  return item;
}

/**
 * Every JobPosting on a page published as microdata or RDFa, shaped as JSON-LD.
 * `baseUrl` resolves relative links (the page's own address).
 */
export function markupJobPostings(html: string, baseUrl?: string): Json[] {
  if (!HAS_MARKUP.test(html)) return [];
  const $ = cheerio.load(html);
  const out: Json[] = [];
  for (const syntax of [MICRODATA, RDFA]) {
    const attr = syntax === MICRODATA ? 'itemtype' : 'typeof';
    $(`[${attr}]`).each((_, node) => {
      const el = node as Element;
      if (!syntax.isItem(el) || !isJobPostingType(syntax.typeOf(el))) return;
      // A posting nested in another item is read with it, not again on its own
      if (syntax.props(el).length && $(el).parents(`[${attr}]`).length) return;
      const item = tidy(readItem($, el, syntax, baseUrl));
      if (item.title || item.description) out.push(item);
    });
  }
  return out;
}
