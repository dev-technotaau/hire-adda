import type { ResumeData, ResumeFact, ResumeLinkKind } from './resume-document';

/**
 * Resume data as the templates show it (templates/resume/*.hbs). The profile
 * stores dates as the pickers give them ("2022-04", "2023-05-14"), levels as
 * codes ("NATIVE", "EXPERT") and links with their scheme; a resume reads
 * "Apr 2022 – Present", "Native" (with a bar or dots) and
 * "github.com/name". Everything a template prints is worked out here, so the
 * five templates differ in design only, never in what they show. Text keeps
 * the line breaks people typed (the templates show them with
 * white-space: pre-line).
 *
 * The icons are fixed SVG markup (never the candidate's text), printed with
 * Handlebars' triple braces.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2022-04", "2022-04-15" or a timestamp as "Apr 2022"; a year or "Present" stays as typed. */
export function displayDate(value: string | undefined | null): string {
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
      return `${MONTHS[month - 1]} ${year}`;
    }
  }
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(v);
  if (!m) return v;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${m[1]}` : m[1];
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
export function dateRange(start?: string, end?: string, current?: boolean): string {
  const from = displayDate(start);
  const to = current ? 'Present' : displayDate(end);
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

// ── Icons (fixed markup) ───────────────────────────────────────────────

const svg = (body: string) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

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
};

const LINK_ICON: Partial<Record<ResumeLinkKind, string>> = {
  linkedin: ICONS.linkedin,
  github: ICONS.github,
  portfolio: ICONS.globe,
  blog: ICONS.globe,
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
}

export function presentResumeData(data: ResumeData) {
  const links = (data.links ?? []).map((l) => ({
    kind: l.kind,
    url: l.url,
    name: LINK_NAME[l.kind],
    label: linkLabel(l.url) ?? l.url,
    icon: LINK_ICON[l.kind] ?? ICONS.link,
  }));

  const contact: ResumeContactItem[] = [];
  if (data.email) {
    contact.push({
      icon: ICONS.mail,
      text: data.email,
      url: `mailto:${data.email}`,
      name: 'Email',
    });
  }
  if (data.phone) contact.push({ icon: ICONS.phone, text: data.phone, name: 'Phone' });
  if (data.location) contact.push({ icon: ICONS.pin, text: data.location, name: 'Location' });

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
      name: s.technology,
      version: s.version,
      /** Years and when last used, without the version (for a table with its own column) */
      experience: joinParts(
        s.years && `${s.years} yr${s.years === 1 ? '' : 's'}`,
        s.lastUsed && `last used ${displayDate(s.lastUsed)}`
      ),
      meta: joinParts(
        s.version && `v${s.version.replace(/^v/i, '')}`,
        s.years && `${s.years} yr${s.years === 1 ? '' : 's'}`,
        s.lastUsed && `last used ${displayDate(s.lastUsed)}`
      ),
      levelLabel: l.label,
      pct: l.pct,
      dots: l.dots,
    };
  });

  const languages = (data.languages ?? []).map((lang) => {
    const l = level(lang.proficiency);
    return {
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
      ...links.map((l) => ({ icon: l.icon, text: l.label, url: l.url, name: l.name })),
    ],
    // Older names, for anything that still reads them
    linkedin: data.linkedin,
    github: data.github,
    portfolio: data.portfolio,
    linkedinLabel: linkLabel(data.linkedin),
    githubLabel: linkLabel(data.github),
    portfolioLabel: linkLabel(data.portfolio),

    experience: (data.experience ?? []).map((e) => ({
      title: e.title,
      company: e.company,
      location: e.location,
      dates: dateRange(e.startDate, e.endDate, e.current),
      startDate: displayDate(e.startDate),
      endDate: e.current ? 'Present' : displayDate(e.endDate),
      meta: joinParts(
        e.employmentType,
        e.industry,
        e.teamSize && `Team of ${e.teamSize}`,
        e.reportingTo && `Reporting to ${e.reportingTo}`
      ),
      description: tidy(e.description) ?? '',
      highlights: e.highlights?.length ? e.highlights : undefined,
    })),

    education: (data.education ?? []).map((e) => ({
      degree: e.degree,
      field: [e.field, e.specialization].filter(Boolean).join(', ') || undefined,
      institution: e.institution,
      dates: dateRange(e.startDate, e.year),
      year: displayDate(e.year),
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
      name: c.name,
      issuer: c.issuer,
      date: displayDate(c.date),
      dates: joinParts(
        c.date && `Issued ${displayDate(c.date)}`,
        c.doesNotExpire ? 'No expiry' : c.expiryDate && `Valid till ${displayDate(c.expiryDate)}`
      ),
      credentialId: c.credentialId,
      url: c.url,
      urlLabel: linkLabel(c.url),
    })),

    projects: (data.projects ?? []).map((p) => ({
      name: p.name,
      role: p.role,
      client: p.client,
      dates: dateRange(p.startDate, p.endDate, p.current),
      meta: joinParts(
        p.role,
        p.client && `Client: ${p.client}`,
        p.teamSize && `Team of ${p.teamSize}`
      ),
      technologies: p.technologies?.length ? p.technologies : undefined,
      url: p.url,
      urlLabel: linkLabel(p.url),
      description: tidy(p.description),
    })),

    publications: (data.publications ?? []).map((p) => ({
      title: p.title,
      meta: joinParts(p.publisher, p.date && displayDate(p.date)),
      authors: p.authors,
      url: p.url,
      urlLabel: linkLabel(p.url),
      description: tidy(p.description),
    })),

    patents: (data.patents ?? []).map((p) => {
      const status = p.status ? (PATENT_STATUS[p.status.toUpperCase()] ?? p.status) : undefined;
      return {
        title: p.title,
        meta: joinParts(
          status,
          p.number && `No. ${p.number}`,
          p.office,
          p.issueDate
            ? displayDate(p.issueDate)
            : p.filingDate && `filed ${displayDate(p.filingDate)}`
        ),
        inventors: p.inventors,
        url: p.url,
        urlLabel: linkLabel(p.url),
        description: tidy(p.description),
      };
    }),

    awards: (data.awards ?? []).map((a) => ({
      title: a.title,
      issuer: a.issuer,
      date: displayDate(a.date),
      description: tidy(a.description),
    })),

    volunteering: (data.volunteering ?? []).map((v) => ({
      role: v.role,
      organization: v.organization,
      cause: v.cause,
      dates: dateRange(v.startDate, v.endDate, v.current),
      description: tidy(v.description),
    })),

    memberships: (data.memberships ?? []).map((m) => ({
      organization: m.organization,
      role: m.role,
      dates: dateRange(m.startDate, m.endDate),
      membershipId: m.membershipId,
      description: tidy(m.description),
    })),

    courses: (data.courses ?? []).map((c) => ({
      name: c.name,
      meta: joinParts(c.provider, c.date && displayDate(c.date)),
      url: c.url,
      urlLabel: linkLabel(c.url),
    })),

    testScores: (data.testScores ?? []).map((t) => ({
      name: t.name,
      score: t.score,
      date: displayDate(t.date),
      description: tidy(t.description),
    })),

    languages,
    interests,
    hobbies,
    interestsAndHobbies,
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
