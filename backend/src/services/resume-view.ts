import type { ResumeData } from './resume-generator.service';

/**
 * Resume data as the templates show it. The profile stores dates as the
 * pickers give them ("2022-04", "2023-05-14"), language levels as enums
 * ("NATIVE") and links with their scheme; a resume reads "Apr 2022",
 * "Native" and "github.com/name". Text keeps the line breaks people typed
 * (the templates show them with white-space: pre-line).
 */

type ResumeProject = NonNullable<ResumeData['projects']>[number];

export type ResumeView = Omit<ResumeData, 'projects'> & {
  /** The links without their scheme, for the templates that print them */
  linkedinLabel?: string;
  githubLabel?: string;
  portfolioLabel?: string;
  projects?: Array<ResumeProject & { urlLabel?: string }>;
};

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

export function presentResumeData(data: ResumeData): ResumeView {
  return {
    ...data,
    summary: tidy(data.summary),
    linkedinLabel: linkLabel(data.linkedin),
    githubLabel: linkLabel(data.github),
    portfolioLabel: linkLabel(data.portfolio),
    experience: data.experience?.map((e) => ({
      ...e,
      startDate: displayDate(e.startDate),
      endDate: displayDate(e.endDate),
      description: tidy(e.description) ?? '',
    })),
    education: data.education?.map((e) => ({ ...e, year: displayDate(e.year) })),
    certifications: data.certifications?.map((c) => ({ ...c, date: displayDate(c.date) })),
    projects: data.projects?.map((p) => ({
      ...p,
      description: tidy(p.description),
      urlLabel: linkLabel(p.url),
    })),
    awards: data.awards?.map((a) => ({
      ...a,
      date: displayDate(a.date),
      description: tidy(a.description),
    })),
    languages: data.languages?.map((l) => ({ ...l, proficiency: displayLevel(l.proficiency) })),
  };
}
