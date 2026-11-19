import * as cheerio from 'cheerio';
import {
  APPLY_TEXT,
  INVISIBLE,
  JOB_WORDS,
  LAYOUT,
  ROLE_WORDS,
  collapse,
  labelled,
  roleLike,
} from './job-page-text';

/**
 * Roles listed together on one careers page (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Many small employers' careers pages list their openings one after another,
 * each a heading and a few lines under it ("Account Executive — Qualification:
 * B.Com / CA Inter. Experience: fresher to 2 years"), with a CV address or a
 * form for all of them and no page per role. Careful by construction, as
 * job-page-text.ts: the page must offer a way to apply; a heading counts only
 * when it reads as a role and names one (a services page's "Electrician —
 * Panel upgrades & wiring repairs" doesn't talk about a job); the text under it
 * must talk about the job (two of qualification, experience, responsibilities,
 * skills, salary, location…). Each role becomes a JobPosting-shaped object at
 * the page's address with the role's own anchor (`…/careers#account-executive`).
 */

type Json = Record<string, unknown>;

/** Headings and heading-like elements a role's name may be written in */
const HEADINGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'dt',
  'summary',
  'th',
  '[class*=accordion] [class*=title]',
  '[class*=accordion] [class*=header]',
  '[class*=tab-title]',
  '[class*=toggle-title]',
  '[class*=job-title]',
  '[class*=jobtitle]',
  '[class*=position-title]',
].join(', ');
/** "Position: Sales Officer", "1. Sales Officer", "Sales Officer:" → "Sales Officer" */
const LABEL_PREFIX =
  /^(\d+[.)]\s*|(position|post|job title|job|opening|vacancy|role|designation)\s*[:\-–]\s*)/i;
/** "Qualification: B.Com. Experience: 2 years" is a whole posting on many small sites */
const MIN_BLOCK_CHARS = 40;
const MAX_BLOCK_CHARS = 6_000;
const MAX_ROLES = 50;
/** Marks a role's start in the page's text (characters no page writes) */
const MARK = '⟦ROLE';
const MARK_END = '⟧';

function roleName(raw: string): string | null {
  const t = collapse(raw)
    .replace(LABEL_PREFIX, '')
    .replace(/[\s:–\-|•]+$/, '')
    .trim();
  if (t.length < 3 || t.length > 80 || t.split(/\s+/).length > 10) return null;
  if (/[?!]/.test(t) || !ROLE_WORDS.test(t) || !roleLike(t)) return null;
  return t;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Whether a page offers a way to apply: an apply button or link, an e-mail address, an upload, a form */
function applies($: cheerio.CheerioAPI): boolean {
  return (
    $('a, button, input[type=submit], input[type=button]')
      .toArray()
      .some((el) => APPLY_TEXT.test(`${$(el).text()} ${$(el).attr('value') ?? ''}`)) ||
    $('a[href^="mailto:"]').length > 0 ||
    $('input[type=file]').length > 0 ||
    $('form').length > 0
  );
}

/** Whether a role's text talks about a job */
function talksAboutJob(text: string): boolean {
  return JOB_WORDS.filter((w) => w.test(text)).length >= 2;
}

/**
 * A page selling courses or training ("Job-Oriented Computer Courses —
 * Experienced Trainers"): its headings name trainers, not roles it hires for
 */
const COURSE_PAGE =
  /\b(courses?|training (programs?|programmes?|centres?|centers?)|admissions?|enrol(l)?(ment)?|classes|tuition|coaching)\b/i;

/**
 * The roles a page lists itself, as JobPosting-shaped objects (none when it
 * lists none, or doesn't read as a page of roles). `url` is the page's address.
 */
export function rolesOnPage(html: string, url: string): Json[] {
  const $ = cheerio.load(html);
  $(INVISIBLE).remove();
  if (!applies($)) return [];
  const heading = `${$('title').first().text()} ${$('h1').first().text()}`;
  if (COURSE_PAGE.test(heading)) return [];
  $(LAYOUT).remove();
  const page = url.split('#')[0]!;

  // Role headings, outermost only (an <h2><strong>…</strong></h2> is one)
  const headings = $(HEADINGS)
    .toArray()
    .filter((el) => roleName($(el).text()));
  const outer = headings.filter(
    (el) => !headings.some((other) => other !== el && cheerio.contains(other, el))
  );
  if (outer.length === 0) return [];

  // The text from each heading to the next: marked, read in order, cut at the marks
  const names: string[] = [];
  outer.forEach((el, i) => {
    names.push(roleName($(el).text())!);
    $(el).before(`${MARK}${i}${MARK_END}`);
    $(el).remove();
  });
  $('br, p, div, li, dt, dd, tr, td, th, h1, h2, h3, h4, h5, h6, section, article').after('\n');
  const text = $('body').text();
  const parts = text.split(new RegExp(`${MARK}(\\d+)${MARK_END}`));

  const roles: Json[] = [];
  const seen = new Set<string>();
  let failed = 0;
  for (let p = 1; p < parts.length; p += 2) {
    const index = Number(parts[p]);
    const name = names[index]!;
    const block = (parts[p + 1] ?? '').slice(0, MAX_BLOCK_CHARS * 2);
    const lines = block
      .split('\n')
      .map((l) => collapse(l))
      .filter(Boolean);
    const body = lines.join('\n').slice(0, MAX_BLOCK_CHARS);
    if (body.length < MIN_BLOCK_CHARS || !talksAboutJob(body)) {
      failed++;
      continue;
    }
    const key = slug(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const posting: Json = {
      '@type': 'JobPosting',
      '@source': 'page-roles',
      title: name,
      description: lines.map((l) => `<p>${escapeHtml(l)}</p>`).join(''),
      url: `${page}#${key}`,
      identifier: { '@type': 'PropertyValue', value: `${page}#${key}` },
    };
    const location = labelled(body, 'job location|work location|location|place of posting');
    if (location) {
      posting.jobLocation = { '@type': 'Place', address: { addressLocality: location } };
    }
    const experience = labelled(body, 'experience|exp\\.?');
    if (experience) posting.experienceRequirements = experience;
    const type =
      /\b(full[\s-]?time|part[\s-]?time|internship|contract(ual)?|temporary|freelance)\b/i.exec(
        body
      )?.[1];
    if (type) posting.employmentType = type;
    roles.push(posting);
    if (roles.length >= MAX_ROLES) break;
  }
  // Mostly headings with nothing about a job under them: a page of services, not roles
  if (outer.length >= 6 && failed > outer.length / 2) return [];
  return roles;
}

/** The role a page's anchor names (`…#account-executive`), when the page still lists it */
export function roleStillListed(html: string, url: string): boolean | null {
  const hash = url.split('#')[1];
  if (!hash) return null;
  const roles = rolesOnPage(html, url);
  if (roles.length === 0) return null;
  return roles.some((r) => String(r.url).endsWith(`#${hash}`));
}
