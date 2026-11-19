/**
 * Which applicant-tracking system a careers link points at
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers' careers pages link to (or embed) the board their ATS hosts:
 * `jobs.lever.co/{site}`, `boards.greenhouse.io/{token}`,
 * `{tenant}.wd3.myworkdayjobs.com/{site}` and so on. Reading those links is
 * how the census and board discovery (task 1.8) learn which ATS an employer
 * uses and the board name its public API needs — without parsing the page's
 * own content (D25: no HTML scraping).
 *
 * `detectAtsReference` maps one URL to an ATS and board key; `detectJobBoard`
 * flags links to job boards (Naukri, LinkedIn…) that are never a source
 * (rule L2) but say something about how the employer hires. `atsUrlsInText`
 * finds the ATS links a page writes into its scripts and JSON.
 */

import { decodeEntities } from '../pipeline/text';
import { boardKeyProblem } from './board-key';

export type AtsKind =
  | 'WORKABLE'
  | 'LEVER'
  | 'ASHBY'
  | 'GREENHOUSE'
  | 'SMARTRECRUITERS'
  | 'WORKDAY'
  | 'PERSONIO'
  | 'BREEZY'
  | 'BAMBOOHR'
  | 'TEAMTAILOR'
  | 'RECRUITEE'
  | 'JAZZHR'
  | 'ORACLE_RECRUITING'
  | 'ICIMS'
  | 'SUCCESSFACTORS'
  | 'TALEO'
  | 'ZOHO_RECRUIT'
  | 'DARWINBOX'
  | 'KEKA'
  | 'FRESHTEAM'
  | 'JOBVITE';

export interface AtsReference {
  ats: AtsKind;
  /**
   * The board key the ATS's public API takes: Lever site, Greenhouse board
   * token, Ashby job-board name, Workable account, Personio/Breezy/… subdomain.
   * Workday: `{tenant}|{wdN}|{site}`. Oracle: `{pod host}|{site}`.
   */
  board: string;
  /** The URL it was read from. */
  url: string;
}

/** Path segments that are never a board name (pages of the ATS itself). */
const RESERVED = new Set([
  'embed',
  'api',
  'v0',
  'v1',
  'j',
  'jobs',
  'job',
  'apply',
  'search',
  'oops',
  'login',
  'signin',
  'signup',
  'static',
  'assets',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'b',
  'meeting',
  'job_board',
  'job-boards',
  'company',
  'companies',
  'careers',
  'privacy',
  'terms',
  'cookies',
]);

const WORKDAY_LOCALE = /^[a-z]{2}(-[A-Za-z]{2,4})?$/;

function firstSegment(pathname: string): string | undefined {
  const seg = pathname.split('/').filter(Boolean)[0];
  if (!seg) return undefined;
  const decoded = safeDecode(seg).trim();
  return decoded && !RESERVED.has(decoded.toLowerCase()) ? decoded : undefined;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Subdomains of an ATS that are its own, not an employer's: `assets.freshteam.com`
 * (a stylesheet) was read as a Freshteam board named "assets", `cdn.keka.com` as
 * one named "cdn" (19 Nov 2026).
 */
const PLATFORM_HOSTS = new Set([
  'www',
  'app',
  'api',
  'cdn',
  'assets',
  'static',
  'media',
  'images',
  'img',
  'files',
  'content',
  'help',
  'support',
  'docs',
  'status',
  'blog',
]);

/** The leftmost label of `host` when it ends in `suffix` (`acme.breezy.hr` → `acme`). */
function subdomainOf(host: string, suffix: string): string | undefined {
  if (!host.endsWith(suffix)) return undefined;
  const rest = host.slice(0, -suffix.length).replace(/\.$/, '');
  const label = rest.split('.').pop();
  // The platform's own hosts (its site, app, API, files), never an employer's
  if (!label || PLATFORM_HOSTS.has(label)) return undefined;
  return label;
}

function parse(raw: string): URL | undefined {
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The ATS board a URL points at, or undefined when it is not an ATS link, or
 * names no usable board (discovery/board-key: a leftover of the page's markup
 * or template in the name, or a part missing).
 */
export function detectAtsReference(raw: string): AtsReference | undefined {
  const url = parse(raw.trim());
  if (!url) return undefined;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const ref = (ats: AtsKind, board: string | undefined): AtsReference | undefined =>
    board && !boardKeyProblem(board) ? { ats, board, url: url.toString() } : undefined;

  // Lever: jobs.lever.co/{site}, jobs.eu.lever.co/{site}, api.lever.co/v0/postings/{site}
  if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') {
    return ref('LEVER', firstSegment(path)?.toLowerCase());
  }
  if (host === 'api.lever.co' || host === 'api.eu.lever.co') {
    return ref('LEVER', path.match(/\/v0\/postings\/([^/?#]+)/)?.[1]?.toLowerCase());
  }

  // Greenhouse: boards.greenhouse.io/{token}, job-boards.greenhouse.io/{token},
  // the embed (…/embed/job_board?for={token}) and the boards API.
  if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(host)) {
    const embedded = url.searchParams.get('for') ?? url.searchParams.get('board');
    if (embedded) return ref('GREENHOUSE', embedded.toLowerCase());
    return ref('GREENHOUSE', firstSegment(path)?.toLowerCase());
  }
  if (host === 'boards-api.greenhouse.io') {
    return ref('GREENHOUSE', path.match(/\/v1\/boards\/([^/?#]+)/)?.[1]?.toLowerCase());
  }

  // Ashby: jobs.ashbyhq.com/{org}, api.ashbyhq.com/posting-api/job-board/{org}
  if (host === 'jobs.ashbyhq.com') return ref('ASHBY', firstSegment(path));
  if (host === 'api.ashbyhq.com') {
    return ref('ASHBY', path.match(/\/posting-api\/job-board\/([^/?#]+)/)?.[1]);
  }

  // Workable: apply.workable.com/{account}, {account}.workable.com, the widget API
  if (host === 'apply.workable.com') {
    const widget = path.match(/\/api\/v\d\/widget\/accounts\/([^/?#]+)/)?.[1];
    return ref('WORKABLE', (widget ?? firstSegment(path))?.toLowerCase());
  }
  if (host.endsWith('.workable.com')) {
    const sub = subdomainOf(host, '.workable.com');
    if (sub && !['www', 'jobs', 'help', 'resources', 'apply', 'careers'].includes(sub)) {
      return ref('WORKABLE', sub);
    }
    return undefined;
  }

  // SmartRecruiters: jobs.smartrecruiters.com/{company}, careers.smartrecruiters.com/{company}
  if (host === 'jobs.smartrecruiters.com' || host === 'careers.smartrecruiters.com') {
    return ref('SMARTRECRUITERS', firstSegment(path));
  }

  // Workday: {tenant}.wd{N}.myworkdayjobs.com/[{locale}/]{site}
  const wd = host.match(/^([a-z0-9-]+)\.(wd\d+)\.(myworkdayjobs|myworkdaysite)\.com$/);
  if (wd) {
    const segs = path.split('/').filter(Boolean);
    const site = segs.find((s) => !WORKDAY_LOCALE.test(s) && s !== 'recruiting');
    // No site, no board: `tenant|wd3|` reads nothing.
    return ref('WORKDAY', site ? `${wd[1]}|${wd[2]}|${site}` : undefined);
  }

  // Oracle Recruiting Cloud: {pod}.fa.{region}.oraclecloud.com/hcmUI/CandidateExperience/{lang}/sites/{site}
  if (host.endsWith('.oraclecloud.com') && /\/hcmUI\/CandidateExperience\//i.test(path)) {
    const site = path.match(/\/sites\/([^/?#]+)/)?.[1];
    return ref('ORACLE_RECRUITING', site ? `${host}|${site}` : undefined);
  }

  const sub = (suffix: string) => subdomainOf(host, suffix);
  const saas: Array<[AtsKind, string | undefined]> = [
    ['PERSONIO', sub('.jobs.personio.de') ?? sub('.jobs.personio.com')],
    ['BREEZY', sub('.breezy.hr')],
    ['BAMBOOHR', sub('.bamboohr.com')],
    ['TEAMTAILOR', sub('.teamtailor.com')],
    ['RECRUITEE', sub('.recruitee.com')],
    ['JAZZHR', sub('.applytojob.com')],
    ['ICIMS', sub('.icims.com')],
    ['TALEO', sub('.taleo.net')],
    ['ZOHO_RECRUIT', sub('.zohorecruit.com') ?? sub('.zohorecruit.in')],
    ['DARWINBOX', sub('.darwinbox.in') ?? sub('.darwinbox.com')],
    ['KEKA', sub('.keka.com')],
    ['FRESHTEAM', sub('.freshteam.com')],
  ];
  for (const [ats, board] of saas) {
    if (board) return ref(ats, board.toLowerCase());
  }

  // SuccessFactors: career{N}.successfactors.com/career?company={id}, {x}.jobs2web.com
  if (/^career\d*\.successfactors\.(com|eu)$/.test(host)) {
    return ref('SUCCESSFACTORS', url.searchParams.get('company')?.toLowerCase());
  }
  if (host.endsWith('.jobs2web.com')) return ref('SUCCESSFACTORS', sub('.jobs2web.com'));

  // Jobvite: jobs.jobvite.com/{company}
  if (host === 'jobs.jobvite.com') return ref('JOBVITE', firstSegment(path)?.toLowerCase());

  return undefined;
}

/** URLs that look like ATS links, as a page's text has them (scripts, JSON). */
const ATS_URL_IN_TEXT =
  /https?:\/\/(?:[a-z0-9-]+\.)*(?:lever\.co|greenhouse\.io|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|myworkdaysite\.com|personio\.(?:de|com)|breezy\.hr|bamboohr\.com|teamtailor\.com|recruitee\.com|applytojob\.com|oraclecloud\.com|icims\.com|successfactors\.(?:com|eu)|jobs2web\.com|taleo\.net|zohorecruit\.(?:com|in)|darwinbox\.(?:in|com)|keka\.com|freshteam\.com|jobvite\.com)[^\s"'<>\\)]*/gi;

/**
 * The ATS links a page writes into its text (inline scripts, JSON), decoded.
 * The text has them HTML-encoded (`&#x2F;`, `&quot;`, `&amp;`); decoding only
 * `&amp;` once filed `jpmc.fa.oraclecloud.com|CX_1001&` from
 * `…/sites/CX_1001&#x2F;job…` (the `#` reads as the start of a fragment) and
 * `Grubhub_Careers&quot;,` from a JSON string. A link ends where the decoded
 * text has a quote, a space or markup.
 */
export function atsUrlsInText(html: string): string[] {
  const urls: string[] = [];
  for (const match of html.match(ATS_URL_IN_TEXT) ?? []) {
    const url = decodeEntities(match).split(/[\s"'<>\\]/)[0];
    if (url) urls.push(url);
  }
  return urls;
}

/** Job boards whose links show up on careers pages; never sources (rule L2). */
const JOB_BOARDS: Array<[RegExp, string]> = [
  [/(^|\.)naukri\.com$/, 'NAUKRI'],
  [/(^|\.)linkedin\.com$/, 'LINKEDIN'],
  [/(^|\.)indeed\.(com|co\.in)$/, 'INDEED'],
  [/(^|\.)foundit\.in$/, 'FOUNDIT'],
  [/(^|\.)monsterindia\.com$/, 'FOUNDIT'],
  [/(^|\.)shine\.com$/, 'SHINE'],
  [/(^|\.)apna\.co$/, 'APNA'],
  [/(^|\.)iimjobs\.com$/, 'IIMJOBS'],
  [/(^|\.)hirist\.(com|tech)$/, 'HIRIST'],
  [/(^|\.)instahyre\.com$/, 'INSTAHYRE'],
  [/(^|\.)timesjobs\.com$/, 'TIMESJOBS'],
  [/(^|\.)glassdoor\.(com|co\.in)$/, 'GLASSDOOR'],
  [/(^|\.)wellfound\.com$/, 'WELLFOUND'],
  [/(^|\.)angel\.co$/, 'WELLFOUND'],
  [/(^|\.)cutshort\.io$/, 'CUTSHORT'],
];

/** The job board a link points at ("NAUKRI"…), or undefined. */
export function detectJobBoard(raw: string): string | undefined {
  const url = parse(raw.trim());
  if (!url) return undefined;
  const host = url.hostname.toLowerCase();
  // LinkedIn company pages are everywhere; only its jobs pages say "hires here".
  if (/(^|\.)linkedin\.com$/.test(host) && !/^\/(jobs|company\/[^/]+\/jobs)/.test(url.pathname)) {
    return undefined;
  }
  return JOB_BOARDS.find(([re]) => re.test(host))?.[1];
}

/** Stable key for a reference, for de-duplication across discovery routes. */
export function atsReferenceKey(ref: Pick<AtsReference, 'ats' | 'board'>): string {
  return `${ref.ats}:${ref.board.toLowerCase()}`;
}
