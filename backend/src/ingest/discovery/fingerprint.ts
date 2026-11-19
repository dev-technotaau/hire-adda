import * as cheerio from 'cheerio';
import { getDomain } from 'tldts';
import type { IngestHttpClient, IngestResponse } from '../http/client';
import { decodeEntities } from '../pipeline/text';
import {
  atsReferenceKey,
  atsUrlsInText,
  detectAtsReference,
  detectJobBoard,
  type AtsReference,
} from './ats-fingerprints';

/**
 * Careers-page fingerprinting for board discovery (free-routes §4.7, task 1.8)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * From an employer's website: its home page, then up to three careers pages
 * it links to, and one page onward from them. On each page only links, embeds
 * and script URLs are read — to learn which ATS board the employer uses, and
 * which job boards it posts on (never sources). Every fetch is robots-checked
 * and paced by the engine's HTTP client.
 *
 * Websites that hid their careers page from this (19 Nov 2026):
 *  - a home page that didn't answer at its address, but does at its www (or
 *    bare) host, or over plain http (a certificate for the other host only, or
 *    a broken one): those are tried in turn (ALTERNATES);
 *  - a navigation built by script: links written in the page's scripts and JSON
 *    are read, and an Adobe Edge Delivery site's nav and footer fragments
 *    (`/nav.plain.html`: asianpaints.com links careers.asianpaints.com there);
 *  - a careers site on its own host with no link to it in the static page:
 *    `careers.{domain}` and `jobs.{domain}` are tried when nothing else is found;
 *  - a parked domain (a "for sale" lander) answers 200 to every address, so its
 *    `/careers` read as a careers page: it is told apart (status `parked`);
 *  - a site that sends every unknown address to its home page: a careers
 *    address that lands on the home page is no careers page.
 */

export type FingerprintStatus =
  | 'ok'
  | 'unreachable'
  | 'robots'
  | 'challenge'
  | 'http_error'
  | 'parked';

export interface FingerprintResult {
  status: FingerprintStatus;
  homeUrl?: string;
  careersUrl?: string;
  /** The careers page read: its address and HTML, for the careers-site check */
  careersPage?: { url: string; html: string };
  ats: AtsReference[];
  jobBoards: string[];
  /**
   * JSON addresses on the site's own domain that a script-built careers page's
   * script files name and that read as a job list's ("/api/career")
   */
  dataEndpoints?: string[];
  /** Why the website couldn't be read (its first address) */
  error?: string;
}

const CAREERS_TEXT =
  /\b(careers?|jobs?|join (us|our team)|work (with|at) us|we'?re hiring|hiring|openings?|vacanc(y|ies)|opportunities|life at)\b/i;
const CAREERS_PATH = /(career|jobs?\b|join-?us|work-?with-?us|vacanc|opening|hiring|opportunit)/i;
const OPENINGS_TEXT =
  /\b(open (positions|roles|jobs)|current (openings|vacancies)|view (all )?(jobs|openings|positions)|see (all )?(jobs|openings|positions)|search jobs|job search|all jobs|explore (jobs|roles|opportunities)|apply now)\b/i;
/** Pages read per website at most (its home page's alternates aside) */
const MAX_FETCHES = 8;
/** Careers pages read from the home page's candidates */
const CAREERS_CANDIDATES = 3;
/** A domain-parking lander: a "for sale" page, or the registrar's redirect to one */
const PARKED =
  /(window\.location\.href\s*=\s*["']\/lander["']|sedoparking\.com|parkingcrew\.net|\bbodis\.com|\bhugedomains\.com|\bafternic\.com|\bdan\.com\/buy-domain|abovedomains\.com\/javascript\/forsale|(this|the) domain (name )?(is|may be) for sale|buy this domain|domain is parked|parked (free|domain) (courtesy|by))/i;
/**
 * A page built by script: an empty app root, a framework's data, or little
 * text. Its links (an ATS's, its own job data's) are in its script files.
 */
const SCRIPT_BUILT =
  /<div[^>]+id="(root|app|__next|__nuxt|__layout|___gatsby)"[^>]*>\s*<\/div>|<app-root|ng-version=|data-reactroot|__NEXT_DATA__|window\.__NUXT__|data-v-app/i;
/** Script files read per script-built page at most */
const MAX_SCRIPTS = 3;
/** Libraries, not the site's own code */
const LIBRARY_SCRIPT =
  /(jquery|bootstrap|polyfill|webpack|framework|vendor|analytics|gtag|recaptcha|wp-includes|wp-content|wp-emoji|elementor|cdn-cgi|swiper|slick|owl\.carousel|lazysizes|fontawesome|modernizr|lodash|moment|chart\.js|aos\.js|gsap|three)/i;
/** An Adobe Edge Delivery Services site: its nav and footer load as fragments */
const EDS_SITE = /(\/scripts\/aem\.js|lib-franklin\.js|\.hlx\.(page|live)|\.aem\.(page|live))/i;
const ASSET_PATH =
  /\.(js|mjs|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|json|xml|pdf|mp4|zip)(\?|$)/i;

interface PageScan {
  refs: AtsReference[];
  boards: string[];
  careersLinks: Array<{ url: string; score: number }>;
  openingsLinks: string[];
  links: number;
}

function careersScore(parsed: URL, textHit: boolean): number {
  return (
    (/careers?/i.test(parsed.pathname) || /^careers?\./i.test(parsed.hostname) ? 3 : 0) +
    (/\bjobs?\b/i.test(parsed.pathname) || /^jobs\./i.test(parsed.hostname) ? 2 : 0) +
    (textHit ? 2 : 0) -
    parsed.pathname.split('/').filter(Boolean).length * 0.1
  );
}

/**
 * Careers addresses a page writes into its scripts and JSON (a navigation
 * built by script): absolute ones on the site's domain, and site paths.
 */
export function careersUrlsInText(html: string, pageUrl: string, domain: string | null): string[] {
  const text = decodeEntities(html).replace(/\\\//g, '/');
  const out = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s"'<>\\)]*)?/gi)) {
    let u: URL;
    try {
      u = new URL(m[0]);
    } catch {
      continue;
    }
    if (!domain || getDomain(u.hostname)?.toLowerCase() !== domain) continue;
    if (/^(careers?|jobs)\./i.test(u.hostname) || CAREERS_PATH.test(u.pathname)) {
      out.add(u.toString());
    }
  }
  for (const m of text.matchAll(
    /["'](\/[a-z0-9_\-/]*?(?:careers?|jobs?|join-?us|vacanc[a-z]*|openings?)[a-z0-9_\-/]*)["']/gi
  )) {
    try {
      out.add(new URL(m[1]!, pageUrl).toString());
    } catch {
      // not a path
    }
  }
  return [...out].filter((u) => !ASSET_PATH.test(u) && !/\/(_next|static|assets)\//.test(u));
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
  const links = urls.size;
  $('iframe[src], script[src], frame[src]').each((_, el) => addUrl($(el).attr('src')));
  $('link[href], form[action]').each((_, el) => addUrl($(el).attr('href') ?? $(el).attr('action')));
  // Attributes come decoded; links in scripts and JSON are decoded here.
  for (const url of atsUrlsInText(html)) addUrl(url);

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
    if (ASSET_PATH.test(parsed.pathname)) continue;
    const pathHit =
      CAREERS_PATH.test(parsed.pathname) || /^(careers?|jobs)\./i.test(parsed.hostname);
    const textHit = CAREERS_TEXT.test(text);
    if (pathHit || textHit) {
      careersLinks.push({ url: url.split('#')[0]!, score: careersScore(parsed, textHit) });
    }
    if (OPENINGS_TEXT.test(text)) openingsLinks.push(url.split('#')[0]!);
  }
  careersLinks.sort((a, b) => b.score - a.score);
  return { refs: [...refs.values()], boards: [...boards], careersLinks, openingsLinks, links };
}

function statusOf(outcome: string): FingerprintStatus {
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

/** Whether a failed home page is worth asking for at another of its addresses */
function worthAlternates(res: IngestResponse): boolean {
  if (res.outcome === 'network_error' || res.outcome === 'robots_unreachable') return true;
  // A server error, or no page at the bare address, may be the host's alone
  return (
    res.outcome === 'http_error' && (res.status >= 500 || [400, 404, 410].includes(res.status))
  );
}

/**
 * The other addresses a website may answer at, in order: its www (or bare)
 * host, then plain http on each. A host whose name didn't resolve is tried
 * only at its other host: http needs the same name.
 */
export function alternateAddresses(website: string, unresolved: boolean): string[] {
  let u: URL;
  try {
    u = new URL(website);
  } catch {
    return [];
  }
  const host = u.hostname.toLowerCase();
  const other = host.startsWith('www.') ? host.slice(4) : `www.${host}`;
  if (!getDomain(other) || other.split('.').length < 2) return [];
  const rest = `${u.pathname}${u.search}`;
  const out = [`https://${other}${rest}`];
  if (!unresolved) out.push(`http://${host}${rest}`, `http://${other}${rest}`);
  const original = `${u.protocol}//${host}${rest}`;
  return out.filter((a) => a !== original);
}

/** Whether a page is a domain-parking lander, not the employer's site */
export function looksParked(html: string): boolean {
  return html.length < 60_000 && PARKED.test(html);
}

/** Whether a page is built by script (SCRIPT_BUILT), or has almost no text of its own */
export function scriptBuilt(html: string): boolean {
  if (SCRIPT_BUILT.test(html)) return true;
  const $ = cheerio.load(html);
  $('script, style, noscript, template').remove();
  return $('body').text().replace(/\s+/g, ' ').trim().length < 1_500;
}

/**
 * A page's own script files, the likeliest to name its jobs first (a careers
 * page's chunk, then its app's); never a library's, never another domain's.
 */
export function pageScripts(html: string, pageUrl: string, domain: string | null): string[] {
  const $ = cheerio.load(html);
  const own: string[] = [];
  for (const el of $('script[src]').toArray()) {
    let url: URL;
    try {
      url = new URL($(el).attr('src') ?? '', pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || !domain) continue;
    if (getDomain(url.hostname)?.toLowerCase() !== domain || LIBRARY_SCRIPT.test(url.pathname)) {
      continue;
    }
    own.push(url.toString());
  }
  const rank = (u: string) =>
    /career|job|opening|vacanc|recruit/i.test(u)
      ? 0
      : /pages?\/|app|main|index|bundle/i.test(u)
        ? 1
        : 2;
  return [...new Set(own)].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_SCRIPTS);
}

/**
 * The JSON addresses a script names that read as a job list's, on the site's
 * own domain ("/api/career", "/wp-json/wp/v2/jobs", "/data/careers.json").
 */
export function jobEndpointsIn(js: string, pageUrl: string, domain: string | null): string[] {
  const out = new Set<string>();
  const re =
    /["'`]((?:https?:\/\/[a-z0-9.-]+)?\/[\w\-/.]*?(?:api|json|jsonapi|data|graphql)[\w\-/.]*?(?:career|job|opening|vacanc|position|recruit)[\w\-/.]*|(?:https?:\/\/[a-z0-9.-]+)?\/[\w\-/.]*?(?:career|job|opening|vacanc|position|recruit)[\w\-/.]*?\.json)["'`]/gi;
  for (const m of js.matchAll(re)) {
    try {
      const url = new URL(m[1]!, pageUrl);
      if (!/^https?:$/.test(url.protocol)) continue;
      if (!domain || getDomain(url.hostname)?.toLowerCase() !== domain) continue;
      if (/\.(js|mjs|css|png|jpe?g|svg|gif|webp|woff2?|html?)$/i.test(url.pathname)) continue;
      out.add(url.toString());
    } catch {
      // not a URL
    }
  }
  return [...out].slice(0, 5);
}

/**
 * Fingerprint one employer's website. It stops at the first page with an ATS
 * link, unless `done` says what it is looking for (Connect your ATS checks
 * for one board: connect-ownership.ts).
 */
export async function fingerprintWebsite(
  http: IngestHttpClient,
  website: string,
  opts: { done?: (refs: AtsReference[]) => boolean } = {}
): Promise<FingerprintResult> {
  const done = opts.done ?? ((found: AtsReference[]) => found.length > 0);
  const result: FingerprintResult = { status: 'ok', ats: [], jobBoards: [] };
  const refs = new Map<string, AtsReference>();
  const boards = new Set<string>();
  const visited = new Set<string>();
  let fetches = 0;

  const fetchPage = (url: string) =>
    http.request(url, {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: 3 * 1024 * 1024,
      timeoutMs: 30_000,
    });
  const take = (res: IngestResponse): { scan: PageScan; url: string; html: string } | null => {
    if (res.outcome !== 'ok' || !res.body) return null;
    const contentType = res.headers?.get('content-type') ?? '';
    if (contentType && !/html|xml/i.test(contentType)) return null;
    const scan = scanPage(res.body, res.url, getDomain(new URL(res.url).hostname));
    for (const ref of scan.refs) refs.set(atsReferenceKey(ref), ref);
    for (const board of scan.boards) boards.add(board);
    return { scan, url: res.url, html: res.body };
  };
  const read = async (url: string) => {
    if (visited.has(url) || fetches >= MAX_FETCHES) return null;
    visited.add(url);
    fetches++;
    return take(await fetchPage(url));
  };

  // The home page, at its own address or another of the website's
  let first = await fetchPage(website);
  visited.add(website);
  fetches++;
  if (first.outcome !== 'ok' || !first.body) {
    result.status = statusOf(first.outcome);
    result.error = first.error ?? (first.status ? `HTTP ${first.status}` : first.outcome);
    if (!worthAlternates(first)) return result;
    const unresolved = /ENOTFOUND|EAI_AGAIN/.test(first.error ?? '');
    for (const alternate of alternateAddresses(website, unresolved)) {
      visited.add(alternate);
      const res = await fetchPage(alternate);
      if (res.outcome === 'ok' && res.body) {
        first = res;
        break;
      }
      // Its other host doesn't resolve either: nothing more to try
      if (unresolved && /ENOTFOUND|EAI_AGAIN/.test(res.error ?? '')) break;
    }
    if (first.outcome !== 'ok' || !first.body) return result;
    result.status = 'ok';
    result.error = undefined;
  }
  if (looksParked(first.body)) {
    result.status = 'parked';
    result.homeUrl = first.url;
    return result;
  }
  const home = take(first);
  if (!home) return result;
  result.homeUrl = home.url;
  const homeUrl = new URL(home.url);
  const origin = homeUrl.origin;
  const domain = getDomain(homeUrl.hostname)?.toLowerCase() ?? null;

  let candidates = home.scan.careersLinks.map((c) => c.url);
  // A navigation built by script: Edge Delivery fragments, then links in scripts
  if (candidates.length === 0 && EDS_SITE.test(home.html)) {
    for (const fragment of ['/nav.plain.html', '/footer.plain.html']) {
      const page = await read(`${origin}${fragment}`);
      if (page) candidates.push(...page.scan.careersLinks.map((c) => c.url));
    }
  }
  if (candidates.length === 0) {
    candidates = careersUrlsInText(home.html, home.url, domain)
      .map((url) => ({ url, score: careersScore(new URL(url), false) }))
      .sort((a, b) => b.score - a.score)
      .map((c) => c.url);
  }
  // Nothing links to one: the usual addresses, and a careers host of its own
  const guessed = candidates.length === 0;
  if (guessed) {
    candidates = [`${origin}/careers`, `${origin}/jobs`];
    if (domain) candidates.push(`https://careers.${domain}/`, `https://jobs.${domain}/`);
  }
  const atHome = (url: string) => {
    const u = new URL(url);
    return (
      u.pathname.replace(/\/+$/, '') === '' &&
      getDomain(u.hostname) === domain &&
      !/^(careers?|jobs)\./i.test(u.hostname)
    );
  };
  let careersRead = 0;
  for (const url of [...new Set(candidates)]) {
    if (careersRead >= CAREERS_CANDIDATES || done([...refs.values()])) break;
    // A guessed address that answered as a careers page is enough
    if (guessed && result.careersUrl) break;
    if (visited.has(url)) continue;
    const page = await read(url);
    if (!page) continue;
    careersRead++;
    // Sent back to the home page, or a parked lander: no careers page there
    if (atHome(page.url) || looksParked(page.html)) continue;
    if (!result.careersUrl) {
      result.careersUrl = page.url;
      result.careersPage = { url: page.url, html: page.html };
    }
    if (!done([...refs.values()])) {
      const onward =
        page.scan.openingsLinks.find((u) => !visited.has(u)) ??
        page.scan.careersLinks.find((c) => !visited.has(c.url))?.url;
      if (onward) await read(onward);
    }
  }

  // A careers page (else a home page) built by script names its ATS, or its own
  // job data, in its script files (Berger Paints: Oracle Recruiting, in its
  // careers page's chunk only)
  const built = result.careersPage ?? { url: home.url, html: home.html };
  if (refs.size === 0 && scriptBuilt(built.html)) {
    const builtDomain = getDomain(new URL(built.url).hostname)?.toLowerCase() ?? null;
    const endpoints = new Set<string>();
    for (const src of pageScripts(built.html, built.url, builtDomain)) {
      const res = await http.request(src, {
        accept: '*/*',
        maxBytes: 3 * 1024 * 1024,
        timeoutMs: 30_000,
      });
      if (res.outcome !== 'ok' || !res.body) continue;
      for (const url of atsUrlsInText(res.body)) {
        const ref = detectAtsReference(url);
        if (ref) refs.set(atsReferenceKey(ref), ref);
      }
      for (const endpoint of jobEndpointsIn(res.body, built.url, builtDomain)) {
        endpoints.add(endpoint);
      }
      if (refs.size > 0) break;
    }
    if (endpoints.size > 0) result.dataEndpoints = [...endpoints].slice(0, 5);
  }
  result.ats = [...refs.values()];
  result.jobBoards = [...boards];
  return result;
}
