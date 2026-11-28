import { isInternshipEntry } from './career-stage';
import { getResumeTemplate, type ResumeTemplateConfig } from '../config/resume-templates';
import {
  DEFAULT_SECTION_TITLES,
  MOVABLE_SECTIONS,
  RESUME_SECTION_IDS,
  type Column,
  type DateFormat,
  type DetailLevel,
  type ResumeDesignSettings,
  type ResumeSectionId,
} from './resume-design';
import type { ResumeData, ResumeFact, ResumeLinkKind } from './resume-document';

/**
 * Resume data as the templates show it (templates/resume/*.hbs). The profile
 * stores dates as the pickers give them ("2022-04", "2023-05-14"), levels as
 * codes ("NATIVE", "EXPERT") and links with their scheme; a resume reads
 * "Apr 2022 – Present", "Native" (with a bar or dots) and
 * "github.com/name". Everything a template prints is worked out here, so the
 * templates differ in design only, never in what they show. Text keeps the
 * line breaks people typed (the templates show them with
 * white-space: pre-line).
 *
 * `presentResumeData` formats the content; `buildResumeView` (25 Nov 2026)
 * applies a design on top: the date style, the sections in order with
 * their headings and columns, the entries and contact details the candidate
 * left off, how much of a long profile prints (`condense`), the photo, the
 * declaration.
 *
 * The icons are fixed SVG markup (never the candidate's text), printed with
 * Handlebars' triple braces.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatMonth(month: number, year: number, format: DateFormat): string {
  switch (format) {
    case 'MMMM_YYYY':
      return `${MONTH_NAMES[month - 1]} ${year}`;
    case 'MM_YYYY':
      return `${String(month).padStart(2, '0')}/${year}`;
    case 'YYYY':
      return String(year);
    default:
      return `${MONTHS[month - 1]} ${year}`;
  }
}

/**
 * "2022-04", "2022-04-15" or a timestamp as "Apr 2022" (or the chosen
 * style: "April 2022", "04/2022", "2022"); a year or "Present" stays as typed.
 */
export function displayDate(
  value: string | undefined | null,
  format: DateFormat = 'MMM_YYYY'
): string {
  const v = (value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      // The month the person picked, in India (a midnight-IST date is the day before in UTC)
      const [month, year] = new Intl.DateTimeFormat('en-GB', {
        month: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
        .format(d)
        .split('/')
        .map(Number);
      return formatMonth(month, year, format);
    }
  }
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(v);
  if (!m) return v;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? formatMonth(month, Number(m[1]), format) : m[1];
}

/** "NATIVE" or "LIMITED_WORKING" as "Native" or "Limited working"; typed text stays as typed. */
export function displayLevel(value: string): string {
  const v = value.trim();
  return /^[A-Z][A-Z_ ]*$/.test(v) ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : v;
}

/** A link as printed: no scheme, "www." or trailing slash. */
export function linkLabel(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return url
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '');
}

/** Typed text with its line breaks, without stray spaces or runs of blank lines. */
function tidy(text: string | undefined): string | undefined {
  if (!text) return text;
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** "Apr 2022 – Present", "Apr 2022", "2018 – 2022" or nothing. */
export function dateRange(
  start?: string,
  end?: string,
  current?: boolean,
  format: DateFormat = 'MMM_YYYY'
): string {
  const from = displayDate(start, format);
  const to = current ? 'Present' : displayDate(end, format);
  if (from && to && from !== to) return `${from} – ${to}`;
  return from || to || '';
}

const joinParts = (...parts: Array<string | number | null | undefined | false>) =>
  parts
    .filter((p): p is string | number => p !== null && p !== undefined && p !== false && p !== '')
    .join(' · ');

/** How full a level's bar is, out of 100 (undefined: no level given). */
const LEVEL_PCT: Record<string, number> = {
  BEGINNER: 30,
  BASIC: 30,
  ELEMENTARY: 30,
  INTERMEDIATE: 55,
  LIMITED_WORKING: 45,
  ADVANCED: 80,
  PROFESSIONAL_WORKING: 70,
  FLUENT: 85,
  FULL_PROFESSIONAL: 85,
  EXPERT: 100,
  NATIVE: 100,
  BILINGUAL: 100,
};

function level(code: string | undefined): { label?: string; pct?: number; dots?: boolean[] } {
  const c = (code ?? '').trim();
  if (!c) return {};
  const pct = LEVEL_PCT[c.toUpperCase().replace(/[\s-]+/g, '_')];
  return {
    label: displayLevel(c),
    pct,
    dots: pct === undefined ? undefined : [1, 2, 3, 4, 5].map((i) => i <= Math.round(pct / 20)),
  };
}

/**
 * A stable key for an entry (FNV-1a of what identifies it), so the
 * candidate can leave one entry off and the choice survives edits to its
 * other fields. "experience:k3x9a1".
 */
export function entryKey(section: string, ...parts: Array<string | number | undefined>): string {
  let h = 0x811c9dc5;
  const text = parts
    .map((p) =>
      String(p ?? '')
        .trim()
        .toLowerCase()
    )
    .join('|');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${section}:${h.toString(36)}`;
}

// ── Icons (fixed markup) ───────────────────────────────────────────────

const svg = (body: string) =>
  `<svg class="rs-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
  phone: svg(
    '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'
  ),
  pin: svg(
    '<path d="M12 21s-6-5.4-6-10.5a6 6 0 0 1 12 0C18 15.6 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/>'
  ),
  linkedin: svg(
    '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7"/>'
  ),
  github: svg(
    '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>'
  ),
  globe: svg(
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3.2 2.8 14.8 0 18M12 3c-2.8 3.2-2.8 14.8 0 18"/>'
  ),
  link: svg(
    '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'
  ),
  pen: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13 7l4 4"/>'),
  play: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3V9z"/>'),
  code: svg('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>'),
  palette: svg(
    '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.9-.7-1.3-.7-2.1 0-.8.7-1.4 1.6-1.4H17a4 4 0 0 0 4-4c0-5-4-9-9-9z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>'
  ),
  user: svg('<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>'),
};

const LINK_NAME: Record<ResumeLinkKind, string> = {
  linkedin: 'LinkedIn',
  github: 'GitHub',
  portfolio: 'Portfolio',
  stackoverflow: 'Stack Overflow',
  twitter: 'X',
  blog: 'Blog',
  dribbble: 'Dribbble',
  behance: 'Behance',
  medium: 'Medium',
  youtube: 'YouTube',
  video: 'Video resume',
};

const LINK_ICON: Partial<Record<ResumeLinkKind, string>> = {
  linkedin: ICONS.linkedin,
  github: ICONS.github,
  portfolio: ICONS.globe,
  blog: ICONS.pen,
  medium: ICONS.pen,
  youtube: ICONS.play,
  video: ICONS.play,
  stackoverflow: ICONS.code,
  dribbble: ICONS.palette,
  behance: ICONS.palette,
};

const PATENT_STATUS: Record<string, string> = {
  FILED: 'Filed',
  PUBLISHED: 'Published',
  GRANTED: 'Granted',
};

export interface ResumeContactItem {
  icon: string;
  text: string;
  url?: string;
  /** What it is, for templates that label rather than draw icons */
  name: string;
  /** email, phone, location, email2, phone2, pronouns or a link's kind */
  kind: string;
}

// ── The content, formatted ─────────────────────────────────────────────

export function presentResumeData(data: ResumeData, format: DateFormat = 'MMM_YYYY') {
  const date = (v: string | undefined | null) => displayDate(v, format);
  const range = (start?: string, end?: string, current?: boolean) =>
    dateRange(start, end, current, format);

  const links = (data.links ?? []).map((l) => ({
    kind: l.kind,
    url: l.url,
    name: LINK_NAME[l.kind],
    label: linkLabel(l.url) ?? l.url,
    icon: LINK_ICON[l.kind] ?? ICONS.link,
  }));

  // Every contact detail the profile has, in the order a resume lists them;
  // the design leaves off what the candidate turned off (the second email
  // and phone and the pronouns are off unless turned on)
  const contact: ResumeContactItem[] = [];
  if (data.email) {
    contact.push({
      icon: ICONS.mail,
      text: data.email,
      url: `mailto:${data.email}`,
      name: 'Email',
      kind: 'email',
    });
  }
  if (data.altEmail) {
    contact.push({
      icon: ICONS.mail,
      text: data.altEmail,
      url: `mailto:${data.altEmail}`,
      name: 'Email',
      kind: 'email2',
    });
  }
  if (data.phone) {
    contact.push({ icon: ICONS.phone, text: data.phone, name: 'Phone', kind: 'phone' });
  }
  if (data.altPhone) {
    contact.push({ icon: ICONS.phone, text: data.altPhone, name: 'Phone', kind: 'phone2' });
  }
  if (data.location) {
    contact.push({ icon: ICONS.pin, text: data.location, name: 'Location', kind: 'location' });
  }
  if (data.pronouns) {
    contact.push({ icon: ICONS.user, text: data.pronouns, name: 'Pronouns', kind: 'pronouns' });
  }

  const nameWords = data.fullName.split(/\s+/).filter(Boolean);
  const initials =
    (nameWords[0]?.[0] ?? '') +
    (nameWords.length > 1 ? (nameWords[nameWords.length - 1][0] ?? '') : '');

  const years = data.experienceYears;
  const experienceText =
    years && years >= 1 ? `${Math.floor(years)}+ years of experience` : undefined;

  const levelled = new Set((data.skillLevels ?? []).map((s) => s.skill.toLowerCase()));
  const skillLevels = (data.skillLevels ?? []).map((s) => {
    const l = level(s.level);
    return {
      key: entryKey('skills', s.skill),
      name: s.skill,
      levelLabel: l.label,
      pct: l.pct,
      dots: l.dots,
      years: s.years ? `${s.years} yr${s.years === 1 ? '' : 's'}` : undefined,
    };
  });
  // The plain list: every skill once, levelled ones included
  const allSkills = [
    ...(data.skills ?? []),
    ...(data.skillLevels ?? [])
      .map((s) => s.skill)
      .filter((s) => !(data.skills ?? []).some((x) => x.toLowerCase() === s.toLowerCase())),
  ];
  const skillTags = (data.skills ?? []).filter((s) => !levelled.has(s.toLowerCase()));
  // Skills by level ("Expert: Java · Advanced: Go, Kafka"), then the rest
  const LEVEL_ORDER = ['Expert', 'Advanced', 'Intermediate', 'Beginner'];
  const byLevel = new Map<string, string[]>();
  for (const s of skillLevels) {
    const key = s.levelLabel ?? 'Other';
    byLevel.set(key, [...(byLevel.get(key) ?? []), s.name]);
  }
  const skillGroups = [...byLevel.entries()]
    .sort(([a], [b]) => (LEVEL_ORDER.indexOf(a) + 1 || 99) - (LEVEL_ORDER.indexOf(b) + 1 || 99))
    .map(([label, names]) => ({ label, skills: names.join(', ') }));
  if (skillTags.length) {
    skillGroups.push({
      label: skillGroups.length ? 'Also' : 'Skills',
      skills: skillTags.join(', '),
    });
  }

  const itSkills = (data.itSkills ?? []).map((s) => {
    const l = level(s.level);
    return {
      key: entryKey('itSkills', s.technology),
      name: s.technology,
      version: s.version,
      /** Years and when last used, without the version (for a table with its own column) */
      experience: joinParts(
        s.years && `${s.years} yr${s.years === 1 ? '' : 's'}`,
        s.lastUsed && `last used ${date(s.lastUsed)}`
      ),
      meta: joinParts(
        s.version && `v${s.version.replace(/^v/i, '')}`,
        s.years && `${s.years} yr${s.years === 1 ? '' : 's'}`,
        s.lastUsed && `last used ${date(s.lastUsed)}`
      ),
      levelLabel: l.label,
      pct: l.pct,
      dots: l.dots,
    };
  });

  const languages = (data.languages ?? []).map((lang) => {
    const l = level(lang.proficiency);
    return {
      key: entryKey('languages', lang.language),
      language: lang.language,
      levelLabel: l.label,
      pct: l.pct,
      dots: l.dots,
      abilities: lang.abilities,
      // Kept for templates written before the levels had bars
      proficiency: l.label ?? '',
    };
  });

  const interests = data.interests ?? [];
  const hobbies = data.hobbies ?? [];
  const interestsAndHobbies = [
    ...interests,
    ...hobbies.filter((h) => !interests.some((i) => i.toLowerCase() === h.toLowerCase())),
  ];

  const view = {
    fullName: data.fullName,
    initials: initials.toUpperCase(),
    headline: data.headline,
    summary: tidy(data.summary),
    email: data.email,
    phone: data.phone,
    location: data.location,
    experienceText,
    contact,
    links,
    /** Contact details and links together, for templates with one contact block */
    contactAll: [
      ...contact,
      ...links.map((l) => ({
        icon: l.icon,
        text: l.label,
        url: l.url,
        name: l.name,
        kind: l.kind as string,
      })),
    ],
    // Older names, for anything that still reads them
    linkedin: data.linkedin,
    github: data.github,
    portfolio: data.portfolio,
    linkedinLabel: linkLabel(data.linkedin),
    githubLabel: linkLabel(data.github),
    portfolioLabel: linkLabel(data.portfolio),

    experience: (data.experience ?? []).map((e) => ({
      key: entryKey('experience', e.title, e.company, e.startDate),
      title: e.title,
      company: e.company,
      location: e.location,
      employmentType: e.employmentType,
      dates: range(e.startDate, e.endDate, e.current),
      startDate: date(e.startDate),
      endDate: e.current ? 'Present' : date(e.endDate),
      current: e.current === true,
      meta: joinParts(
        e.employmentType,
        e.industry,
        e.department,
        e.teamSize && `Team of ${e.teamSize}`,
        e.reportingTo && `Reporting to ${e.reportingTo}`
      ),
      description: tidy(e.description) ?? '',
      highlights: e.highlights?.length ? e.highlights : undefined,
      /** For grouping roles at one employer */
      rawStart: e.startDate,
      rawEnd: e.current ? undefined : e.endDate,
    })),

    education: (data.education ?? []).map((e) => ({
      key: entryKey('education', e.degree, e.institution, e.year),
      degree: e.degree,
      school: e.school === true,
      rank: e.rank ?? (e.school ? 1.5 : 3),
      field: [e.field, e.specialization].filter(Boolean).join(', ') || undefined,
      institution: e.institution,
      dates: range(e.startDate, e.year),
      year: date(e.year),
      grade: e.grade,
      meta: joinParts(e.courseType, e.board && `Board: ${e.board}`),
      description: tidy(e.description),
      activities: tidy(e.activities),
    })),

    skills: allSkills,
    skillTags,
    skillLevels,
    skillGroups,
    itSkills,

    certifications: (data.certifications ?? []).map((c) => ({
      key: entryKey('certifications', c.name, c.issuer),
      name: c.name,
      issuer: c.issuer,
      date: date(c.date),
      dates: joinParts(
        c.date && `Issued ${date(c.date)}`,
        c.doesNotExpire ? 'No expiry' : c.expiryDate && `Valid till ${date(c.expiryDate)}`
      ),
      credentialId: c.credentialId,
      url: c.url,
      urlLabel: linkLabel(c.url),
    })),

    projects: (data.projects ?? []).map((p) => ({
      key: entryKey('projects', p.name, p.startDate),
      name: p.name,
      role: p.role,
      client: p.client,
      dates: range(p.startDate, p.endDate, p.current),
      meta: joinParts(
        p.role,
        p.client && `Client: ${p.client}`,
        p.teamSize && `Team of ${p.teamSize}`
      ),
      technologies: p.technologies?.length ? p.technologies : undefined,
      stack: p.technologies?.length ? p.technologies.join(', ') : undefined,
      url: p.url,
      urlLabel: linkLabel(p.url),
      description: tidy(p.description),
    })),

    publications: (data.publications ?? []).map((p) => ({
      key: entryKey('publications', p.title),
      title: p.title,
      meta: joinParts(p.publisher, p.date && date(p.date)),
      authors: p.authors,
      url: p.url,
      urlLabel: linkLabel(p.url),
      description: tidy(p.description),
    })),

    patents: (data.patents ?? []).map((p) => {
      const status = p.status ? (PATENT_STATUS[p.status.toUpperCase()] ?? p.status) : undefined;
      return {
        key: entryKey('patents', p.title, p.number),
        title: p.title,
        meta: joinParts(
          status,
          p.number && `No. ${p.number}`,
          p.office,
          p.issueDate ? date(p.issueDate) : p.filingDate && `filed ${date(p.filingDate)}`
        ),
        inventors: p.inventors,
        url: p.url,
        urlLabel: linkLabel(p.url),
        description: tidy(p.description),
      };
    }),

    awards: (data.awards ?? []).map((a) => ({
      key: entryKey('awards', a.title, a.issuer),
      title: a.title,
      issuer: a.issuer,
      date: date(a.date),
      description: tidy(a.description),
    })),

    volunteering: (data.volunteering ?? []).map((v) => ({
      key: entryKey('volunteering', v.role, v.organization),
      role: v.role,
      organization: v.organization,
      cause: v.cause,
      dates: range(v.startDate, v.endDate, v.current),
      description: tidy(v.description),
    })),

    memberships: (data.memberships ?? []).map((m) => ({
      key: entryKey('memberships', m.organization, m.role),
      organization: m.organization,
      role: m.role,
      dates: range(m.startDate, m.endDate),
      membershipId: m.membershipId,
      description: tidy(m.description),
    })),

    courses: (data.courses ?? []).map((c) => ({
      key: entryKey('courses', c.name, c.provider),
      name: c.name,
      meta: joinParts(c.provider, c.date && date(c.date), c.associatedWith),
      url: c.url,
      urlLabel: linkLabel(c.url),
    })),

    testScores: (data.testScores ?? []).map((t) => ({
      key: entryKey('testScores', t.name),
      name: t.name,
      score: t.score,
      date: joinParts(date(t.date), t.associatedWith),
      description: tidy(t.description),
    })),

    languages,
    interests,
    hobbies,
    interestsAndHobbies: interestsAndHobbies.map((name) => ({
      key: entryKey('interests', name),
      name,
    })),
    availability: data.availability ?? ([] as ResumeFact[]),
    personal: data.personal ?? ([] as ResumeFact[]),
  };

  return {
    ...view,
    /** Anything for the short sections at the end (templates lay these out in a grid) */
    hasMore:
      view.courses.length +
        view.testScores.length +
        view.memberships.length +
        view.volunteering.length >
      0,
    hasSkills: view.skills.length + view.itSkills.length > 0,
  };
}

export type ResumeView = ReturnType<typeof presentResumeData>;

// ── The design applied ────────────────────────────────────────────────

/** The standard order (RESUME_SECTION_IDS) */
const STANDARD_ORDER: ResumeSectionId[] = [...RESUME_SECTION_IDS];

/**
 * Whether the resume belongs to someone starting out: no roles; or the
 * stage the candidate chose (27 Nov 2026: the checkup read the stage and the
 * layout the jobs, and could disagree); or, with no stage chosen, internships
 * only and under a year.
 */
export function isFresher(data: ResumeData): boolean {
  const roles = data.experience ?? [];
  if (!roles.length) return true;
  if (data.careerStage) return data.careerStage === 'FRESHER';
  return internshipsOnly(roles) && !(data.experienceYears && data.experienceYears >= 1);
}

/**
 * `ids` with every section of `base` they lack, each placed after all the
 * sections that come before it in `base` (so a section the profile gains
 * later lands where the template has it, without splitting the candidate's
 * own order).
 */
export function mergeOrder(ids: readonly string[], base: readonly string[]): string[] {
  const out = ids.filter((id, i) => base.includes(id) && ids.indexOf(id) === i);
  base.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = 0;
    for (let j = 0; j < i; j++) at = Math.max(at, out.indexOf(base[j]) + 1);
    out.splice(at, 0, id);
  });
  return out;
}

/**
 * The order a template gives this resume before the candidate moves
 * anything: the template's own order, with education and projects ahead of
 * experience for someone starting out.
 */
export function defaultSectionOrder(
  template: ResumeTemplateConfig,
  data: ResumeData
): ResumeSectionId[] {
  let order = mergeOrder(template.order ?? [], STANDARD_ORDER) as ResumeSectionId[];
  const educationFirst =
    (template.order ?? []).indexOf('education') !== -1 &&
    (template.order ?? []).indexOf('education') < (template.order ?? []).indexOf('experience');
  if (isFresher(data) && !educationFirst) {
    const lead: ResumeSectionId[] = ['education', 'projects'];
    order = order.filter((id) => !lead.includes(id));
    const at = order.indexOf('experience');
    order.splice(at === -1 ? 1 : at, 0, ...lead);
  }
  return order;
}

/** The order the candidate's design gives (the default where they moved nothing). */
export function sectionOrder(
  template: ResumeTemplateConfig,
  data: ResumeData,
  design: ResumeDesignSettings
): ResumeSectionId[] {
  const base = defaultSectionOrder(template, data);
  return design.sections.order.length
    ? (mergeOrder(design.sections.order, base) as ResumeSectionId[])
    : base;
}

export interface RenderContext {
  /** The live preview (fonts from the site) or the PDF (fonts embedded) */
  mode: 'preview' | 'pdf';
  /** The profile photo as a data: URI, when the design shows it */
  photo?: string | null;
  /** A Premium design shown to a candidate without Premium: marked, never printable */
  locked?: boolean;
  /** The day the resume is made, for the declaration */
  now?: Date;
}

const DECLARATION =
  'I hereby declare that the information furnished above is true and correct to the best of my knowledge and belief.';

/** "25 Nov 2026", India time */
function dayInIndia(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

/**
 * A section's heading unless the candidate renames it: the template's own,
 * else "Career Objective" for someone starting out and "Internships" when
 * every role is one, else the standard heading.
 */
export function standardTitle(
  template: ResumeTemplateConfig,
  id: ResumeSectionId,
  who: { fresher: boolean; internshipsOnly: boolean }
): string {
  return (
    template.titles?.[id] ??
    (id === 'summary' && who.fresher
      ? 'Career Objective'
      : id === 'experience' && who.internshipsOnly
        ? 'Internships'
        : DEFAULT_SECTION_TITLES[id])
  );
}

/** Whether every role on the resume is an internship. */
export function internshipsOnly(roles: Array<{ title: string; employmentType?: string }>): boolean {
  return roles.length > 0 && roles.every((r) => isInternshipEntry(r));
}

/** The contact details (not links): the first rows of a contact block */
const BASIC_CONTACT = ['email', 'email2', 'phone', 'phone2', 'location', 'pronouns'];

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

type Present = ReturnType<typeof presentResumeData>;
type Experience = Present['experience'][number];

/**
 * A long text shortened for the "brief" detail level: its first lines when
 * it is a list of lines, else its first sentences (a sentence ends at . ! or
 * ? before a capital, so "Rs. 5 Cr" stays whole).
 */
export function shorten(text: string | undefined, sentences: number): string | undefined {
  if (!text) return text;
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 1) return lines.slice(0, sentences + 1).join('\n');
  const parts = text.split(/(?<=[.!?])\s+(?=[A-Z])/);
  return parts.slice(0, sentences).join(' ').trim();
}

/**
 * What a one-page fit leaves out or shortens at each step (design.detail
 * onepage, design.fit). Steps 1-3 tighten the spacing only
 * (resume-styles.ts renderedDesign); from 4 the content gives, least read
 * first and a little at a time (so the page ends up full, not half empty):
 * interests, older roles on a line, the short sections at the end, less
 * detail, the ends of long lists, then whole sections. Every step keeps all
 * the earlier ones, so each is at most as long as the one before (the
 * builder searches the steps by measuring). Someone starting out keeps their
 * education, projects and test scores longest.
 */
export interface FitRules {
  detail: Exclude<DetailLevel, 'onepage'>;
  /** Sections left out */
  drop: ResumeSectionId[];
  /** How many of each list stay (the most recent or the first ones; education the highest) */
  roles?: number;
  points?: number;
  projects?: number;
  certifications?: number;
  awards?: number;
  publications?: number;
  patents?: number;
  skills?: number;
  itSkills?: number;
  languages?: number;
  education?: number;
  /** The summary cut to this many sentences */
  summary?: number;
}

export function onePageRules(step: number, fresher: boolean): FitRules {
  const r: FitRules = { detail: 'full', drop: [] };
  const at = (n: number, change: (r: FitRules) => void) => {
    if (step >= n) change(r);
  };
  at(4, (x) => x.drop.push('interests'));
  at(5, (x) => (x.detail = 'focused'));
  at(6, (x) => x.drop.push('courses', 'memberships', ...(fresher ? [] : ['testScores' as const])));
  at(7, (x) => x.drop.push('volunteering', 'personal'));
  at(8, (x) => (x.detail = 'brief'));
  at(9, (x) => {
    x.drop.push('declaration');
    Object.assign(x, { publications: 3, patents: 2, languages: 3 });
  });
  at(10, (x) => Object.assign(x, { certifications: 4, awards: 3, projects: fresher ? 4 : 3 }));
  at(11, (x) => {
    x.drop.push('availability');
    x.summary = 3;
  });
  at(12, (x) => Object.assign(x, { roles: 5, itSkills: 8 }));
  at(13, (x) => Object.assign(x, { points: 2, summary: 2, skills: 20 }));
  at(14, (x) =>
    Object.assign(x, {
      certifications: 2,
      awards: 2,
      projects: fresher ? 3 : 2,
      publications: 2,
      patents: 1,
    })
  );
  at(15, (x) => Object.assign(x, { roles: 4, itSkills: 5, education: fresher ? 4 : 3 }));
  at(16, (x) => {
    x.drop.push('publications', 'patents', ...(fresher ? ['testScores' as const] : []));
    Object.assign(x, { languages: 2, summary: 1 });
  });
  at(17, (x) => Object.assign(x, { roles: 3, projects: fresher ? 2 : 1, skills: 15 }));
  at(18, (x) => {
    x.drop.push('itSkills');
    Object.assign(x, { certifications: 1, awards: 1 });
  });
  at(19, (x) => Object.assign(x, { education: fresher ? 3 : 2, roles: 2 }));
  at(20, (x) => {
    x.drop.push('certifications', 'awards');
    Object.assign(x, { points: 1, skills: 12 });
  });
  return r;
}

/** The highest `n` qualifications, in the order they were (newest first). */
function highestEducation<T extends { rank: number }>(list: T[], n: number | undefined): T[] {
  if (n === undefined || list.length <= n) return list;
  const keep = new Set(
    list
      .map((e, i) => ({ e, i }))
      .sort((a, b) => b.e.rank - a.e.rank || a.i - b.i)
      .slice(0, n)
      .map((x) => x.e)
  );
  return list.filter((e) => keep.has(e));
}

const cap = <T>(list: T[], n: number | undefined): T[] =>
  n === undefined ? list : list.slice(0, n);

/** How many roles and projects keep their detail at each level (full: all). */
const DETAIL_KEEP: Record<'focused' | 'brief', { roles: number; projects: number }> = {
  focused: { roles: 3, projects: 4 },
  brief: { roles: 2, projects: 2 },
};

/**
 * The entries as the detail level prints them (`design.detail`, chosen in
 * the builder): roles past the most recent few as title, employer and dates
 * (`condensed`), school results on a line or left off, project write-ups
 * for the first few, and (brief) the shorter lists without descriptions.
 * Nothing is reordered; hidden entries are already gone.
 */
export function condense<
  V extends {
    experience: Experience[];
    education: Present['education'];
    projects: Present['projects'];
    certifications: Present['certifications'];
    awards: Present['awards'];
    publications: Present['publications'];
    patents: Present['patents'];
    volunteering: Present['volunteering'];
    memberships: Present['memberships'];
    testScores: Present['testScores'];
  },
>(v: V, detail: DetailLevel, fresher: boolean): V {
  if (detail === 'full' || detail === 'onepage') return v;
  const keep = DETAIL_KEEP[detail];
  const brief = detail === 'brief';
  const hasDegree = v.education.some((e) => !e.school);
  const noText = <T extends { description?: string }>(list: T[]): T[] =>
    brief ? list.map((x) => ({ ...x, description: undefined })) : list;
  return {
    ...v,
    experience: v.experience.map((r, i) =>
      i >= keep.roles
        ? { ...r, meta: '', description: '', highlights: undefined, condensed: true }
        : brief
          ? {
              ...r,
              description: shorten(r.description, r.highlights?.length ? 1 : 2) ?? '',
              highlights: r.highlights?.slice(0, 3),
            }
          : r
    ),
    // School results: on a line each; with a degree, left off in brief
    // (someone starting out keeps them: recruiters ask for their marks)
    education: v.education
      .filter((e) => !(brief && e.school && hasDegree && !fresher))
      .map((e) =>
        e.school
          ? { ...e, meta: '', description: undefined, activities: undefined, condensed: true }
          : brief
            ? { ...e, description: shorten(e.description, 1), activities: undefined }
            : e
      ),
    projects: v.projects.map((p, i) =>
      i >= keep.projects
        ? { ...p, description: undefined, condensed: true }
        : brief
          ? { ...p, description: shorten(p.description, 2) }
          : p
    ),
    certifications: brief
      ? v.certifications.map((c) => ({ ...c, credentialId: undefined }))
      : v.certifications,
    awards: noText(v.awards),
    publications: noText(v.publications),
    patents: noText(v.patents),
    volunteering: noText(v.volunteering),
    memberships: noText(v.memberships),
    testScores: noText(v.testScores),
  };
}

/**
 * Roles in a row at one employer, as one block with the roles inside
 * (promotions read as a career, not as separate jobs).
 */
function groupRoles(roles: Experience[], format: DateFormat) {
  const groups: Array<{ company: string; location?: string; dates: string; roles: Experience[] }> =
    [];
  for (const role of roles) {
    const last = groups[groups.length - 1];
    const same =
      last &&
      role.company &&
      last.company.trim().toLowerCase() === role.company.trim().toLowerCase();
    if (same) {
      last.roles.push(role);
    } else {
      groups.push({
        company: role.company,
        location: role.location,
        dates: role.dates,
        roles: [role],
      });
    }
  }
  return groups.map((g) => {
    if (g.roles.length < 2) return { ...g, multi: false };
    const newest = g.roles[0];
    const oldest = g.roles[g.roles.length - 1];
    return {
      ...g,
      multi: true,
      location: g.roles.find((r) => r.location)?.location,
      dates: dateRange(oldest.rawStart, newest.rawEnd, newest.current, format),
    };
  });
}

/**
 * Everything a template prints for this resume and design: the content
 * (presentResumeData) with the design applied. `ResumeData` holds every
 * optional part (availability, personal details); the design decides what
 * shows.
 */
export function buildResumeView(
  data: ResumeData,
  design: ResumeDesignSettings,
  ctx: RenderContext
) {
  const template = getResumeTemplate(design.templateId);
  const base = presentResumeData(data, design.dateFormat);
  const hidden = new Set(design.hiddenItems);
  const keep = <T extends { key: string }>(list: T[]) => list.filter((x) => !hidden.has(x.key));

  // Contact details the candidate chose to show (the full postal address,
  // when turned on, in the location's place)
  const linkStyle = design.linkStyle;
  const shows: Record<string, boolean> = {
    email: design.contact.email,
    email2: design.contact.altEmail,
    phone: design.contact.phone,
    phone2: design.contact.altPhone,
    location: design.contact.location,
    pronouns: design.contact.pronouns,
  };
  const contact: ResumeContactItem[] = [
    ...base.contact
      .filter((c) => shows[c.kind] === true)
      .map((c) =>
        c.kind === 'location' && design.contact.address && data.address
          ? { ...c, text: data.address, name: 'Address' }
          : c
      ),
    ...base.links
      .filter((l) => !design.contact.hiddenLinks.includes(l.kind))
      .map((l) => ({
        icon: l.icon,
        text: linkStyle === 'label' ? l.name : l.label,
        url: l.url,
        name: l.name,
        kind: l.kind as string,
      })),
  ];

  const skillStyle = design.skillStyle === 'auto' ? template.skillStyle : design.skillStyle;
  const fresher = isFresher(data);
  // One page: the ladder's step decides the detail, what's left out and the caps
  const onePage = design.detail === 'onepage';
  const rules: FitRules = onePage
    ? onePageRules(design.fit, fresher)
    : { detail: design.detail as FitRules['detail'], drop: [] };
  // The entries left after the candidate's hidden ones, at the detail level chosen
  const condensed = condense(
    {
      experience: keep(base.experience),
      education: keep(base.education),
      projects: keep(base.projects),
      certifications: keep(base.certifications),
      awards: keep(base.awards),
      publications: keep(base.publications),
      patents: keep(base.patents),
      volunteering: keep(base.volunteering),
      memberships: keep(base.memberships),
      testScores: keep(base.testScores),
    },
    rules.detail,
    fresher
  );
  const entries = {
    ...condensed,
    experience: cap(condensed.experience, rules.roles).map((r) =>
      rules.points !== undefined && r.highlights && r.highlights.length > rules.points
        ? { ...r, highlights: r.highlights.slice(0, rules.points) }
        : r
    ),
    education: highestEducation(condensed.education, rules.education),
    projects: cap(condensed.projects, rules.projects),
    certifications: cap(condensed.certifications, rules.certifications),
    awards: cap(condensed.awards, rules.awards),
    publications: cap(condensed.publications, rules.publications),
    patents: cap(condensed.patents, rules.patents),
  };
  const experience = entries.experience;
  const onlyInternships = internshipsOnly(experience);

  // Skills: the levelled ones first, then the rest (a one-page fit keeps the first ones)
  const skillTagsAll = base.skillTags.filter((s) => !hidden.has(entryKey('skills', s)));
  const skillLevels = cap(keep(base.skillLevels), rules.skills);
  const skillTags = cap(
    base.skillTags.filter((s) => !hidden.has(entryKey('skills', s))),
    rules.skills === undefined ? undefined : Math.max(0, rules.skills - skillLevels.length)
  );
  const skillTagItems = skillTags.map((name) => ({ key: entryKey('skills', name), name }));
  const LEVEL_ORDER = ['Expert', 'Advanced', 'Intermediate', 'Beginner'];
  const byLevel = new Map<string, string[]>();
  for (const s of skillLevels) {
    const k = s.levelLabel ?? 'Other';
    byLevel.set(k, [...(byLevel.get(k) ?? []), s.name]);
  }
  const skillGroups = [...byLevel.entries()]
    .sort(([a], [b]) => (LEVEL_ORDER.indexOf(a) + 1 || 99) - (LEVEL_ORDER.indexOf(b) + 1 || 99))
    .map(([label, names]) => ({ label, skills: names.join(', ') }));
  if (skillTags.length) {
    skillGroups.push({
      label: skillGroups.length ? 'Also' : 'Skills',
      skills: skillTags.join(', '),
    });
  }
  const allSkillNames = [...skillLevels.map((s) => s.name), ...skillTags];

  const fullSummary = design.summary ?? base.summary;
  const summary =
    rules.summary !== undefined && fullSummary
      ? shorten(tidy(fullSummary), rules.summary)
      : fullSummary;
  const itSkills = cap(keep(base.itSkills), rules.itSkills);
  const languages = cap(keep(base.languages), rules.languages);
  // The career break goes with the availability, when the candidate turns it on
  const availability = [
    ...(design.include.availability ? base.availability : []),
    ...(design.include.careerBreak && data.careerBreak
      ? [{ label: 'Career break', value: data.careerBreak }]
      : []),
  ];
  const personal = design.include.personal ? base.personal : [];
  const now = ctx.now ?? new Date();
  // The declaration names the city only when the resume shows the location
  const city = design.contact.location
    ? (data.location ?? '').split(',')[0]?.trim() || undefined
    : undefined;

  // Each section's content (empty ones are left out below)
  const content: Record<ResumeSectionId, Record<string, unknown> | null> = {
    summary: summary ? { text: tidy(summary) } : null,
    experience: experience.length
      ? { items: experience, groups: groupRoles(experience, design.dateFormat) }
      : null,
    projects: entries.projects.length ? { items: entries.projects } : null,
    education: entries.education.length ? { items: entries.education } : null,
    skills: allSkillNames.length
      ? {
          style: skillStyle,
          levels: skillLevels,
          tags: skillTagItems,
          groups: skillGroups,
          list: allSkillNames.join(', '),
          names: allSkillNames,
          isText: skillStyle === 'text',
          isTags: skillStyle === 'tags',
          isBars: skillStyle === 'bars',
          isDots: skillStyle === 'dots',
          hasLevels: skillLevels.length > 0,
        }
      : null,
    itSkills: itSkills.length ? { items: itSkills } : null,
    certifications: entries.certifications.length ? { items: entries.certifications } : null,
    awards: entries.awards.length ? { items: entries.awards } : null,
    publications: entries.publications.length ? { items: entries.publications } : null,
    patents: entries.patents.length ? { items: entries.patents } : null,
    volunteering: entries.volunteering.length ? { items: entries.volunteering } : null,
    courses: keep(base.courses).length ? { items: keep(base.courses) } : null,
    memberships: entries.memberships.length ? { items: entries.memberships } : null,
    testScores: entries.testScores.length ? { items: entries.testScores } : null,
    languages: languages.length
      ? {
          items: languages,
          style: skillStyle,
          isBars: skillStyle === 'bars',
          isDots: skillStyle === 'dots',
          list: languages
            .map((l) => (l.levelLabel ? `${l.language} (${l.levelLabel})` : l.language))
            .join(', '),
        }
      : null,
    interests: keep(base.interestsAndHobbies).length
      ? {
          items: keep(base.interestsAndHobbies),
          list: keep(base.interestsAndHobbies)
            .map((i) => i.name)
            .join(', '),
        }
      : null,
    availability: availability.length ? { items: availability } : null,
    personal: personal.length ? { items: personal } : null,
    declaration: design.include.declaration
      ? {
          text: DECLARATION,
          place: design.declarationPlace ?? city,
          date: dayInIndia(now),
          name: data.fullName,
        }
      : null,
  };

  const order = sectionOrder(template, data, design);
  const hiddenSections = new Set(design.sections.hidden);
  const fitDrops = new Set(rules.drop);
  const sideByDefault = new Set(template.layout === 'sidebar' ? (template.sideSections ?? []) : []);
  const columnOf = (id: ResumeSectionId): Column => {
    if (template.layout !== 'sidebar') return 'main';
    const chosen = MOVABLE_SECTIONS.includes(id) ? design.sections.placement[id] : undefined;
    return chosen ?? (sideByDefault.has(id) ? 'side' : 'main');
  };
  const titleOf = (id: ResumeSectionId): string =>
    design.sections.titles[id] ??
    standardTitle(template, id, { fresher, internshipsOnly: onlyInternships });

  const sections = order
    .filter((id) => content[id] && !hiddenSections.has(id) && !fitDrops.has(id))
    .map((id) => ({
      id,
      title: titleOf(id),
      partial: `rs-s-${id}`,
      column: columnOf(id),
      ...content[id],
    }));

  const showPhoto =
    template.photo && (design.photo.show ?? template.photoDefault) && Boolean(ctx.photo);
  const sidebarSide =
    template.layout === 'sidebar'
      ? design.sidebar === 'auto'
        ? (template.sidebar ?? 'left')
        : design.sidebar
      : undefined;

  // At a glance (the templates that show a strip): what a recruiter reads
  // first, only from what the resume shows (a hidden section stays hidden)
  const shown = (id: ResumeSectionId) => sections.some((x) => x.id === id);
  const experienceText = shown('experience') ? base.experienceText : undefined;
  const current = shown('experience')
    ? (experience.find((r) => r.current) ?? experience[0])
    : undefined;
  const topEducation = shown('education') ? entries.education[0] : undefined;
  const notice = shown('availability')
    ? availability.find((f) => f.label === 'Notice period')
    : undefined;
  const glance = [
    experienceText && {
      label: 'Experience',
      value: experienceText.replace(/ of experience$/, ''),
    },
    current && { label: current.current ? 'Current role' : 'Latest role', value: current.title },
    topEducation && { label: 'Education', value: topEducation.degree },
    notice && { label: 'Notice period', value: notice.value },
  ].filter((x): x is { label: string; value: string } => Boolean(x && x.value));

  return {
    template: { id: template.id, name: template.name, layout: template.layout },
    meta: { title: `${data.fullName} — Resume` },
    locked: ctx.locked === true,
    person: {
      name: data.fullName,
      initials: base.initials,
      headline: design.headline ?? base.headline,
      experienceText,
      location: data.location,
      photo: showPhoto ? ctx.photo : null,
    },
    contact,
    hasContact: contact.length > 0,
    /** Email, phone and location; and the links (templates that set links apart) */
    contactBasic: contact.filter((c) => BASIC_CONTACT.includes(c.kind)),
    contactLinks: contact.filter((c) => !BASIC_CONTACT.includes(c.kind)),
    /**
     * The contact details in rows of at most three (the details, then the
     * links), for templates that separate items with a mark: a row never
     * wraps, so a mark never starts a line.
     */
    contactRows: [
      ...chunk(
        contact.filter((c) => BASIC_CONTACT.includes(c.kind)),
        3
      ),
      ...chunk(
        contact.filter((c) => !BASIC_CONTACT.includes(c.kind)),
        3
      ),
    ].filter((row) => row.length > 0),
    design: {
      skillStyle,
      icons: design.icons ?? template.icons,
      linkStyle,
      sidebar: sidebarSide,
      photoShape: design.photo.shape,
      hasPhoto: showPhoto,
      density: design.density,
    },
    sections: {
      all: sections,
      main: sections.filter((s) => s.column === 'main'),
      side: sections.filter((s) => s.column === 'side'),
    },
    glance: glance.slice(0, 4),
    /** A one-page fit: its step and what it changed, for the builder to say */
    fit: onePage
      ? {
          step: design.fit,
          notes: fitNotes({
            step: design.fit,
            rules,
            before: {
              roles: keep(base.experience),
              education: keep(base.education),
              projects: keep(base.projects),
              certifications: keep(base.certifications),
              awards: keep(base.awards),
              skills: keep(base.skillLevels).length + skillTagsAll.length,
              itSkills: keep(base.itSkills).length,
              languages: keep(base.languages).length,
              publications: keep(base.publications).length,
              patents: keep(base.patents).length,
            },
            after: entries,
            dropped: order.filter(
              (id) => content[id] && !hiddenSections.has(id) && fitDrops.has(id)
            ),
            titleOf,
            summaryShortened: Boolean(fullSummary && summary !== tidy(fullSummary)),
            shown: {
              skills: skillLevels.length + skillTags.length,
              itSkills: itSkills.length,
              languages: languages.length,
            },
          }),
        }
      : null,
  };
}

/** "Earlier roles on one line", "Left out: Interests, Courses": what a one-page fit changed. */
function fitNotes(f: {
  step: number;
  rules: FitRules;
  before: {
    roles: Experience[];
    education: Present['education'];
    projects: Present['projects'];
    certifications: Present['certifications'];
    awards: Present['awards'];
    skills: number;
    itSkills: number;
    languages: number;
    publications: number;
    patents: number;
  };
  after: {
    experience: Array<Experience & { condensed?: boolean }>;
    education: Array<Present['education'][number] & { condensed?: boolean }>;
    projects: Array<Present['projects'][number] & { condensed?: boolean }>;
    certifications: unknown[];
    awards: unknown[];
    publications: unknown[];
    patents: unknown[];
  };
  dropped: ResumeSectionId[];
  titleOf: (id: ResumeSectionId) => string;
  summaryShortened: boolean;
  shown: { skills: number; itSkills: number; languages: number };
}): string[] {
  const notes: string[] = [];
  if (f.step >= 3) notes.push('Tighter spacing and smaller text');
  else if (f.step >= 1) {
    notes.push(f.step >= 2 ? 'Compact spacing and smaller text' : 'Compact spacing');
  }
  const leftRoles = f.before.roles.length - f.after.experience.length;
  if (f.after.experience.some((r) => r.condensed)) notes.push('Earlier roles on one line');
  if (leftRoles > 0) {
    notes.push(
      leftRoles === 1 ? 'Your oldest role left out' : `${leftRoles} oldest roles left out`
    );
  }
  if (
    f.rules.points !== undefined &&
    f.before.roles.some((r) => (r.highlights?.length ?? 0) > f.rules.points!)
  ) {
    notes.push(`Up to ${f.rules.points} points per role`);
  } else if (
    f.rules.detail === 'brief' &&
    f.before.roles.some((r) => (r.highlights?.length ?? 0) > 3)
  ) {
    notes.push('Up to 3 points per role');
  }
  const schools = f.before.education.filter((e) => e.school).length;
  const schoolsLeft = f.after.education.filter((e) => e.school).length;
  if (schools && schoolsLeft < schools) notes.push('Class 10 and 12 left out');
  else if (f.after.education.some((e) => e.school && e.condensed)) {
    notes.push('Class 10 and 12 on a line each');
  }
  if (
    f.rules.detail !== 'full' &&
    (f.before.projects.some((p) => p.description) || f.before.roles.some((r) => r.description))
  ) {
    notes.push(f.rules.detail === 'brief' ? 'Descriptions shortened' : 'Older write-ups left out');
  }
  if (f.summaryShortened) notes.push('Summary shortened');
  const fewer = [
    ['education', f.before.education.length - f.after.education.length],
    ['projects', f.before.projects.length - f.after.projects.length],
    ['certifications', f.before.certifications.length - f.after.certifications.length],
    ['awards', f.before.awards.length - f.after.awards.length],
    ['publications', f.before.publications - f.after.publications.length],
    ['patents', f.before.patents - f.after.patents.length],
    ['skills', f.before.skills - f.shown.skills],
    ['itSkills', f.before.itSkills - f.shown.itSkills],
    ['languages', f.before.languages - f.shown.languages],
  ] as Array<[ResumeSectionId, number]>;
  const trimmed = fewer
    .filter(([id, n]) => n > 0 && !f.dropped.includes(id))
    .map(([id]) => f.titleOf(id));
  if (trimmed.length) notes.push(`Only the first few: ${trimmed.join(', ')}`);
  if (f.dropped.length) notes.push(`Left out: ${f.dropped.map((id) => f.titleOf(id)).join(', ')}`);
  return notes;
}

export type BuiltResumeView = ReturnType<typeof buildResumeView>;

/**
 * What the builder's Sections tab lists: every section the profile can
 * fill, in this design's order, with its heading, column and entries (each
 * with the key that leaves it off).
 */
export function resumeOutline(data: ResumeData, design: ResumeDesignSettings) {
  const template = getResumeTemplate(design.templateId);
  // Everything, so a hidden entry or section still lists (and can come back)
  const open: ResumeDesignSettings = {
    ...design,
    hiddenItems: [],
    sections: { ...design.sections, hidden: [] },
    include: { availability: true, personal: true, careerBreak: true, declaration: true },
  };
  const view = buildResumeView(data, open, { mode: 'preview' });
  const base = presentResumeData(data, design.dateFormat);
  const hiddenItems = new Set(design.hiddenItems);
  const hiddenSections = new Set(design.sections.hidden);

  const items = (id: ResumeSectionId): Array<{ key: string; label: string; sub?: string }> => {
    switch (id) {
      case 'experience':
        return base.experience.map((e) => ({
          key: e.key,
          label: e.title || e.company,
          sub: [e.company, e.dates].filter(Boolean).join(' · '),
        }));
      case 'projects':
        return base.projects.map((p) => ({ key: p.key, label: p.name, sub: p.dates || undefined }));
      case 'education':
        return base.education.map((e) => ({
          key: e.key,
          label: e.degree || e.institution,
          sub: [e.institution, e.year].filter(Boolean).join(' · '),
        }));
      case 'skills':
        return [
          ...base.skillLevels.map((s) => ({ key: s.key, label: s.name, sub: s.levelLabel })),
          ...base.skillTags.map((name) => ({ key: entryKey('skills', name), label: name })),
        ];
      case 'itSkills':
        return base.itSkills.map((s) => ({ key: s.key, label: s.name, sub: s.levelLabel }));
      case 'certifications':
        return base.certifications.map((c) => ({
          key: c.key,
          label: c.name,
          sub: c.issuer || undefined,
        }));
      case 'awards':
        return base.awards.map((a) => ({ key: a.key, label: a.title, sub: a.issuer || undefined }));
      case 'publications':
        return base.publications.map((p) => ({ key: p.key, label: p.title }));
      case 'patents':
        return base.patents.map((p) => ({ key: p.key, label: p.title }));
      case 'volunteering':
        return base.volunteering.map((v) => ({
          key: v.key,
          label: v.role || v.organization,
          sub: v.organization || undefined,
        }));
      case 'courses':
        return base.courses.map((c) => ({ key: c.key, label: c.name }));
      case 'memberships':
        return base.memberships.map((m) => ({ key: m.key, label: m.organization }));
      case 'testScores':
        return base.testScores.map((t) => ({ key: t.key, label: t.name, sub: t.score }));
      case 'languages':
        return base.languages.map((l) => ({ key: l.key, label: l.language, sub: l.levelLabel }));
      case 'interests':
        return base.interestsAndHobbies.map((i) => ({ key: i.key, label: i.name }));
      default:
        return [];
    }
  };

  const who = {
    fresher: isFresher(data),
    internshipsOnly: internshipsOnly(base.experience),
  };
  const included: Partial<Record<ResumeSectionId, boolean>> = {
    // The career break shows with the availability even when the rest of it is off
    availability:
      design.include.availability || (design.include.careerBreak && Boolean(data.careerBreak)),
    personal: design.include.personal,
    declaration: design.include.declaration,
  };

  return {
    defaultOrder: defaultSectionOrder(template, data),
    sections: view.sections.all.map((s) => ({
      id: s.id,
      title: s.title,
      /** The heading without the candidate's rename */
      defaultTitle: standardTitle(template, s.id, who),
      renamed: Boolean(design.sections.titles[s.id]),
      /** Off: hidden, or (availability, personal, declaration) not included */
      hidden: hiddenSections.has(s.id) || included[s.id] === false,
      column: s.column,
      movable: template.layout === 'sidebar' && MOVABLE_SECTIONS.includes(s.id),
      items: items(s.id).map((i) => ({ ...i, hidden: hiddenItems.has(i.key) })),
    })),
  };
}
