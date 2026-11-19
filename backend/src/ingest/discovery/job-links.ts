import * as cheerio from 'cheerio';
import { getDomain } from 'tldts';

/**
 * Job pages a careers listing links to (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Many careers sites have no sitemap of their jobs: their careers page lists
 * the roles and links each to its own page (Jobvite's "view all", Freshteam's
 * board, an employer's own listing). From one listing page: the links that
 * read as one job's page, and the links to more of the listing (next page,
 * view all). Only links inside the board's reach count (`LinkScope`).
 */

/** Where a board's pages may be: one host (and path), or a whole registrable domain */
export interface LinkScope {
  /** An exact host ("careers.asianpaints.com", "jobs.jobvite.com") */
  host?: string;
  /** Under this path on the host ("/aryaka/") */
  pathPrefix?: string;
  /** Any host of this registrable domain ("bergerpaints.com") */
  domain?: string;
}

/** The path segments a careers site's job pages sit under */
const JOB_SEGMENT =
  /^(jobs?|careers?|vacanc(y|ies)|openings?|positions?|requisitions?|opportunit(y|ies)|job-?details?|job-?openings?|current-?openings|roles?|postings?)$/i;
/** A job's own page: a job section with something after it, or a job id in the query */
const JOB_PATH =
  /\/(jobs?|careers?|vacanc(y|ies)|openings?|positions?|requisitions?|opportunit(y|ies)|job-?details?|job-?openings?|current-?openings|roles?|postings?)\/[^?#]*[a-z0-9]/i;
const JOB_QUERY =
  /[?&](job_?id|jobid|jid|id|req(uisition)?_?id|career_job_req_id|posting_?id)=[\w-]+/i;
/** The last segment of a careers site's pages that are not one job's */
const NOT_A_JOB =
  /^(search|login|signin|sign-in|register|apply|alerts?|talent-?community|benefits|culture|life-at.*|teams?|departments?|locations?|faqs?|privacy|terms|cookies?|blog|news|events?|students?|internships?|graduates?|university|campus|why-.*|about.*|our-.*|meet-.*|working-(at|with).*|diversity.*|inclusion.*|values|perks|rewards|hiring-process|how-we-hire|early-careers?|join-us|work-with-us|contact.*|thank-?you)$/i;
/** Link texts that are navigation, not a role */
const NAV_TEXT =
  /^(home|careers?|jobs?|about( us)?|contact( us)?|login|log in|sign in|register|apply( now)?|view( details)?|read more|learn more|more|details|back|next|previous|search|filter|reset|all jobs|view all( jobs)?|see all( jobs)?|search jobs|job search|talent community|privacy|terms|faq)$/i;
/** Links to more of the listing */
const MORE_TEXT =
  /^(next( page)?|more( jobs)?|load more|show more|view all( jobs| openings| positions)?|see all( jobs| openings| positions)?|all (jobs|openings|positions)|›|»|>|>>)$/i;
const PAGED = /[?&](page|p|pg|pageno|offset|start|startrow|from)=\d+|\/page\/\d+\/?$/i;
const MAX_JOBS = 1_000;
const MAX_MORE = 20;

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Whether a URL is inside a board's reach */
export function inScope(url: string, scope: LinkScope): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (scope.host) {
    if (host !== scope.host.toLowerCase().replace(/^www\./, '')) return false;
    return !scope.pathPrefix || u.pathname.toLowerCase().startsWith(scope.pathPrefix.toLowerCase());
  }
  if (scope.domain) return getDomain(u.hostname)?.toLowerCase() === scope.domain.toLowerCase();
  return false;
}

/** Whether a URL reads as one job's page (by its address alone) */
export function looksLikeJobUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const segments = u.pathname.split('/').filter(Boolean);
  const last = segments[segments.length - 1] ?? '';
  if (NOT_A_JOB.test(last)) return false;
  if (JOB_QUERY.test(u.search)) return true;
  if (!JOB_PATH.test(u.pathname)) return false;
  // "/careers/" alone is the listing; a job's page names it after its section,
  // by an id or a slug ("/jobs/30891/director-sales/job", "/careers/sales-officer")
  const section = segments.findIndex((s) => JOB_SEGMENT.test(s));
  const after = section >= 0 ? segments.slice(section + 1) : [last];
  return after.some(
    (s) => /\d{3,}/.test(s) || s.split(/[-_]/).filter(Boolean).length >= 2 || /\d/.test(s)
  );
}

/**
 * From one listing page: the job pages it links to, and the pages with more of
 * the listing. `pageUrl` resolves relative links.
 */
export function jobLinks(
  html: string,
  pageUrl: string,
  scope: LinkScope
): { jobs: string[]; more: string[] } {
  const $ = cheerio.load(html);
  const jobs = new Set<string>();
  const more = new Set<string>();
  for (const el of $('a[href]').toArray()) {
    const href = $(el).attr('href') ?? '';
    if (/^(javascript|mailto|tel):/i.test(href) || href.startsWith('#')) continue;
    let url: string;
    try {
      url = new URL(href, pageUrl).toString().split('#')[0]!;
    } catch {
      continue;
    }
    if (url === pageUrl.split('#')[0] || !inScope(url, scope)) continue;
    const text = collapse($(el).text() || $(el).attr('title') || $(el).attr('aria-label') || '');
    if (MORE_TEXT.test(text) || (PAGED.test(url) && !looksLikeJobUrl(url))) {
      if (more.size < MAX_MORE) more.add(url);
      continue;
    }
    if (jobs.size >= MAX_JOBS || !looksLikeJobUrl(url)) continue;
    // A role's name, or a button beside it ("View", "Apply") on an address that names a job
    if (NAV_TEXT.test(text) && !JOB_QUERY.test(url) && !/\d{3,}/.test(url)) continue;
    jobs.add(url);
  }
  return { jobs: [...jobs], more: [...more] };
}
