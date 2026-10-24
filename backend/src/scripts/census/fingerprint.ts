import * as cheerio from 'cheerio';
import { getDomain } from 'tldts';
import {
  atsReferenceKey,
  detectAtsReference,
  detectJobBoard,
  type AtsReference,
} from '../../ingest/discovery/ats-fingerprints';
import { extractJobPostings } from '../../ingest/extract/jobposting-jsonld';
import type { CensusHttp, FetchOutcome } from './http';
import type { SeedCompany, SeedScope } from './seeds';
import { WINDOW_DAYS, ageDays } from './store';

/**
 * Careers-page fingerprinting (§4.7 step 2)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * From a company's own website: its home page, then up to three careers
 * pages it links to (or `/careers` and `/jobs` when the menu is built by
 * script). On each page only three things are read:
 *   - links, embeds and script URLs that point at an ATS board (which ATS,
 *     which board name);
 *   - links to job boards (Naukri, LinkedIn…), which are never sources;
 *   - schema.org `JobPosting` JSON-LD the site publishes for Google.
 * The page's own text is never parsed for jobs (D25). Every fetch is
 * robots-checked and paced per domain by the HTTP client.
 */

export interface FingerprintRecord {
  key: string;
  name: string;
  scope: SeedScope;
  website: string;
  status: 'ok' | 'unreachable' | 'robots' | 'challenge' | 'http_error';
  homeUrl?: string;
  careersUrls: string[];
  ats: AtsReference[];
  jobBoards: string[];
  jsonLd: { postings: number; india: number; india45d: number; pages: number };
  fetches: number;
  error?: string;
  /** Network failure cause (DNS, TLS chain, refused…), for the report's breakdown. */
  errorCode?: string;
}

const CAREERS_TEXT =
  /\b(careers?|jobs?|join (us|our team)|work (with|at) us|we'?re hiring|hiring|openings?|vacanc(y|ies)|opportunities|life at)\b/i;
const CAREERS_PATH = /(career|jobs?\b|join-?us|work-?with-?us|vacanc|opening|hiring|opportunit)/i;
const OPENINGS_TEXT =
  /\b(open (positions|roles|jobs)|current (openings|vacancies)|view (all )?(jobs|openings|positions)|see (all )?(jobs|openings|positions)|search jobs|job search|all jobs|explore (jobs|roles|opportunities)|apply now)\b/i;

const MAX_FETCHES = 4;

function statusOf(outcome: FetchOutcome): FingerprintRecord['status'] {
  switch (outcome) {
    case 'robots_disallowed':
      return 'robots';
    case 'robots_unreachable':
      // robots.txt itself couldn't be read (DNS, TLS, timeout, 5xx): the site is down to us.
      return 'unreachable';
    case 'challenge':
    case 'blocked':
      return 'challenge';
    case 'network_error':
      return 'unreachable';
    default:
      return 'http_error';
  }
}

interface PageScan {
  refs: AtsReference[];
  boards: string[];
  careersLinks: Array<{ url: string; score: number }>;
  openingsLinks: string[];
}

/** URLs that look like ATS references, also inside inline scripts and JSON. */
const ATS_URL_IN_TEXT =
  /https?:\/\/(?:[a-z0-9-]+\.)*(?:lever\.co|greenhouse\.io|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|myworkdaysite\.com|personio\.(?:de|com)|breezy\.hr|bamboohr\.com|teamtailor\.com|recruitee\.com|applytojob\.com|oraclecloud\.com|icims\.com|successfactors\.(?:com|eu)|jobs2web\.com|taleo\.net|zohorecruit\.(?:com|in)|darwinbox\.(?:in|com)|keka\.com|freshteam\.com|jobvite\.com)[^\s"'<>\\)]*/gi;

function scanPage(html: string, pageUrl: string, siteDomain: string | null): PageScan {
  const $ = cheerio.load(html);
  const urls = new Map<string, string>(); // absolute URL → anchor text
  const addUrl = (raw: string | undefined, text = '') => {
    if (
      !raw ||
      raw.startsWith('javascript:') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('tel:')
    ) {
      return;
    }
    try {
      const abs = new URL(raw, pageUrl).toString();
      if (!urls.has(abs)) urls.set(abs, text);
    } catch {
      // not a URL
    }
  };
  $('a[href]').each((_, el) =>
    addUrl($(el).attr('href'), $(el).text().replace(/\s+/g, ' ').trim())
  );
  $('iframe[src], script[src], frame[src]').each((_, el) => addUrl($(el).attr('src')));
  $('link[href], form[action]').each((_, el) => addUrl($(el).attr('href') ?? $(el).attr('action')));
  for (const m of html.match(ATS_URL_IN_TEXT) ?? []) addUrl(m.replace(/&amp;/g, '&'));

  const refs = new Map<string, AtsReference>();
  const boards = new Set<string>();
  const careersLinks: Array<{ url: string; score: number }> = [];
  const openingsLinks: string[] = [];
  for (const [url, text] of urls) {
    const ref = detectAtsReference(url);
    if (ref) {
      refs.set(atsReferenceKey(ref), ref);
      continue;
    }
    const board = detectJobBoard(url);
    if (board) {
      boards.add(board);
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    // Careers pages on the company's own domain (incl. careers./jobs. subdomains).
    if (siteDomain && getDomain(parsed.hostname) !== siteDomain) continue;
    const pathHit =
      CAREERS_PATH.test(parsed.pathname) || /^(careers?|jobs)\./i.test(parsed.hostname);
    const textHit = CAREERS_TEXT.test(text);
    if (pathHit || textHit) {
      const score =
        (/careers?/i.test(parsed.pathname) || /^careers?\./i.test(parsed.hostname) ? 3 : 0) +
        (/\bjobs?\b/i.test(parsed.pathname) || /^jobs\./i.test(parsed.hostname) ? 2 : 0) +
        (textHit ? 2 : 0) -
        parsed.pathname.split('/').filter(Boolean).length * 0.1;
      careersLinks.push({ url: url.split('#')[0]!, score });
    }
    if (OPENINGS_TEXT.test(text)) openingsLinks.push(url.split('#')[0]!);
  }
  careersLinks.sort((a, b) => b.score - a.score);
  return { refs: [...refs.values()], boards: [...boards], careersLinks, openingsLinks };
}

export async function fingerprintCompany(
  http: CensusHttp,
  company: SeedCompany,
  now: Date
): Promise<FingerprintRecord> {
  const website = company.website!;
  const record: FingerprintRecord = {
    key: company.key,
    name: company.name,
    scope: company.scope,
    website,
    status: 'ok',
    careersUrls: [],
    ats: [],
    jobBoards: [],
    jsonLd: { postings: 0, india: 0, india45d: 0, pages: 0 },
    fetches: 0,
  };
  const refs = new Map<string, AtsReference>();
  const boards = new Set<string>();
  const visited = new Set<string>();

  const tallyPostings = (html: string) => {
    const postings = extractJobPostings(html);
    if (postings.length === 0) return;
    record.jsonLd.pages++;
    record.jsonLd.postings += postings.length;
    for (const p of postings) {
      if (!p.india) continue;
      record.jsonLd.india++;
      const age = ageDays(p.datePosted, now);
      if (age !== undefined && age <= WINDOW_DAYS) record.jsonLd.india45d++;
    }
  };

  const readPage = async (url: string): Promise<PageScan | undefined> => {
    if (visited.has(url) || record.fetches >= MAX_FETCHES) return undefined;
    visited.add(url);
    record.fetches++;
    const res = await http.fetch(url, {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 3 * 1024 * 1024,
    });
    if (res.outcome !== 'ok' || !res.body) return undefined;
    const ct = res.headers?.get('content-type') ?? '';
    if (ct && !/html|xml/i.test(ct)) return undefined;
    const scan = scanPage(res.body, res.url, getDomain(new URL(res.url).hostname));
    for (const ref of scan.refs) refs.set(atsReferenceKey(ref), ref);
    for (const board of scan.boards) boards.add(board);
    tallyPostings(res.body);
    return scan;
  };

  // Home page.
  record.fetches++;
  visited.add(website);
  const home = await http.fetch(website, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 3 * 1024 * 1024,
  });
  if (home.outcome !== 'ok') {
    record.status = statusOf(home.outcome);
    record.error = home.error ?? (home.status ? `HTTP ${home.status}` : undefined);
    record.errorCode = home.errorCode;
    return record;
  }
  record.homeUrl = home.url;
  visited.add(home.url);
  const siteDomain = getDomain(new URL(home.url).hostname);
  const homeScan = scanPage(home.body, home.url, siteDomain);
  for (const ref of homeScan.refs) refs.set(atsReferenceKey(ref), ref);
  for (const board of homeScan.boards) boards.add(board);
  tallyPostings(home.body);

  // Careers pages: the best-scoring links, else the usual paths.
  let candidates = homeScan.careersLinks.map((c) => c.url);
  if (candidates.length === 0) {
    const origin = new URL(home.url).origin;
    candidates = [`${origin}/careers`, `${origin}/jobs`];
  }
  for (const url of [...new Set(candidates)].slice(0, 2)) {
    if (refs.size > 0 && record.jsonLd.postings > 0) break;
    const scan = await readPage(url);
    if (!scan) continue;
    record.careersUrls.push(url);
    // One more level when the careers page only links onward to its openings.
    if (refs.size === 0) {
      const onward =
        scan.openingsLinks.find((u) => !visited.has(u)) ??
        scan.careersLinks.find((c) => !visited.has(c.url))?.url;
      if (onward) {
        const next = await readPage(onward);
        if (next) record.careersUrls.push(onward);
      }
    }
  }

  record.ats = [...refs.values()];
  record.jobBoards = [...boards];
  return record;
}
