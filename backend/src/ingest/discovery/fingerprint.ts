import * as cheerio from 'cheerio';
import { getDomain } from 'tldts';
import type { IngestHttpClient } from '../http/client';
import {
  atsReferenceKey,
  detectAtsReference,
  detectJobBoard,
  type AtsReference,
} from './ats-fingerprints';

/**
 * Careers-page fingerprinting for board discovery (free-routes §4.7, task 1.8)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * From an employer's website: its home page, then up to three careers pages
 * it links to (or /careers and /jobs). On each page only links, embeds and
 * script URLs are read — to learn which ATS board the employer uses, and
 * which job boards it posts on (never sources). The page's own text is never
 * read for jobs (D25). Every fetch is robots-checked and paced by the
 * engine's HTTP client.
 */

export interface FingerprintResult {
  status: 'ok' | 'unreachable' | 'robots' | 'challenge' | 'http_error';
  homeUrl?: string;
  careersUrl?: string;
  ats: AtsReference[];
  jobBoards: string[];
  error?: string;
}

const CAREERS_TEXT =
  /\b(careers?|jobs?|join (us|our team)|work (with|at) us|we'?re hiring|hiring|openings?|vacanc(y|ies)|opportunities|life at)\b/i;
const CAREERS_PATH = /(career|jobs?\b|join-?us|work-?with-?us|vacanc|opening|hiring|opportunit)/i;
const OPENINGS_TEXT =
  /\b(open (positions|roles|jobs)|current (openings|vacancies)|view (all )?(jobs|openings|positions)|see (all )?(jobs|openings|positions)|search jobs|job search|all jobs|explore (jobs|roles|opportunities)|apply now)\b/i;
const ATS_URL_IN_TEXT =
  /https?:\/\/(?:[a-z0-9-]+\.)*(?:lever\.co|greenhouse\.io|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|myworkdaysite\.com|personio\.(?:de|com)|breezy\.hr|bamboohr\.com|teamtailor\.com|recruitee\.com|applytojob\.com|oraclecloud\.com|icims\.com|successfactors\.(?:com|eu)|jobs2web\.com|taleo\.net|zohorecruit\.(?:com|in)|darwinbox\.(?:in|com)|keka\.com|freshteam\.com|jobvite\.com)[^\s"'<>\\)]*/gi;
const MAX_FETCHES = 4;

interface PageScan {
  refs: AtsReference[];
  boards: string[];
  careersLinks: Array<{ url: string; score: number }>;
  openingsLinks: string[];
}

function scanPage(html: string, pageUrl: string, siteDomain: string | null): PageScan {
  const $ = cheerio.load(html);
  const urls = new Map<string, string>();
  const addUrl = (raw: string | undefined, text = '') => {
    if (!raw || /^(javascript|mailto|tel):/i.test(raw)) return;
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

function statusOf(outcome: string): FingerprintResult['status'] {
  if (outcome === 'robots_disallowed') return 'robots';
  if (outcome === 'challenge') return 'challenge';
  if (
    outcome === 'robots_unreachable' ||
    outcome === 'network_error' ||
    outcome === 'unsafe_host'
  ) {
    return 'unreachable';
  }
  return 'http_error';
}

/** Fingerprint one employer's website. */
export async function fingerprintWebsite(
  http: IngestHttpClient,
  website: string
): Promise<FingerprintResult> {
  const result: FingerprintResult = { status: 'ok', ats: [], jobBoards: [] };
  const refs = new Map<string, AtsReference>();
  const boards = new Set<string>();
  const visited = new Set<string>();
  let fetches = 0;

  const read = async (url: string): Promise<{ scan: PageScan; url: string } | null> => {
    if (visited.has(url) || fetches >= MAX_FETCHES) return null;
    visited.add(url);
    fetches++;
    const res = await http.request(url, {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 3 * 1024 * 1024,
      timeoutMs: 30_000,
    });
    if (res.outcome !== 'ok' || !res.body) {
      if (fetches === 1) {
        result.status = statusOf(res.outcome);
        result.error = res.error ?? (res.status ? `HTTP ${res.status}` : res.outcome);
      }
      return null;
    }
    const contentType = res.headers?.get('content-type') ?? '';
    if (contentType && !/html|xml/i.test(contentType)) return null;
    const scan = scanPage(res.body, res.url, getDomain(new URL(res.url).hostname));
    for (const ref of scan.refs) refs.set(atsReferenceKey(ref), ref);
    for (const board of scan.boards) boards.add(board);
    return { scan, url: res.url };
  };

  const home = await read(website);
  if (!home) return result;
  result.homeUrl = home.url;
  let candidates = home.scan.careersLinks.map((c) => c.url);
  if (candidates.length === 0) {
    const origin = new URL(home.url).origin;
    candidates = [`${origin}/careers`, `${origin}/jobs`];
  }
  for (const url of [...new Set(candidates)].slice(0, 2)) {
    if (refs.size > 0) break;
    const page = await read(url);
    if (!page) continue;
    result.careersUrl ??= url;
    if (refs.size === 0) {
      const onward =
        page.scan.openingsLinks.find((u) => !visited.has(u)) ??
        page.scan.careersLinks.find((c) => !visited.has(c.url))?.url;
      if (onward) await read(onward);
    }
  }
  result.ats = [...refs.values()];
  result.jobBoards = [...boards];
  return result;
}
