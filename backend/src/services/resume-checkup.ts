/**
 * The resume checkup (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What a candidate's resume has, and what would make it stronger. It
 * replaced the readiness lists (errors, warnings and suggestions, shown as
 * rows of red, amber and blue chips) and keeps every check they had.
 *
 * Each check reads the resume as it prints (resumeDataFromProfile), not the
 * profile's raw fields. Skills with a level and IT skills count as skills; a
 * city and state count as a location; a current role makes the headline; and
 * an education entry saved half-filled doesn't count as education. (The old
 * lists missed each of these. One refused the PDF to candidates whose skills
 * all had a level.)
 *
 * Three levels:
 * - required: the PDF isn't made without these (name, email, phone,
 *   education, skills), as before;
 * - recommended: what recruiters read first (headline, summary, city, jobs
 *   with dates and a description, five or more skills; for freshers projects
 *   and passing years instead of jobs);
 * - optional: what makes it stand out (LinkedIn, a portfolio,
 *   certifications, awards, languages, results with numbers).
 *
 * Freshers (Experience Level "Fresher": their profile has no Experience
 * section) are asked for projects, not jobs. With a design, the checks follow
 * that resume: its own headline and summary count, and a section, contact
 * detail, link or entry it leaves off isn't asked for. The required checks
 * never change with the design: they decide whether the PDF is made, on the
 * server as much as on the page.
 *
 * A check that waits on another (dates wait on a job) says so (`after`):
 * pages show it once that one is done. It counts as not done in the score
 * meanwhile. The score gives each level a fixed share (required 50,
 * recommended 35, optional 15), split evenly between its checks, so freshers
 * and experienced candidates reach each strength the same way:
 * - good: everything required and about half of what's recommended;
 * - strong: everything required and nearly everything recommended;
 * - excellent: all that, and about a third of the optional extras.
 */
import { careerStage } from './career-stage';
import type { ResumeData, ResumeLinkKind } from './resume-document';
import type { ResumeDesignSettings, ResumeSectionId } from './resume-design';
import { entryKey } from './resume-view';

export type CheckLevel = 'required' | 'recommended' | 'optional';

/** The profile page's section where a check is put right */
export type CheckupSection =
  | 'personal'
  | 'experience'
  | 'education'
  | 'skills'
  | 'projects'
  | 'certifications'
  | 'awards'
  | 'languages'
  | 'social';

export type ResumeStrength = 'not-ready' | 'getting-there' | 'good' | 'strong' | 'excellent';

export interface ResumeCheck {
  /** Stable: the old lists' `field` where they had the check */
  id: string;
  level: CheckLevel;
  done: boolean;
  /** What the resume has, as a name: "Phone number" */
  label: string;
  /** What to do while it isn't done: "Add your phone number" */
  action: string;
  /** Why it matters, in a sentence or two */
  why: string;
  /** The entries it's about, or how far along it is: "You have 3 so far." */
  detail?: string;
  section: CheckupSection;
  /** The field's id in that section, to scroll to */
  focus?: string;
  /** The check this one waits on (dates wait on a job): shown once that one is done */
  after?: string;
  /**
   * Asked before a PDF is made while this isn't done (27 Nov 2026): it
   * doesn't block, the candidate may go ahead
   */
  confirm?: string;
}

/** The old lists' item, kept for pages that still read them */
export interface ResumeReadinessItem {
  field: string;
  message: string;
  section: string;
}

export interface ResumeCheckup {
  /** Every required check is done: the PDF can be made */
  canGenerate: boolean;
  /** 0 to 100 */
  score: number;
  strength: ResumeStrength;
  /** The next strength, and how many of the next steps reach it ("2 more to Strong") */
  next: { strength: ResumeStrength; steps: number } | null;
  /** Asked for projects and passing years rather than jobs */
  fresher: boolean;
  /** What the PDF still needs, as a sentence (null once it can be made) */
  needs: string | null;
  /** Required first, then recommended, then optional; most useful first within each */
  checks: ResumeCheck[];
  /** The checks not yet done, as the old lists had them (before 25 Nov 2026) */
  errors: ResumeReadinessItem[];
  warnings: ResumeReadinessItem[];
  suggestions: ResumeReadinessItem[];
}

/** What the checkup reads besides the resume as it prints */
export interface CheckupProfile {
  user: { firstName?: string | null; lastName?: string | null; email: string };
  experienceLevel?: string | null;
  /** For the career stage (services/career-stage.ts) */
  experienceYears?: number | null;
  totalExperienceMonths?: number | null;
  workStatus?: string | null;
  hasCareerBreak?: boolean | null;
  experience?: unknown;
  currentRole?: string | null;
  currentIndustry?: string | null;
  preferredRoleCategories?: string[] | null;
  /** Education as saved: entries too empty to print are left off the resume */
  education?: unknown;
}

const LEVELS: CheckLevel[] = ['required', 'recommended', 'optional'];

/** Each level's share of the score, split evenly between its checks */
const LEVEL_SHARE: Record<CheckLevel, number> = { required: 50, recommended: 35, optional: 15 };

/** The score each strength starts at, for a resume that can be made (below the first: getting there) */
export const STRENGTHS: ReadonlyArray<{ strength: ResumeStrength; from: number }> = [
  { strength: 'good', from: 65 },
  { strength: 'strong', from: 80 },
  { strength: 'excellent', from: 90 },
];

/** Fewer skills than this, and a few more are suggested */
export const SKILLS_TARGET = 5;
/** A summary shorter than this (in words) reads as unfinished */
export const SUMMARY_MIN_WORDS = 20;

/** Links that show work: a portfolio check is done by any of them */
const WORK_LINKS: ResumeLinkKind[] = [
  'github',
  'portfolio',
  'stackoverflow',
  'blog',
  'dribbble',
  'behance',
  'medium',
  'youtube',
];

/** Work done in code: a GitHub link is asked for (headline, roles, skills) */
const CODE_WORK =
  /(?:^|[^a-z])(?:software|developer|programmer|front[ -]?end|back[ -]?end|full[ -]?stack|devops|data scien\w*|machine learning|android|ios|react|angular|node(?:\.?js)?|python|java(?:script)?|typescript|golang|kotlin|php|django|spring boot|aws|azure|docker|kubernetes|sql)(?![a-z])/;
/** Work people look at: a portfolio is asked for */
const SHOWN_WORK =
  /(?:^|[^a-z])(?:design\w*|ui|ux|graphic\w*|illustrat\w*|animat\w*|photograph\w*|video\w*|artist|architect\w*|interior\w*|fashion|writer|writing|copywrit\w*|content|journalis\w*|editor|marketing|social media)(?![a-z])/;

/** A figure in a result: a %, ₹ or $ sign, or a number that isn't a year */
const RESULT_NUMBER = /[%₹$]|\b(?!(?:19|20)\d\d\b)\d/;

/** What each required check's absence is called, in the message that refuses a PDF */
const NEEDS: Record<string, string> = {
  fullName: 'your name',
  email: 'an email address',
  phone: 'a phone number',
  education: 'your education',
  skills: 'your skills',
};

/** "A", "A and B", "A, B and C", or "A, B, C and 2 more" */
export function nameList(names: string[], max = 3): string {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  if (shown.length <= 1) return shown[0] ?? '';
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

const roleName = (r: { title: string; company: string }) =>
  r.title && r.company ? `${r.title} at ${r.company}` : r.title || r.company;

const wordCount = (s: string | null | undefined) => (s ? s.split(/\s+/).filter(Boolean).length : 0);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The checkup of a resume: the profile as it prints (`data`), in a design
 * when there is one (the builder's version, or the default the profile
 * page's Generate uses).
 */
export function resumeCheckup(
  inputs: { profile: CheckupProfile; data: ResumeData },
  design?: ResumeDesignSettings | null
): ResumeCheckup {
  const { profile, data } = inputs;
  // The stage the profile, the score and the layout share (27 Nov 2026)
  const stage = careerStage({
    experienceLevel: profile.experienceLevel,
    experienceYears: profile.experienceYears ?? data.experienceYears,
    totalExperienceMonths: profile.totalExperienceMonths,
    workStatus: profile.workStatus,
    hasCareerBreak: profile.hasCareerBreak,
    experience: profile.experience ?? data.experience,
    education: profile.education,
  });
  const fresher = stage.stage === 'FRESHER';
  const hiddenSections = new Set<ResumeSectionId>(design?.sections.hidden ?? []);
  const shows = (s: ResumeSectionId) => !hiddenSections.has(s);
  const hiddenItems = new Set(design?.hiddenItems ?? []);
  const hiddenLinks = new Set<ResumeLinkKind>(design?.contact.hiddenLinks ?? []);

  const roles = data.experience ?? [];
  const shownRoles = roles.filter(
    (r) => !hiddenItems.has(entryKey('experience', r.title, r.company, r.startDate))
  );
  const education = data.education ?? [];
  const shownEducation = education.filter(
    (e) => !hiddenItems.has(entryKey('education', e.degree, e.institution, e.year))
  );
  const savedEducation = Array.isArray(profile.education) ? profile.education.length : 0;
  const skillCount = new Set(
    [
      ...(data.skills ?? []),
      ...(data.skillLevels ?? []).map((s) => s.skill),
      ...(data.itSkills ?? []).map((s) => s.technology),
    ].map((s) => s.toLowerCase())
  ).size;
  const links = data.links ?? [];

  const checks: ResumeCheck[] = [];
  const add = (check: ResumeCheck | null) => {
    if (check) checks.push(check);
  };

  // ── Required: the PDF isn't made without these ────────────────────
  add({
    id: 'fullName',
    level: 'required',
    done: Boolean(profile.user.firstName?.trim() || profile.user.lastName?.trim()),
    label: 'Name',
    action: 'Add your name',
    why: 'Your name is the first line of your resume.',
    section: 'personal',
    focus: 'first-name',
  });
  add({
    id: 'email',
    level: 'required',
    done: Boolean(data.email),
    label: 'Email address',
    action: 'Add your email address',
    why: 'Employers reply and send interview invitations by email.',
    section: 'personal',
  });
  add({
    id: 'phone',
    level: 'required',
    done: Boolean(data.phone),
    label: 'Phone number',
    action: 'Add your phone number',
    why: 'Recruiters usually call the candidates they shortlist.',
    section: 'personal',
    focus: 'phone',
  });
  add({
    id: 'education',
    level: 'required',
    done: education.length > 0,
    label: 'Education',
    action:
      savedEducation > 0
        ? 'Finish your education: add the degree or the institution'
        : 'Add your education',
    why: 'Employers check qualifications early. Add your highest one at least.',
    section: 'education',
  });
  add({
    id: 'skills',
    level: 'required',
    done: skillCount > 0,
    label: 'Skills',
    action: 'Add your skills',
    why: 'Recruiters shortlist by skills: add the ones the jobs you want ask for.',
    section: 'skills',
  });

  // ── Recommended: what recruiters read first ───────────────────────
  const experienceChecks = !fresher && shows('experience');
  // Jobs the design leaves off entirely: nothing to ask about their details
  const rolesShown = roles.length === 0 || shownRoles.length > 0;

  const projects: ResumeCheck | null = shows('projects')
    ? {
        id: 'projects',
        level: fresher ? 'recommended' : 'optional',
        // A fresher's internships count as much as a project (27 Nov 2026)
        done: (data.projects?.length ?? 0) > 0 || (fresher && roles.length > 0),
        label: fresher ? 'Projects or internships' : 'Projects',
        action: fresher ? 'Add a project or an internship' : 'Add a project',
        why: fresher
          ? 'With little work experience, projects and internships show what you can do. College and personal projects count.'
          : 'A project or two shows your work in practice.',
        section: 'projects',
      }
    : null;

  const educationYearMissing = shownEducation.filter((e) => !e.year);
  const educationYear: ResumeCheck | null =
    shows('education') && (education.length === 0 || shownEducation.length > 0)
      ? {
          id: 'educationYear',
          level: fresher ? 'recommended' : 'optional',
          done: education.length > 0 && educationYearMissing.length === 0,
          label: 'Passing year for each qualification',
          action:
            educationYearMissing.length === 1
              ? `Add the passing year for ${educationYearMissing[0].degree || educationYearMissing[0].institution}`
              : educationYearMissing.length > 1
                ? `Add passing years to ${plural(educationYearMissing.length, 'qualification')}`
                : 'Add the passing year for each qualification',
          why: `${
            fresher
              ? 'Employers hiring freshers often look for the passing year.'
              : 'An entry without a year looks unfinished.'
          } Use its End Date: the expected one if you’re still studying.`,
          detail:
            educationYearMissing.length > 1
              ? nameList(educationYearMissing.map((e) => e.degree || e.institution))
              : undefined,
          section: 'education',
          after: 'education',
        }
      : null;

  // No stage chosen yet: the resume follows one, so it's asked for
  if (!stage.set) {
    add({
      id: 'careerStage',
      level: 'recommended',
      done: false,
      label: 'Your career stage',
      action: 'Tell us if you’re a fresher or have work experience',
      why: 'Your resume’s layout, and what it asks you for, follow it.',
      section: 'experience',
      focus: 'career-stage',
    });
  }
  if (fresher) add(projects);
  if (experienceChecks) {
    add({
      id: 'experience',
      level: 'recommended',
      done: roles.length > 0,
      label: 'Work experience',
      action: 'Add your work experience',
      why: `Employers judge most applications by the jobs you’ve held. Add each one with what you did there.${
        stage.set
          ? ''
          : ' New to work? Choose “Student or fresher” as your career stage, and add projects instead.'
      }`,
      section: 'experience',
      // Experienced, and no job on the resume: asked, never blocked (27 Nov 2026)
      ...(roles.length === 0
        ? {
            confirm:
              'Your resume will show no work experience. Add your jobs first, or make it anyway.',
          }
        : {}),
    });
  }
  if (shows('summary')) {
    const own = Boolean(design?.summary);
    const words = wordCount(data.summary);
    add({
      id: 'summary',
      level: 'recommended',
      done: own || words >= SUMMARY_MIN_WORDS,
      label: 'Summary',
      action: words ? 'Add a little more to your summary' : 'Write a short summary',
      why: 'Your Bio is the summary at the top of your resume: two to four sentences on what you do, what you’re best at and what you want next.',
      detail:
        !own && words > 0 && words < SUMMARY_MIN_WORDS
          ? `It’s ${plural(words, 'word')} now; 30 to 80 reads best.`
          : undefined,
      section: 'personal',
      focus: 'bio',
    });
  }
  add({
    id: 'headline',
    level: 'recommended',
    done: Boolean(design?.headline || data.headline),
    label: 'Headline',
    action: 'Add a headline',
    why: 'The line under your name, such as “Accountant, 4 years in GST and audits”. Recruiters read it first.',
    section: 'personal',
    focus: 'headline',
  });
  if (experienceChecks && rolesShown) {
    const undescribed = shownRoles.filter((r) => !r.description.trim() && !r.highlights?.length);
    add({
      id: 'roleDetails',
      level: 'recommended',
      done: roles.length > 0 && undescribed.length === 0,
      label: 'What you did in each job',
      action:
        undescribed.length === 1
          ? `Describe what you did at ${undescribed[0].company || undescribed[0].title}`
          : undescribed.length > 1
            ? `Describe what you did in ${plural(undescribed.length, 'job')}`
            : 'Describe what you did in each job',
      why: 'Two or three lines in Description or Key Achievements: what you did, and what came of it.',
      detail: undescribed.length > 1 ? nameList(undescribed.map(roleName)) : undefined,
      section: 'experience',
      after: 'experience',
    });
    const undated = shownRoles.filter((r) => !r.startDate || r.openEnded);
    const openEnded = undated.some((r) => r.startDate && r.openEnded);
    add({
      id: 'roleDates',
      level: 'recommended',
      done: roles.length > 0 && undated.length === 0,
      label: 'Dates for each job',
      action:
        undated.length === 1
          ? `Add the dates for ${roleName(undated[0])}`
          : undated.length > 1
            ? `Add dates to ${plural(undated.length, 'job')}`
            : 'Add the dates for each job',
      why: openEnded
        ? 'Recruiters read dates to see how long you stayed. A job with no end date shows as “Present”: add the end date, or tick “I currently work here”.'
        : 'Recruiters read dates to see how long you stayed in each job.',
      detail: undated.length > 1 ? nameList(undated.map(roleName)) : undefined,
      section: 'experience',
      after: 'experience',
    });
  }
  if (fresher) add(educationYear);
  if (design?.contact.location !== false) {
    add({
      id: 'location',
      level: 'recommended',
      done: Boolean(data.location || (design?.contact.address && data.address)),
      label: 'City',
      action: 'Add the city you live in',
      why: 'Recruiters often look for people near the job: without a city you can miss local roles.',
      section: 'personal',
      focus: 'current-location',
    });
  }
  if (shows('skills') || shows('itSkills')) {
    add({
      id: 'moreSkills',
      level: 'recommended',
      done: skillCount >= SKILLS_TARGET,
      label: `${SKILLS_TARGET} or more skills`,
      action: 'Add a few more skills',
      why: 'Recruiters and applicant tracking systems match skills to the job. Strong resumes list 6 to 12.',
      detail:
        skillCount > 0 && skillCount < SKILLS_TARGET ? `You have ${skillCount} so far.` : undefined,
      section: 'skills',
      after: 'skills',
    });
  }

  // ── Optional: what makes it stand out ─────────────────────────────
  if (experienceChecks && rolesShown) {
    add({
      id: 'results',
      level: 'optional',
      done: shownRoles.some((r) =>
        RESULT_NUMBER.test([r.description, ...(r.highlights ?? [])].join(' '))
      ),
      label: 'A result with a number',
      action: 'Put a number on one of your results',
      why: '“Cut month-end closing from 6 days to 3” stays with a recruiter; “improved processes” doesn’t.',
      section: 'experience',
      after: 'roleDetails',
    });
  }
  if (!hiddenLinks.has('linkedin')) {
    add({
      id: 'linkedin',
      level: 'optional',
      done: links.some((l) => l.kind === 'linkedin'),
      label: 'LinkedIn',
      action: 'Add your LinkedIn profile',
      why: 'Many recruiters look you up on LinkedIn before they call.',
      section: 'social',
      focus: 'linkedin-profile',
    });
  }
  const workLinks = links.filter((l) => WORK_LINKS.includes(l.kind));
  // Links the design leaves off were the candidate's choice: not asked for again
  if (!workLinks.length || workLinks.some((l) => !hiddenLinks.has(l.kind))) {
    const about = [
      data.headline,
      profile.currentRole,
      profile.currentIndustry,
      ...(profile.preferredRoleCategories ?? []),
      ...roles.map((r) => r.title),
      ...(data.skills ?? []),
      ...(data.skillLevels ?? []).map((s) => s.skill),
      ...(data.itSkills ?? []).map((s) => s.technology),
    ]
      .filter(Boolean)
      .join(' · ')
      .toLowerCase();
    const kind = CODE_WORK.test(about) ? 'code' : SHOWN_WORK.test(about) ? 'shown' : 'other';
    add({
      id: 'portfolio',
      level: 'optional',
      done: workLinks.length > 0,
      label:
        kind === 'code'
          ? 'GitHub or portfolio'
          : kind === 'shown'
            ? 'Portfolio'
            : 'Portfolio or website',
      action:
        kind === 'code'
          ? 'Add your GitHub or portfolio'
          : kind === 'shown'
            ? 'Add a link to your portfolio'
            : 'Add a portfolio or website',
      why:
        kind === 'code'
          ? 'A link to your code or projects lets employers see your work.'
          : kind === 'shown'
            ? 'Employers like to see your work: a portfolio link puts it one click away.'
            : 'If you have work you can show (projects, writing, a website), a link lets employers see it.',
      section: 'social',
      focus: kind === 'code' ? 'github-profile' : 'portfolio-/-website',
    });
  }
  if (shows('certifications')) {
    add({
      id: 'certifications',
      level: 'optional',
      done: (data.certifications?.length ?? 0) > 0,
      label: 'Certifications',
      action: 'Add a certification',
      why: 'A course certificate, a licence or an exam result backs up the skills you list.',
      section: 'certifications',
    });
  }
  if (!fresher) add(projects);
  if (shows('languages')) {
    add({
      id: 'languages',
      level: 'optional',
      done: (data.languages?.length ?? 0) > 0,
      label: 'Languages',
      action: 'Add the languages you speak',
      why: 'Many jobs need English, Hindi or a regional language. Say how well you speak each.',
      section: 'languages',
    });
  }
  if (shows('awards')) {
    add({
      id: 'awards',
      level: 'optional',
      done: (data.awards?.length ?? 0) > 0,
      label: 'Awards',
      action: 'Add an award or achievement',
      why: 'Recognition at work, in college or in a competition sets you apart.',
      section: 'awards',
    });
  }
  if (!fresher) add(educationYear);

  // Most useful first within each level (the order they were added)
  const ordered = LEVELS.flatMap((level) => checks.filter((c) => c.level === level));
  const canGenerate = ordered.every((c) => c.level !== 'required' || c.done);
  const raw = rawScore(ordered);
  const score = Math.round(raw);
  const strength = strengthOf(score, canGenerate);

  const done = new Set(ordered.filter((c) => c.done).map((c) => c.id));
  const open = ordered.filter((c) => !c.done && (!c.after || done.has(c.after)));
  const item = (c: ResumeCheck): ResumeReadinessItem => ({
    field: c.id,
    message: c.action,
    section: c.section,
  });
  return {
    canGenerate,
    score,
    strength,
    next: canGenerate ? nextStrength(ordered, raw) : null,
    fresher,
    needs: canGenerate ? null : needsText(ordered),
    checks: ordered,
    errors: open.filter((c) => c.level === 'required').map(item),
    warnings: open.filter((c) => c.level === 'recommended').map(item),
    suggestions: open.filter((c) => c.level === 'optional').map(item),
  };
}

/** Each check's share of the score: its level's share over the checks in it */
function weights(checks: ResumeCheck[]): Map<string, number> {
  const present = LEVELS.filter((l) => checks.some((c) => c.level === l));
  const total = present.reduce((sum, l) => sum + LEVEL_SHARE[l], 0);
  const out = new Map<string, number>();
  for (const level of present) {
    const list = checks.filter((c) => c.level === level);
    for (const c of list) out.set(c.id, (LEVEL_SHARE[level] / list.length / total) * 100);
  }
  return out;
}

function rawScore(checks: ResumeCheck[]): number {
  if (!checks.length) return 100;
  const w = weights(checks);
  return checks.reduce((sum, c) => sum + (c.done ? (w.get(c.id) ?? 0) : 0), 0);
}

export function strengthOf(score: number, canGenerate: boolean): ResumeStrength {
  if (!canGenerate) return 'not-ready';
  let strength: ResumeStrength = 'getting-there';
  for (const s of STRENGTHS) if (score >= s.from) strength = s.strength;
  return strength;
}

/**
 * The next strength up, and how many of the open checks (most useful
 * first) reach it. A check brings the ones of its level that wait on it
 * (a job brings its dates and description: the same entry, done well).
 */
function nextStrength(
  checks: ResumeCheck[],
  raw: number
): { strength: ResumeStrength; steps: number } | null {
  const target = STRENGTHS.find((s) => s.from > Math.round(raw));
  if (!target) return null;
  const w = weights(checks);
  const done = new Set(checks.filter((c) => c.done).map((c) => c.id));
  const counted = new Set<string>();
  const bring = (c: ResumeCheck): number => {
    if (counted.has(c.id)) return 0;
    counted.add(c.id);
    let gain = w.get(c.id) ?? 0;
    for (const d of checks) {
      if (!d.done && d.after === c.id && d.level === c.level) gain += bring(d);
    }
    return gain;
  };
  let score = raw;
  let steps = 0;
  for (const c of checks) {
    if (c.done || counted.has(c.id)) continue;
    if (c.after && !done.has(c.after) && !counted.has(c.after)) continue;
    steps++;
    score += bring(c);
    if (Math.round(score) >= target.from) return { strength: target.strength, steps };
  }
  return null;
}

/** What the PDF still needs: "Your resume needs a phone number and your skills. Add them…" */
function needsText(checks: ResumeCheck[]): string | null {
  const missing = checks
    .filter((c) => c.level === 'required' && !c.done)
    .map((c) => NEEDS[c.id] ?? c.label.toLowerCase());
  if (!missing.length) return null;
  return `Your resume needs ${nameList(missing, missing.length)}. Add ${
    missing.length === 1 ? 'it' : 'them'
  } to your profile first.`;
}

/** Why a PDF can't be made yet, naming what's missing ('' when it can be) */
export function notReadyMessage(checkup: ResumeCheckup): string {
  return checkup.needs ?? '';
}
