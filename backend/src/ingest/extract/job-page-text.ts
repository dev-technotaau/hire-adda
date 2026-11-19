import * as cheerio from 'cheerio';

/**
 * A job read from its page's own content, for job pages with no JobPosting
 * markup in any form (owner decision, 19 Nov 2026: "whichever format they
 * use", lifting D25 for careers pages a careers-site board lists)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Careful by construction: a page counts only with a title that reads as a
 * role, a description of some length and a way to apply (an apply button or
 * link, an e-mail address, a CV upload). A page that says the role is closed
 * reads as gone. What it returns is shaped as a JSON-LD JobPosting, so the
 * same field map reads it; the employer comes from the board.
 */

type Json = Record<string, unknown>;

/** Titles that name a page, not a role */
const GENERIC_TITLE =
  /^(careers?|jobs?|job (openings?|listings?|search|details?|description)|current (openings|vacancies)|open (positions|roles)|opportunities|join (us|our team)|work with us|vacanc(y|ies)|home|about( us)?|apply( now)?|search( results)?|page not found|not found|404|error|login|sign in|register)$/i;
/** Titles of a careers site's other pages ("Life at Acme", "Why join us", "Our culture") */
const PAGE_TITLE =
  /^(life (at|@)|working (at|with)|work (at|with)|why (join|work)|careers? (at|with|@)|jobs? (at|with|@)|opportunities (at|with)|join |meet |our |about |benefits|culture|values|perks|students|graduates|internships?$|campus|early careers|faqs?|contact|thank you|apply (to|for|now)|application|search|all (jobs|openings|positions))/i;
/**
 * Words a role's title has ("Sales Officer", "Plant Chemist", "Legal Intern").
 * A title without one ("Pune", "Our Team") needs more than a place to count.
 */
export const ROLE_WORDS =
  /\b(engineers?|managers?|executives?|officers?|developers?|designers?|analysts?|accountants?|associates?|assistants?|interns?(hip)?|trainees?|apprentices?|technicians?|technologists?|operators?|supervisors?|consultants?|specialists?|leads?|leaders?|head|directors?|modell?ers?|checkers?|detailers?|draughts?m[ae]n|drafts?m[ae]n|estimators?|inspectors?|fore(man|men)|superintendents?|coordinators?|administrators?|admin|clerks?|cashiers?|receptionists?|teachers?|faculty|professors?|lecturers?|tutors?|nurses?|doctors?|physicians?|pharmacists?|chemists?|scientists?|researchers?|drivers?|electricians?|fitters?|welders?|machinists?|mechanics?|plumbers?|carpenters?|architects?|surveyors?|planners?|buyers?|merchandisers?|writers?|editors?|reporters?|photographers?|animators?|artists?|chefs?|cooks?|stewards?|waiters?|housekeeping|attendants?|guards?|security|sales|marketing|recruiters?|hr|finance|auditors?|lawyers?|advocates?|counsel|legal|secretary|programmers?|testers?|qa|devops|support|representatives?|agents?|advisors?|advisers?|counsell?ors?|therapists?|dietitians?|helpers?|workers?|staff|crew|captain|pilots?|cadets?|master|mate|seaman|chief|partners?|principal|president|controllers?|treasurer|economists?|statisticians?|underwriters?|bankers?|tellers?|collectors?|telecallers?|telesales|bpo|beauticians?|stylists?|trainers?|coaches?|instructors?|wardens?|librarians?|storekeepers?|warehouse|logistics|dispatchers?|packers?|pickers?|loaders?|delivery|couriers?|riders?|graduates?|freshers?|vacancy|post of)\b/i;

/**
 * Titles of what careers pages carry besides roles: a course, a message, a
 * benefit, a list of openings ("Career Support & Certification", "Message from
 * the HR Desk", "Job Opportunities at Nipha India"; 19 Nov 2026).
 */
const NOT_ROLE =
  /\b(courses?|certifications?|programmes?|services|solutions|products|message|desk|faqs?|polic(y|ies)|benefits|culture|values|mission|vision|journey|stor(y|ies)|testimonials?|awards?|news|events?|blog|gallery|contact|enquiry|inquiry|opportunities|openings|vacancies|positions)\b/i;

/**
 * What a job's description talks about. A page counts only when its text
 * names at least two (a careers site's other pages also have an Apply button).
 */
export const JOB_WORDS = [
  /responsibilit/i,
  /requirement/i,
  /qualification/i,
  /\bexperience\b/i,
  /\bskills?\b/i,
  /job description|role description|about the (role|job|position)/i,
  /eligib/i,
  /\b(salary|ctc|compensation|stipend)\b/i,
  /\b(location|job location|place of posting)\b/i,
  /\b(full[\s-]?time|part[\s-]?time|internship|contract(ual)?|permanent)\b/i,
];
/** A role closed, said on its own page */
export const CLOSED_TEXT =
  /(no longer (accepting applications|available|open)|position (has been|is) (filled|closed)|(job|vacancy|position|requisition|posting) (has )?(expired|closed|been closed|is closed)|applications? (are |is )?(now )?closed|this job is no longer)/i;
export const APPLY_TEXT =
  /\b(apply|submit (your )?(cv|resume|application)|send (your )?(cv|resume))\b/i;
/** What a reader never sees: a script's or a hidden template's "no longer available" is no closure */
export const INVISIBLE =
  'script, style, noscript, template, svg, iframe, [hidden], [aria-hidden=true], [style*="display:none"], [style*="display: none"]';
/** The page's frame around the job: its menus, header and footer */
export const LAYOUT =
  'nav, body > header, footer, aside, [role=navigation], [role=banner], [role=contentinfo]';
const CONTENT_CANDIDATES = [
  '[itemprop=description]',
  '[class*=job-desc]',
  '[class*=jobdesc]',
  '[id*=job-desc]',
  '[class*=job-detail]',
  '[class*=jobdetail]',
  '[id*=job-detail]',
  '[class*=description]',
  '[id*=description]',
  'article',
  'main',
  '[role=main]',
  '[class*=content]',
];
const MIN_DESCRIPTION_CHARS = 250;
const MAX_DESCRIPTION_CHARS = 60_000;

export function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** "Sales Officer | Berger Paints" → "Sales Officer" */
export function cleanTitle(raw: string): string {
  return titleParts(raw)[0] ?? collapse(raw);
}

/** A label before a role in a page's title ("Job Openings : Sales Officer") */
const TITLE_LABEL =
  /^(job openings?|current openings?|openings?|vacanc(y|ies)|careers?|jobs?|job title|position|post|role|apply( now)?( for)?)\s*[:\-–]\s*/i;

/**
 * The parts of a page's title, each a candidate for the role's name: "K G
 * Somani & Co LLP | Job Openings : Associate Vice President – Audit" →
 * ["K G Somani & Co LLP", "Associate Vice President – Audit"]
 */
export function titleParts(raw: string): string[] {
  return splitTitle(raw)
    .map((p) => p.replace(TITLE_LABEL, '').trim())
    .filter(Boolean);
}

function splitTitle(raw: string): string[] {
  return collapse(raw.replace(/&amp;/g, '&'))
    .split(/\s+[|–—]\s+|\s+-\s+|\s+\|\s*|\s*\|\s+/)
    .filter(Boolean);
}

/** The parts of a page's title a job label names ("Job Openings : Sales Officer"), first */
function labelledTitleParts(raw: string): string[] {
  return splitTitle(raw)
    .filter((p) => TITLE_LABEL.test(p))
    .map((p) => p.replace(TITLE_LABEL, '').trim())
    .filter(Boolean);
}

/** Whether a title reads as a role, not a page ("Careers", "Life at Acme") */
export function roleLike(title: string): boolean {
  if (title.length < 3 || title.length > 150) return false;
  if (title.split(/\s+/).length > 16) return false;
  if (GENERIC_TITLE.test(title) || PAGE_TITLE.test(title) || NOT_ROLE.test(title)) return false;
  return /[a-z]/i.test(title);
}

/** The text after a label such as "Location:" up to the end of its line or field */
export function labelled(text: string, labels: string): string | undefined {
  const m = new RegExp(`\\b(?:${labels})\\s*[:\\-–]\\s*([^\\n|•·]{2,80})`, 'i').exec(text);
  const value = m?.[1]?.split(/\s{2,}|\b(?:experience|salary|department|job type|posted)\b/i)[0];
  return value ? collapse(value).replace(/[.,;]+$/, '') || undefined : undefined;
}

/**
 * The job a page describes, as a JSON-LD-shaped JobPosting, or null when the
 * page doesn't read as one open role. `closed` is true for a page that says
 * its role is filled or closed (the job is then gone).
 */
export function jobFromPageText(
  html: string,
  url: string
): { posting: Json | null; closed: boolean } {
  const $ = cheerio.load(html);
  // The role's name: the page's heading, its og:title, the part of its title a
  // job label names, its first sub-heading (K G Somani's job pages have no h1),
  // and only then any other part of its title (a site's tagline may name roles)
  const pageTitle = $('title').first().text();
  const titles = [
    ...titleParts($('h1').first().text()),
    ...titleParts($('meta[property="og:title"]').attr('content') ?? ''),
    ...labelledTitleParts(pageTitle),
    ...titleParts($('h2').first().text()),
    ...titleParts($('h3').first().text()),
    ...titleParts(pageTitle),
  ];
  const datePosted =
    $('meta[property="article:published_time"]').attr('content') ??
    $('time[datetime]').first().attr('datetime') ??
    undefined;

  $(INVISIBLE).remove();
  const pageText = collapse($('body').text());
  if (CLOSED_TEXT.test(pageText)) return { posting: null, closed: true };

  const applies =
    $('a, button, input[type=submit], input[type=button]')
      .toArray()
      .some((el) => APPLY_TEXT.test(`${$(el).text()} ${$(el).attr('value') ?? ''}`)) ||
    $('a[href^="mailto:"]').length > 0 ||
    $('input[type=file]').length > 0;
  if (!applies) return { posting: null, closed: false };

  // The first that names a role ("We're on a mission…", "K G Somani & Co LLP" name none)
  const title = titles.find((t) => roleLike(t) && ROLE_WORDS.test(t));
  if (!title) return { posting: null, closed: false };

  $(LAYOUT).remove();
  // The richest block that reads as the job's description; the page body at worst
  let chosen = { html: ($('body').html() ?? '').trim(), text: collapse($('body').text()) };
  let found = false;
  for (const selector of CONTENT_CANDIDATES) {
    for (const el of $(selector).toArray()) {
      const text = collapse($(el).text());
      if (text.length > MAX_DESCRIPTION_CHARS) continue;
      if (!found || text.length > chosen.text.length) {
        chosen = { html: ($(el).html() ?? '').trim(), text };
        found = true;
      }
    }
    if (found && chosen.text.length >= MIN_DESCRIPTION_CHARS * 2) break;
  }
  if (chosen.text.length < MIN_DESCRIPTION_CHARS) return { posting: null, closed: false };
  if (JOB_WORDS.filter((w) => w.test(chosen.text)).length < 2) {
    return { posting: null, closed: false };
  }

  // Each block on its own line, so a label's value ends with its block
  // ("<p>Location: Pune</p><p>Experience: 2 years</p>" isn't "PuneExperience")
  $('br, p, div, li, dt, dd, tr, td, th, h1, h2, h3, h4, h5, h6, section, article').after('\n');
  const text = $('body').text();
  const location = labelled(text, 'job location|work location|location|place of posting|city');
  const experience = labelled(text, 'experience|exp\\.?');
  const employment =
    /\b(full[\s-]?time|part[\s-]?time|internship|contract(ual)?|temporary|freelance)\b/i.exec(
      chosen.text.slice(0, 3000)
    )?.[1];
  const posted = datePosted ?? labelled(text, 'posted on|date posted|posting date|published on');

  const posting: Json = {
    '@type': 'JobPosting',
    '@source': 'page-text',
    title,
    description: chosen.html.slice(0, MAX_DESCRIPTION_CHARS * 2),
    url,
  };
  if (location) posting.jobLocation = { '@type': 'Place', address: { addressLocality: location } };
  if (experience) posting.experienceRequirements = experience;
  if (employment) posting.employmentType = employment;
  if (posted && Number.isFinite(Date.parse(posted))) posting.datePosted = posted;
  return { posting, closed: false };
}
