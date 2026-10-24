import path from 'path';
import * as cheerio from 'cheerio';
import type { CensusHttp } from './http';
import { JsonlStore } from './store';

/**
 * Seed employers for the census (§4.7 step 1)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built only from sources whose robots.txt allows HireAddaBot:
 *   - NSE's list of every listed equity (archives.nseindia.com, no robots
 *     rules): all ~2,600 listed Indian companies;
 *   - Wikipedia list articles (`/wiki/…` pages are allowed; its APIs are not):
 *     Indian company lists, and large-cap / technology lists for the global
 *     employers that run capability centres in India;
 *   - each company's own Wikipedia article, for the official website in its
 *     infobox (what careers-page fingerprinting starts from).
 *
 * Wikidata's SPARQL endpoint and Common Crawl's index were the obvious
 * sources, but both disallow crawlers in robots.txt, so they are not used.
 */

export type SeedScope = 'INDIA' | 'GLOBAL';

export interface SeedCompany {
  /** Normalised name; one record per company. */
  key: string;
  name: string;
  scope: SeedScope;
  sources: string[];
  nseSymbol?: string;
  wikiTitle?: string;
  website?: string;
  /** Why no website was found (for the report). */
  websiteMiss?: 'no_article' | 'not_a_company' | 'no_website' | 'fetch_failed';
}

const NSE_EQUITY_URL = 'https://archives.nseindia.com/content/equities/EQUITY_L.csv';
const WIKI = 'https://en.wikipedia.org/wiki/';

/** Wikipedia list articles to read. Titles that don't exist are skipped. */
export const WIKIPEDIA_LISTS: Array<{ title: string; scope: SeedScope }> = [
  { title: 'List_of_companies_of_India', scope: 'INDIA' },
  { title: 'List_of_largest_companies_in_India', scope: 'INDIA' },
  { title: 'Fortune_India_500', scope: 'INDIA' },
  { title: 'NIFTY_50', scope: 'INDIA' },
  { title: 'NIFTY_Next_50', scope: 'INDIA' },
  { title: 'BSE_SENSEX', scope: 'INDIA' },
  { title: 'List_of_Indian_companies', scope: 'INDIA' },
  { title: 'List_of_software_companies_in_India', scope: 'INDIA' },
  { title: 'List_of_public_sector_undertakings_in_India', scope: 'INDIA' },
  { title: 'List_of_banks_in_India', scope: 'INDIA' },
  { title: 'List_of_insurance_companies_in_India', scope: 'INDIA' },
  { title: 'List_of_automobile_manufacturers_of_India', scope: 'INDIA' },
  { title: 'List_of_IT_companies_in_India', scope: 'INDIA' },
  { title: 'List_of_Indian_IT_companies', scope: 'INDIA' },
  { title: 'List_of_airlines_of_India', scope: 'INDIA' },
  { title: 'Global_capability_centre', scope: 'GLOBAL' },
  { title: 'List_of_multinational_corporations', scope: 'GLOBAL' },
  { title: 'List_of_conglomerates', scope: 'GLOBAL' },
  { title: 'List_of_largest_pharmaceutical_companies_by_revenue', scope: 'GLOBAL' },
  { title: 'List_of_online_marketplaces', scope: 'GLOBAL' },
  { title: 'List_of_S%26P_500_companies', scope: 'GLOBAL' },
  { title: 'Nasdaq-100', scope: 'GLOBAL' },
  { title: 'Fortune_Global_500', scope: 'GLOBAL' },
  { title: 'List_of_largest_companies_by_revenue', scope: 'GLOBAL' },
  { title: 'List_of_largest_technology_companies_by_revenue', scope: 'GLOBAL' },
  { title: 'List_of_largest_Internet_companies', scope: 'GLOBAL' },
  { title: 'List_of_largest_software_companies', scope: 'GLOBAL' },
  { title: 'List_of_unicorn_startup_companies', scope: 'GLOBAL' },
  { title: 'EURO_STOXX_50', scope: 'GLOBAL' },
  { title: 'FTSE_100_Index', scope: 'GLOBAL' },
  { title: 'DAX', scope: 'GLOBAL' },
  { title: 'CAC_40', scope: 'GLOBAL' },
  { title: 'Swiss_Market_Index', scope: 'GLOBAL' },
  { title: 'List_of_largest_banks', scope: 'GLOBAL' },
];

const LEGAL_SUFFIX =
  /\b(limited|ltd\.?|pvt\.?|private|incorporated|inc\.?|llp|llc|plc|corporation|corp\.?|co\.|gmbh|ag|s\.?a\.?|n\.?v\.?|se)\s*$/i;

/** "Tata Consultancy Services Limited" → "Tata Consultancy Services". */
export function displayName(raw: string): string {
  let name = raw.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3 && LEGAL_SUFFIX.test(name); i++) {
    name = name.replace(LEGAL_SUFFIX, '').trim();
  }
  return name.replace(/[,.]\s*$/, '').trim();
}

export function companyKey(name: string): string {
  return displayName(name)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Minimal CSV line split that honours double quotes. */
function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/**
 * The article title an internal link points at. Wikipedia's read views now
 * use absolute links (`https://en.wikipedia.org/wiki/Infosys`); older ones,
 * `/wiki/Infosys`; Parsoid output, `./Infosys`.
 */
function wikiTitleOf(href: string): string | undefined {
  const m =
    href.match(/^(?:https?:\/\/en\.wikipedia\.org)?\/wiki\/([^#?]+)$/) ??
    href.match(/^\.\/([^#?]+)$/);
  return m?.[1];
}

/** Links in a Wikipedia list article that point at company articles. */
export function listLinks(html: string): Array<{ title: string; text: string }> {
  const $ = cheerio.load(html);
  const root = $('#mw-content-text .mw-parser-output').first();
  root
    .find(
      '.navbox, .navbox-styles, .reflist, .references, #toc, .toc, .hatnote, .sidebar, .infobox, .metadata, .ambox, .mw-references-wrap, .side-box'
    )
    .remove();
  const out: Array<{ title: string; text: string }> = [];
  const take = (a: ReturnType<typeof $>) => {
    const title = wikiTitleOf(a.attr('href') ?? '');
    if (!title) return false;
    if (
      /^(File|Category|Help|Special|Template|Wikipedia|Portal|Talk|Template_talk|Module):/i.test(
        title
      )
    ) {
      return false;
    }
    if (/^List_of_/i.test(title)) return false;
    const text = a.text().trim();
    if (text.length < 2 || /^\d+$/.test(text)) return false;
    out.push({ title, text });
    return true;
  };
  // Tables: the first article link in a row that isn't a flag icon is the company.
  root.find('table.wikitable tr').each((_, tr) => {
    const links = $(tr).find('td a, th[scope="row"] a').toArray();
    for (const el of links) {
      if ($(el).closest('.flagicon, sup, .reference').length) continue;
      if (take($(el))) break;
    }
  });
  // Bulleted lists whose item starts with the link ("Infosys – IT services").
  root.find('ul > li').each((_, li) => {
    const first = $(li).children('a').first();
    if (!first.length) return;
    const liText = $(li).text().trim();
    if (!liText.startsWith(first.text().trim())) return;
    take(first);
  });
  return out;
}

interface Infobox {
  isCompany: boolean;
  website?: string;
  canonicalTitle?: string;
  disambiguation: boolean;
}

function readInfobox(html: string): Infobox {
  const $ = cheerio.load(html);
  const canonical = $('link[rel="canonical"]').attr('href');
  const canonicalTitle = canonical?.split('/wiki/')[1];
  const disambiguation = $('#disambigbox, .dmbox-disambig, table#setindexbox').length > 0;
  const box = $('table.infobox').first();
  if (!box.length) return { isCompany: false, canonicalTitle, disambiguation };
  const labels = box
    .find('th')
    .toArray()
    .map((th) => $(th).text().trim().toLowerCase());
  const isCompany = labels.some((l) =>
    /^(industry|traded as|type|founded|key people|products|revenue|number of employees|headquarters)/.test(
      l
    )
  );
  let website: string | undefined;
  box.find('tr').each((_, tr) => {
    if (website) return;
    const label = $(tr).find('th').first().text().trim().toLowerCase();
    if (!/^website/.test(label)) return;
    const href = $(tr).find('td a.external, td .url a').first().attr('href');
    if (href) website = href.startsWith('//') ? `https:${href}` : href;
  });
  return { isCompany, website, canonicalTitle, disambiguation };
}

function normaliseWebsite(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(url.protocol)) return undefined;
    return `${url.protocol}//${url.hostname}${url.pathname === '/' ? '' : url.pathname}`.replace(
      /\/$/,
      ''
    );
  } catch {
    return undefined;
  }
}

export interface SeedList {
  /** Companies whose website lookup finished in an earlier run. */
  resolved: SeedCompany[];
  /** Companies still to look up, those with a known Wikipedia article first. */
  pending: SeedCompany[];
}

function seedStore(outDir: string): JsonlStore<SeedCompany> {
  return new JsonlStore<SeedCompany>(path.join(outDir, 'data', 'seed-companies.jsonl'));
}

/** Collect the seed names (NSE + Wikipedia lists); no website lookups yet. */
export async function collectSeedList(
  http: CensusHttp,
  outDir: string,
  opts: {
    maxCompanies?: number;
    extraNames?: Array<{ name: string; scope: SeedScope; source: string }>;
  },
  log: (msg: string) => void
): Promise<SeedList> {
  const done = new Map(
    seedStore(outDir)
      .readAll()
      .map((c) => [c.key, c])
  );
  if (done.size > 0) log(`seeds: ${done.size} companies already resolved earlier`);

  const pending = new Map<string, SeedCompany>();
  const add = (
    name: string,
    scope: SeedScope,
    source: string,
    extra: Partial<SeedCompany> = {}
  ) => {
    const clean = displayName(name);
    const key = companyKey(clean);
    if (!key || key.length < 2) return;
    const existing = done.get(key) ?? pending.get(key);
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source);
      if (scope === 'INDIA') existing.scope = 'INDIA';
      return;
    }
    pending.set(key, { key, name: clean, scope, sources: [source], ...extra });
  };

  // NSE: every listed equity.
  const nse = await http.fetch(NSE_EQUITY_URL, { accept: 'text/csv', maxBytes: 5 * 1024 * 1024 });
  if (nse.outcome === 'ok') {
    const lines = nse.body.split(/\r?\n/).slice(1).filter(Boolean);
    for (const line of lines) {
      const [symbol, name] = csvCells(line);
      if (name) add(name, 'INDIA', 'nse', { nseSymbol: symbol });
    }
    log(`seeds: NSE list — ${lines.length} listed companies`);
  } else {
    log(`seeds: NSE list unavailable (${nse.outcome} ${nse.status})`);
  }

  // Wikipedia list articles.
  for (const list of WIKIPEDIA_LISTS) {
    const res = await http.fetch(`${WIKI}${list.title}`, {
      accept: 'text/html',
      maxBytes: 8 * 1024 * 1024,
    });
    if (res.outcome !== 'ok') {
      log(`seeds: list ${list.title} — ${res.outcome} ${res.status}`);
      continue;
    }
    const links = listLinks(res.body);
    let added = 0;
    for (const link of links) {
      const name = safeDecode(link.title).replace(/_/g, ' ');
      const before = pending.size;
      add(name, list.scope, `wikipedia:${list.title}`, { wikiTitle: link.title });
      if (pending.size > before) added++;
    }
    log(`seeds: list ${safeDecode(list.title)} — ${links.length} links, ${added} new companies`);
  }

  for (const extra of opts.extraNames ?? []) add(extra.name, extra.scope, extra.source);

  // Known articles first (one lookup each); NSE names may need two guesses.
  let queue = [...pending.values()].sort((a, b) => Number(!a.wikiTitle) - Number(!b.wikiTitle));
  if (opts.maxCompanies && queue.length > opts.maxCompanies) {
    queue = queue.slice(0, opts.maxCompanies);
  }
  return { resolved: [...done.values()], pending: queue };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Look up each pending company's website in its Wikipedia infobox. Calls
 * `onCompany` as each one finishes, so fingerprinting starts before the
 * list is done.
 */
export async function resolveWebsites(
  http: CensusHttp,
  outDir: string,
  queue: SeedCompany[],
  onCompany: (company: SeedCompany) => void,
  log: (msg: string) => void
): Promise<void> {
  const store = seedStore(outDir);
  log(`seeds: resolving websites for ${queue.length} companies through Wikipedia…`);
  let resolved = 0;
  for (const company of queue) {
    const candidates = company.wikiTitle
      ? [company.wikiTitle]
      : [...new Set([company.name, `${company.name} Limited`].map((n) => n.replace(/\s+/g, '_')))];
    let found: Infobox | undefined;
    let usedTitle: string | undefined;
    let failed = false;
    for (const title of candidates) {
      const res = await http.fetch(`${WIKI}${encodeURIComponent(title).replace(/%2F/g, '/')}`, {
        accept: 'text/html',
        maxBytes: 6 * 1024 * 1024,
      });
      if (res.outcome !== 'ok') {
        if (res.status !== 404) failed = true;
        continue;
      }
      const box = readInfobox(res.body);
      if (box.disambiguation) continue;
      found = box;
      usedTitle = box.canonicalTitle ?? title;
      if (box.isCompany) break;
    }
    if (!found) company.websiteMiss = failed ? 'fetch_failed' : 'no_article';
    else if (!found.isCompany) company.websiteMiss = 'not_a_company';
    else {
      company.wikiTitle = usedTitle;
      company.website = normaliseWebsite(found.website);
      if (!company.website) company.websiteMiss = 'no_website';
    }
    if (company.website) resolved++;
    store.append(company);
    onCompany(company);
  }
  log(`seeds: website lookups done — ${resolved} of ${queue.length} companies have one`);
}
