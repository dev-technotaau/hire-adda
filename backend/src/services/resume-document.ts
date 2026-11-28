/**
 * What goes on a generated resume (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The candidate's profile as a resume: every section the profile holds, in
 * the order a recruiter reads them. The templates (templates/resume/*.hbs)
 * show what this returns, formatted by resume-view.ts.
 *
 * Two parts are the candidate's choice when they generate:
 * - `preferences` (on unless turned off): notice period, availability,
 *   preferred locations and roles, relocation, job types, work modes, shift,
 *   travel and work authorisation;
 * - `personal` (off unless turned on): date of birth, gender, marital status,
 *   nationality, hometown, driving licence, own vehicle, veteran status and
 *   whether they hold a valid passport (its validity, never its number).
 *
 * The builder's design decides the rest (resume-design.ts): a second email
 * or phone, pronouns, the full postal address and a career break are kept
 * here and show only when the candidate turns them on.
 *
 * Never on a resume: salaries (current or expected), reservation category,
 * disability, the passport's number, references (other people's contact
 * details), the work status ("unemployed" says nothing a recruiter needs),
 * companies the candidate blocked, and what the matching uses
 * (match priorities, coordinates).
 *
 * Entries the profile editor saved half-filled (no title, no company) are
 * left out rather than printed empty. Experience and education are newest
 * first; other lists keep the candidate's order.
 */
import type { Prisma } from '@prisma/client';

export interface ResumeOptions {
  /** Date of birth, gender, marital status, nationality, hometown, driving licence */
  personal?: boolean;
  /** Notice period, availability, preferred locations and roles, relocation, work authorisation */
  preferences?: boolean;
}

export const DEFAULT_RESUME_OPTIONS: Required<ResumeOptions> = {
  personal: false,
  preferences: true,
};

export type ResumeLinkKind =
  | 'linkedin'
  | 'github'
  | 'portfolio'
  | 'stackoverflow'
  | 'twitter'
  | 'blog'
  | 'dribbble'
  | 'behance'
  | 'medium'
  | 'youtube'
  /** The profile's video resume (a link the candidate typed) */
  | 'video';

export interface ResumeLink {
  kind: ResumeLinkKind;
  url: string;
}

export interface ResumeFact {
  label: string;
  value: string;
}

export interface ResumeData {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  /** A second email and phone (shown only when the design turns them on) */
  altEmail?: string;
  altPhone?: string;
  /** "she/her" (shown only when the design turns it on) */
  pronouns?: string;
  /** The full postal address, for resumes that ask for one (shown only when turned on) */
  address?: string;
  /** "Caregiving: looking after a parent" (shown only when the design turns it on) */
  careerBreak?: string;
  headline?: string;
  /** Total experience, in years */
  experienceYears?: number;
  /**
   * The career stage the candidate chose (27 Nov 2026; services/career-stage.ts).
   * Left out when they chose none: the layout then reads their jobs.
   */
  careerStage?: 'FRESHER' | 'EXPERIENCED';
  linkedin?: string;
  portfolio?: string;
  github?: string;
  /** Every profile link, LinkedIn, GitHub and portfolio first */
  links?: ResumeLink[];
  summary?: string;
  experience?: Array<{
    title: string;
    company: string;
    location?: string;
    employmentType?: string;
    industry?: string;
    department?: string;
    teamSize?: number;
    reportingTo?: string;
    startDate: string;
    endDate: string;
    current?: boolean;
    /**
     * No end date, and not marked as the current job: it prints as "Present"
     * (the resume checkup asks for the end date)
     */
    openEnded?: boolean;
    description: string;
    highlights?: string[];
  }>;
  education?: Array<{
    institution: string;
    degree: string;
    /** Class 10 or 12 (a shorter resume puts these on one line, or leaves them off) */
    school?: boolean;
    /**
     * How high a qualification it is (Class 10: 1 ... post-doctoral: 7; 3 when
     * the profile doesn't say): a one-page resume keeps the highest ones
     */
    rank?: number;
    field?: string;
    specialization?: string;
    board?: string;
    startDate?: string;
    /** When it ended (or the year it did) */
    year: string;
    grade?: string;
    gradeType?: string;
    courseType?: string;
    description?: string;
    activities?: string;
  }>;
  skills?: string[];
  /** Skills with a level the candidate gave */
  skillLevels?: Array<{ skill: string; level: string; years?: number }>;
  itSkills?: Array<{
    technology: string;
    version?: string;
    years?: number;
    lastUsed?: string;
    level?: string;
  }>;
  certifications?: Array<{
    name: string;
    issuer: string;
    date?: string;
    expiryDate?: string;
    doesNotExpire?: boolean;
    credentialId?: string;
    url?: string;
  }>;
  projects?: Array<{
    name: string;
    description?: string;
    technologies?: string[];
    url?: string;
    role?: string;
    client?: string;
    teamSize?: number;
    startDate?: string;
    endDate?: string;
    current?: boolean;
  }>;
  publications?: Array<{
    title: string;
    publisher?: string;
    date?: string;
    url?: string;
    authors?: string;
    description?: string;
  }>;
  patents?: Array<{
    title: string;
    office?: string;
    number?: string;
    status?: string;
    filingDate?: string;
    issueDate?: string;
    url?: string;
    inventors?: string;
    description?: string;
  }>;
  awards?: Array<{
    title: string;
    issuer?: string;
    date?: string;
    description?: string;
  }>;
  volunteering?: Array<{
    role: string;
    organization: string;
    cause?: string;
    startDate?: string;
    endDate?: string;
    current?: boolean;
    description?: string;
  }>;
  memberships?: Array<{
    organization: string;
    role?: string;
    startDate?: string;
    endDate?: string;
    membershipId?: string;
    description?: string;
  }>;
  courses?: Array<{
    name: string;
    provider?: string;
    date?: string;
    url?: string;
    /** The study or job it was part of */
    associatedWith?: string;
  }>;
  testScores?: Array<{
    name: string;
    score: string;
    date?: string;
    description?: string;
    associatedWith?: string;
  }>;
  languages?: Array<{
    language: string;
    /** BASIC, INTERMEDIATE, FLUENT, NATIVE (or typed text); empty when not given */
    proficiency: string;
    /** "Read, write, speak" */
    abilities?: string;
  }>;
  interests?: string[];
  hobbies?: string[];
  /** Availability and job preferences (the `preferences` choice) */
  availability?: ResumeFact[];
  /** Personal details (the `personal` choice) */
  personal?: ResumeFact[];
}

/** The profile as candidate.service's getProfile returns it, with the account's mobile. */
export interface ResumeProfile {
  user: { firstName?: string | null; lastName?: string | null; email: string };
  /** The account's mobile number, used when the profile has no phone */
  mobileNumber?: string | null;
  headline?: string | null;
  pronouns?: string | null;
  bio?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  alternateEmail?: string | null;
  currentLocation?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
  experienceYears?: number | null;
  /** FRESHER, or a level of experience: the career stage (services/career-stage.ts) */
  experienceLevel?: string | null;
  currentRole?: string | null;
  currentCompany?: string | null;
  currentIndustry?: string | null;
  currentDepartment?: string | null;
  videoResumeUrl?: string | null;
  hasCareerBreak?: boolean | null;
  careerBreakType?: string | null;
  careerBreakReason?: string | null;
  linkedinProfile?: string | null;
  githubProfile?: string | null;
  portfolioUrl?: string | null;
  stackOverflowProfile?: string | null;
  twitterProfile?: string | null;
  personalBlogUrl?: string | null;
  dribbbleProfile?: string | null;
  behanceProfile?: string | null;
  mediumProfile?: string | null;
  youtubeChannel?: string | null;
  skills?: string[] | null;
  languages?: string[] | null;
  interests?: string[] | null;
  hobbies?: string[] | null;
  experience?: Prisma.JsonValue | null;
  education?: Prisma.JsonValue | null;
  itSkills?: Prisma.JsonValue | null;
  skillsWithProficiency?: Prisma.JsonValue | null;
  certifications?: Prisma.JsonValue | null;
  projects?: Prisma.JsonValue | null;
  publications?: Prisma.JsonValue | null;
  patents?: Prisma.JsonValue | null;
  awards?: Prisma.JsonValue | null;
  volunteerExperience?: Prisma.JsonValue | null;
  professionalMemberships?: Prisma.JsonValue | null;
  courses?: Prisma.JsonValue | null;
  testScores?: Prisma.JsonValue | null;
  languageProficiency?: Prisma.JsonValue | null;
  // Availability and preferences
  noticePeriod?: string | null;
  servingNoticePeriod?: boolean | null;
  dateOfAvailability?: Date | string | null;
  openToWork?: string | null;
  preferredLocations?: string[] | null;
  willingToRelocate?: boolean | null;
  preferredJobType?: string[] | null;
  preferredWorkMode?: string[] | null;
  preferredRoleCategories?: string[] | null;
  preferredIndustries?: string[] | null;
  preferredShift?: string | null;
  travelWillingnessPercent?: number | null;
  visaStatus?: string | null;
  workPermitStatus?: string | null;
  // Personal
  dob?: Date | string | null;
  gender?: string | null;
  maritalStatus?: string | null;
  nationality?: string | null;
  hometown?: string | null;
  hasDrivingLicense?: boolean | null;
  drivingLicenseType?: string | null;
  ownVehicle?: boolean | null;
  vehicleTypes?: string[] | null;
  isVeteran?: boolean | null;
  /** Read only to say whether there is a passport: the number itself never prints */
  passportNumber?: string | null;
  passportExpiryDate?: Date | string | null;
}

// ── Reading the profile's free-form lists ──────────────────────────────

type Entry = Record<string, unknown>;

/** A JSON list of entries, without anything that isn't one. */
function entries(v: unknown): Entry[] {
  return Array.isArray(v)
    ? (v.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e)) as Entry[])
    : [];
}

/** Trimmed text, or undefined for nothing (numbers read as text). */
function text(v: unknown, max = 4000): string | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

/** The first of these that has text. */
const first = (...values: unknown[]) => values.map((v) => text(v)).find(Boolean);

function positive(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
}

/** A list of words, trimmed, without blanks or repeats (any case). */
function words(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of v) {
    const t = text(item, 120);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** "FULL_TIME" as "Full time"; typed text stays as typed. */
export function codeLabel(v: string | null | undefined): string | undefined {
  const t = text(v);
  if (!t) return undefined;
  return /^[A-Z][A-Z0-9_]*$/.test(t)
    ? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ')
    : t;
}

const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
  TEMPORARY: 'Temporary',
};

const COURSE: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  DISTANCE: 'Distance learning',
  CORRESPONDENCE: 'Correspondence',
};

const NOTICE: Record<string, string> = {
  IMMEDIATE: 'Immediate',
  FIFTEEN_DAYS: '15 days',
  THIRTY_DAYS: '30 days',
  SIXTY_DAYS: '60 days',
  NINETY_DAYS: '90 days',
  MORE_THAN_NINETY_DAYS: 'More than 90 days',
};

const OPEN_TO_WORK: Record<string, string> = {
  ACTIVELY_LOOKING: 'Actively looking',
  OPEN_TO_OFFERS: 'Open to offers',
  NOT_LOOKING: 'Not looking',
};

const LICENCE: Record<string, string> = {
  TWO_WHEELER: 'Two-wheeler',
  FOUR_WHEELER: 'Four-wheeler',
  BOTH: 'Two- and four-wheeler',
  HEAVY_VEHICLE: 'Heavy vehicle',
};

const SHIFT: Record<string, string> = {
  DAY: 'Day',
  NIGHT: 'Night',
  ROTATIONAL: 'Rotational',
  FLEXIBLE: 'Flexible',
};

const VEHICLE: Record<string, string> = { BIKE: 'Bike', CAR: 'Car', SCOOTER: 'Scooter' };

/** A career break's kind, as the profile form names it */
const CAREER_BREAK: Record<string, string> = {
  HEALTH: 'Health',
  FAMILY: 'Family responsibilities',
  HIGHER_EDUCATION: 'Higher education',
  TRAVEL: 'Travel / sabbatical',
  LAYOFF: 'Layoff / restructuring',
  PERSONAL: 'Personal reasons',
  CAREGIVING: 'Caregiving',
  CAREER_TRANSITION: 'Career transition',
  OTHER: '',
};

const EDUCATION_LEVEL: Record<string, string> = {
  TENTH: 'Class 10',
  TWELFTH: 'Class 12',
  DIPLOMA: 'Diploma',
  BACHELORS: 'Bachelor’s degree',
  MASTERS: 'Master’s degree',
  PHD: 'PhD',
  POST_DOCTORAL: 'Post-doctoral',
};

const GRADE: Record<string, string> = { PERCENTAGE: '%', CGPA: 'CGPA', GPA: 'GPA' };

/** How high a qualification each level is (a one-page resume keeps the highest) */
const EDUCATION_RANK: Record<string, number> = {
  TENTH: 1,
  TWELFTH: 2,
  DIPLOMA: 3,
  BACHELORS: 4,
  MASTERS: 5,
  PHD: 6,
  POST_DOCTORAL: 7,
};

/** A school entry's board, by the code the form keeps in `degree` ('' says nothing). */
const SCHOOL_BOARD: Record<string, string> = {
  CBSE: 'CBSE',
  ICSE: 'ICSE',
  ISC: 'ISC',
  STATE_BOARD: 'State Board',
  NIOS: 'NIOS',
  IB: 'IB',
  CAMBRIDGE: 'Cambridge',
  OTHER: '',
};

/** 12th's stream, by the code the form keeps in `field`. */
const SCHOOL_STREAM: Record<string, string> = {
  SCIENCE: 'Science',
  COMMERCE: 'Commerce',
  ARTS: 'Arts / Humanities',
  VOCATIONAL: 'Vocational',
  OTHER: '',
};

/** 10th's medium of teaching, by the code the form keeps in `field`. */
const SCHOOL_MEDIUM: Record<string, string> = {
  ENGLISH: 'English',
  HINDI: 'Hindi',
  MARATHI: 'Marathi',
  GUJARATI: 'Gujarati',
  BENGALI: 'Bengali',
  TAMIL: 'Tamil',
  TELUGU: 'Telugu',
  KANNADA: 'Kannada',
  MALAYALAM: 'Malayalam',
  PUNJABI: 'Punjabi',
  ODIA: 'Odia',
  ASSAMESE: 'Assamese',
  URDU: 'Urdu',
  OTHER: '',
};

/** The code as the map lists it ("science" finds SCIENCE), or undefined. */
function codeOf(map: Record<string, string>, v: string | undefined): string | undefined {
  if (!v) return undefined;
  const own = (k: string) => Object.prototype.hasOwnProperty.call(map, k);
  return own(v) ? v : own(v.toUpperCase()) ? v.toUpperCase() : undefined;
}

/**
 * A 10th or 12th entry the way the demo resume shows one: "Class 12",
 * "Science", board "CBSE". The form keeps the board's code in `degree`
 * ("CBSE", "STATE_BOARD", or "12th Standard" until one is chosen) and the
 * stream (12th) or the medium (10th) in `field`, which printed as they are
 * read "STATE_BOARD, SCIENCE". Words an uploaded resume brought in ("Higher
 * Secondary Certificate") stay as written.
 */
export function schoolEntry(e: Record<string, unknown>): {
  degree: string;
  field?: string;
  board?: string;
  /** Anything beyond the level itself: a board, a stream or medium, the resume's words */
  named: boolean;
} {
  const tenth = e.educationLevel === 'TENTH';
  const written = text(e.degree, 200);
  const code = codeOf(SCHOOL_BOARD, written);
  const standIn = written !== undefined && /^1[02]th standard$/i.test(written);
  const ownWords = written !== undefined && !code && !standIn ? written : undefined;

  const raw = first(e.field, e.fieldOfStudy);
  const stream = codeOf(SCHOOL_STREAM, raw);
  const medium = codeOf(SCHOOL_MEDIUM, raw);
  const field = tenth
    ? medium
      ? SCHOOL_MEDIUM[medium] && `${SCHOOL_MEDIUM[medium]} medium`
      : stream
        ? undefined // older entries took a stream here; 10th has none
        : raw
    : stream
      ? SCHOOL_STREAM[stream] || undefined
      : raw;

  const state = text(e.boardState, 120);
  const board = ownWords
    ? state
    : code === 'CAMBRIDGE'
      ? tenth
        ? 'Cambridge IGCSE'
        : 'Cambridge A Level'
      : code === 'STATE_BOARD'
        ? state
          ? `${state} State Board`
          : 'State Board'
        : (code && SCHOOL_BOARD[code]) || undefined;

  return {
    degree: ownWords ?? (tenth ? 'Class 10' : 'Class 12'),
    field: field || undefined,
    board,
    named: Boolean(ownWords || board || field),
  };
}

const mapped = (map: Record<string, string>, v: unknown) => {
  const t = text(v);
  return t ? (map[t] ?? codeLabel(t)) : undefined;
};

/** A month or year as a number to sort by (2022-04 as 202204); 0 when unknown. */
function dateKey(v: unknown): number {
  const t = text(v);
  if (!t) return 0;
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(t);
  if (m) return Number(m[1]) * 100 + (m[2] ? Number(m[2]) : 0);
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? 0 : d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
}

/** Newest first: current ones, then by when they ended, then by when they began. */
function newestFirst<T>(
  list: T[],
  current: (x: T) => boolean,
  end: (x: T) => unknown,
  start: (x: T) => unknown
) {
  return list
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const ca = current(a.item) ? 1 : 0;
      const cb = current(b.item) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      const ea = dateKey(end(a.item)) || dateKey(start(a.item));
      const eb = dateKey(end(b.item)) || dateKey(start(b.item));
      if (ea !== eb) return eb - ea;
      const sa = dateKey(start(a.item));
      const sb = dateKey(start(b.item));
      return sa !== sb ? sb - sa : a.i - b.i;
    })
    .map((x) => x.item);
}

/** A link as a resume prints it: http(s) only, with a scheme. */
export function safeUrl(v: unknown): string | undefined {
  const t = text(v, 500);
  if (!t) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t.replace(/^\/+/, '')}`;
  return /^https?:\/\/[^\s]+$/i.test(withScheme) ? withScheme : undefined;
}

const LINK_FIELDS: Array<[ResumeLinkKind, keyof ResumeProfile]> = [
  ['linkedin', 'linkedinProfile'],
  ['github', 'githubProfile'],
  ['portfolio', 'portfolioUrl'],
  ['stackoverflow', 'stackOverflowProfile'],
  ['twitter', 'twitterProfile'],
  ['blog', 'personalBlogUrl'],
  ['dribbble', 'dribbbleProfile'],
  ['behance', 'behanceProfile'],
  ['medium', 'mediumProfile'],
  ['youtube', 'youtubeChannel'],
  ['video', 'videoResumeUrl'],
];

/** A grade as people write it: "86%", "8.6 CGPA" (never "8.6 CGPA CGPA"). */
function gradeText(grade: string | undefined, type: string | undefined): string | undefined {
  if (!grade) return undefined;
  if (type === 'PERCENTAGE') return grade.includes('%') ? grade : `${grade}%`;
  const suffix = type ? GRADE[type] : undefined;
  return suffix && !grade.toUpperCase().includes(suffix) ? `${grade} ${suffix}` : grade;
}

/** A day as "12 Mar 1996" (stored as midnight in India, so read there). */
function dayText(v: unknown): string | undefined {
  if (!v) return undefined;
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) return undefined;
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${ist.getUTCDate()} ${months[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

/**
 * Whether the candidate holds a passport, as a resume for work abroad says
 * it: "Valid till Mar 2031" (nothing once it has expired), or "Yes" when
 * only a number is on the profile. The number itself never prints.
 */
function passportText(profile: ResumeProfile): string | undefined {
  const expiry = profile.passportExpiryDate ? new Date(profile.passportExpiryDate) : null;
  if (expiry && !Number.isNaN(expiry.getTime())) {
    if (expiry.getTime() <= Date.now()) return undefined;
    const day = dayText(expiry);
    return day ? `Valid till ${day.replace(/^\d+ /, '')}` : undefined;
  }
  return text(profile.passportNumber) ? 'Yes' : undefined;
}

const facts = (pairs: Array<[string, string | undefined]>): ResumeFact[] =>
  pairs.filter((p): p is [string, string] => !!p[1]).map(([label, value]) => ({ label, value }));

// ── The resume ─────────────────────────────────────────────────────────

export function resumeDataFromProfile(
  profile: ResumeProfile,
  options: ResumeOptions = {}
): ResumeData {
  const opts = { ...DEFAULT_RESUME_OPTIONS, ...options };
  const fullName =
    [profile.user.firstName, profile.user.lastName]
      .map((n) => text(n))
      .filter(Boolean)
      .join(' ') || 'Your Name';

  const links: ResumeLink[] = [];
  for (const [kind, field] of LINK_FIELDS) {
    const url = safeUrl(profile[field]);
    if (url) links.push({ kind, url });
  }

  const experience = newestFirst(
    entries(profile.experience)
      .map((e) => {
        const title = first(e.role, e.title, e.designation);
        const company = first(e.company, e.organization, e.employer);
        if (!title && !company) return null;
        const current = e.isCurrent === true;
        return {
          title: title ?? '',
          company: company ?? '',
          location: text(e.location, 120),
          employmentType: mapped(EMPLOYMENT, e.employmentType),
          // The current role takes the profile's industry and department when it names none
          industry:
            text(e.industry, 120) ?? (current ? text(profile.currentIndustry, 120) : undefined),
          department:
            text(e.department, 120) ?? (current ? text(profile.currentDepartment, 120) : undefined),
          teamSize: positive(e.teamSize),
          reportingTo: text(e.reportingTo, 120),
          startDate: text(e.startDate, 40) ?? '',
          endDate: current ? 'Present' : (text(e.endDate, 40) ?? 'Present'),
          current: current || !text(e.endDate),
          openEnded: !current && !text(e.endDate) ? true : undefined,
          description: text(e.description) ?? '',
          highlights: words(e.keyAchievements).length ? words(e.keyAchievements) : undefined,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null),
    (e) => e.current === true,
    (e) => (e.current ? undefined : e.endDate),
    (e) => e.startDate
  );

  const education = newestFirst(
    entries(profile.education)
      .map((e) => {
        const institution = first(e.institution, e.college, e.school, e.university);
        const school =
          e.educationLevel === 'TENTH' || e.educationLevel === 'TWELFTH'
            ? schoolEntry(e)
            : undefined;
        const degree =
          school?.degree ?? first(e.degree) ?? mapped(EDUCATION_LEVEL, e.educationLevel);
        // A school entry with only its level chosen says nothing yet
        if (school ? !institution && !school.named : !institution && !degree) return null;
        const field = school ? school.field : first(e.field, e.fieldOfStudy);
        const specialization = text(e.specialization, 120);
        const gradeType = text(e.gradeType);
        return {
          institution: institution ?? '',
          degree: degree ?? '',
          school: school ? true : undefined,
          rank: EDUCATION_RANK[String(e.educationLevel ?? '')] ?? 3,
          field,
          specialization: specialization && specialization !== field ? specialization : undefined,
          board: school ? school.board : text(e.boardState, 120),
          startDate: text(e.startDate, 40),
          year: first(e.endDate, e.year, e.passingYear) ?? '',
          grade: gradeText(text(e.grade, 40), gradeType),
          gradeType: gradeType ? GRADE[gradeType] : undefined,
          courseType: mapped(COURSE, e.courseType),
          description: text(e.description),
          activities: text(e.activities),
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null),
    () => false,
    (e) => e.year,
    (e) => e.startDate
  );

  const skillLevels = entries(profile.skillsWithProficiency)
    .map((s) => {
      const skill = first(s.skill, s.name);
      if (!skill) return null;
      return {
        skill,
        level: text(s.proficiency, 40) ?? '',
        years: positive(s.yearsOfExperience) ?? positive(s.years),
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const itSkills = entries(profile.itSkills)
    .map((s) => {
      const technology = first(s.technology, s.name);
      if (!technology) return null;
      return {
        technology,
        version: text(s.version, 40),
        years: positive(s.experienceYears) ?? positive(s.years),
        lastUsed: text(s.lastUsed, 40),
        level: text(s.proficiency, 40),
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const certifications = entries(profile.certifications)
    .map((c) => {
      const name = first(c.name, c.title);
      if (!name) return null;
      return {
        name,
        issuer: text(c.issuer, 160) ?? '',
        date: text(c.issueDate, 40) ?? text(c.date, 40),
        expiryDate: c.doesNotExpire === true ? undefined : text(c.expiryDate, 40),
        doesNotExpire: c.doesNotExpire === true || undefined,
        credentialId: text(c.credentialId, 120),
        url: safeUrl(c.url),
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  const projects = entries(profile.projects)
    .map((p) => {
      const name = first(p.name, p.title);
      if (!name) return null;
      return {
        name,
        description: text(p.description),
        technologies: words(p.technologies),
        url: safeUrl(p.url),
        role: text(p.role, 120),
        client: text(p.client, 120),
        teamSize: positive(p.teamSize),
        startDate: text(p.startDate, 40),
        endDate: p.isCurrent === true ? 'Present' : text(p.endDate, 40),
        current: p.isCurrent === true || undefined,
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  const publications = entries(profile.publications)
    .map((p) => {
      const title = text(p.title, 300);
      if (!title) return null;
      return {
        title,
        publisher: text(p.publisher, 160),
        date: text(p.publicationDate, 40) ?? text(p.date, 40),
        url: safeUrl(p.url),
        authors: text(p.authors, 300),
        description: text(p.description),
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  const patents = entries(profile.patents)
    .map((p) => {
      const title = text(p.title, 300);
      if (!title) return null;
      return {
        title,
        office: text(p.patentOffice, 120),
        number: text(p.patentNumber, 80),
        status: text(p.status, 40),
        filingDate: text(p.filingDate, 40),
        issueDate: text(p.issueDate, 40),
        url: safeUrl(p.url),
        inventors: text(p.inventors, 300),
        description: text(p.description),
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  const awards = entries(profile.awards)
    .map((a) => {
      const title = text(a.title, 200) ?? text(a.name, 200);
      if (!title) return null;
      return {
        title,
        issuer: text(a.issuer, 160),
        date: text(a.date, 40),
        description: text(a.description),
      };
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);

  const volunteering = entries(profile.volunteerExperience)
    .map((v) => {
      const organization = text(v.organization, 160);
      const role = text(v.role, 120);
      if (!organization && !role) return null;
      return {
        role: role ?? '',
        organization: organization ?? '',
        cause: text(v.cause, 120),
        startDate: text(v.startDate, 40),
        endDate: v.isCurrent === true ? 'Present' : text(v.endDate, 40),
        current: v.isCurrent === true || undefined,
        description: text(v.description),
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const memberships = entries(profile.professionalMemberships)
    .map((m) => {
      const organization = text(m.organization, 160);
      if (!organization) return null;
      return {
        organization,
        role: text(m.role, 120),
        startDate: text(m.startDate, 40),
        endDate: text(m.endDate, 40),
        membershipId: text(m.membershipId, 80),
        description: text(m.description),
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  const courses = entries(profile.courses)
    .map((c) => {
      const name = text(c.name, 200);
      if (!name) return null;
      return {
        name,
        provider: text(c.provider, 160),
        date: text(c.completionDate, 40),
        url: safeUrl(c.url),
        associatedWith: text(c.associatedWith, 160),
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  const testScores = entries(profile.testScores)
    .map((t) => {
      const name = text(t.testName, 120) ?? text(t.name, 120);
      const score = text(t.score, 60);
      if (!name || !score) return null;
      return {
        name,
        score,
        date: text(t.dateOfExam, 40),
        description: text(t.description),
        associatedWith: text(t.associatedWith, 160),
      };
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);

  const abilities = (l: Entry): string | undefined => {
    const fromFlags = [
      l.read === true ? 'read' : null,
      l.write === true ? 'write' : null,
      l.speak === true ? 'speak' : null,
    ].filter((x): x is string => !!x);
    const rw = text(l.readWrite);
    const fromCode = rw ? rw.split('_').map((x) => x.toLowerCase()) : [];
    const list = fromFlags.length ? fromFlags : fromCode;
    if (!list.length) return undefined;
    const joined = list.join(', ');
    return joined.charAt(0).toUpperCase() + joined.slice(1);
  };
  const languagesWithLevels = entries(profile.languageProficiency)
    .map((l) => {
      const language = text(l.language, 60);
      if (!language) return null;
      return { language, proficiency: text(l.proficiency, 40) ?? '', abilities: abilities(l) };
    })
    .filter((l): l is NonNullable<typeof l> => l !== null);
  // Languages known without a level, when none were given with one
  const languages = languagesWithLevels.length
    ? languagesWithLevels
    : words(profile.languages).map((language) => ({ language, proficiency: '' }));

  const location =
    text(profile.currentLocation, 160) ??
    [text(profile.city), text(profile.state)].filter(Boolean).join(', ');

  const availability = opts.preferences
    ? facts([
        [
          'Notice period',
          mapped(NOTICE, profile.noticePeriod)
            ? `${mapped(NOTICE, profile.noticePeriod)}${profile.servingNoticePeriod ? ' (serving notice)' : ''}`
            : profile.servingNoticePeriod
              ? 'Serving notice'
              : undefined,
        ],
        ['Available from', dayText(profile.dateOfAvailability)],
        ['Looking for work', mapped(OPEN_TO_WORK, profile.openToWork)],
        ['Preferred locations', words(profile.preferredLocations).join(', ') || undefined],
        ['Willing to relocate', profile.willingToRelocate === true ? 'Yes' : undefined],
        [
          'Job types',
          (profile.preferredJobType ?? [])
            .map((t) => mapped(EMPLOYMENT, t))
            .filter(Boolean)
            .join(', ') || undefined,
        ],
        [
          'Work modes',
          (profile.preferredWorkMode ?? [])
            .map((m) => codeLabel(m))
            .filter(Boolean)
            .join(', ') || undefined,
        ],
        ['Preferred shift', mapped(SHIFT, profile.preferredShift)],
        [
          'Willing to travel',
          // 0 is "not chosen" on the form as much as "no travel": said only when above it
          profile.travelWillingnessPercent && profile.travelWillingnessPercent > 0
            ? profile.travelWillingnessPercent >= 100
              ? 'Any amount'
              : `Up to ${Math.round(profile.travelWillingnessPercent)}% of the time`
            : undefined,
        ],
        ['Roles of interest', words(profile.preferredRoleCategories).join(', ') || undefined],
        ['Industries of interest', words(profile.preferredIndustries).join(', ') || undefined],
        ['Visa status', text(profile.visaStatus, 120)],
        ['Work permit', text(profile.workPermitStatus, 120)],
      ])
    : [];

  const personal = opts.personal
    ? facts([
        ['Date of birth', dayText(profile.dob)],
        [
          'Gender',
          profile.gender && profile.gender !== 'PREFER_NOT_TO_SAY'
            ? codeLabel(profile.gender)
            : undefined,
        ],
        [
          'Marital status',
          profile.maritalStatus && profile.maritalStatus !== 'PREFER_NOT_TO_SAY'
            ? codeLabel(profile.maritalStatus)
            : undefined,
        ],
        ['Nationality', text(profile.nationality, 60)],
        ['Hometown', text(profile.hometown, 120)],
        [
          'Driving licence',
          profile.drivingLicenseType && profile.drivingLicenseType !== 'NONE'
            ? mapped(LICENCE, profile.drivingLicenseType)
            : profile.hasDrivingLicense
              ? 'Yes'
              : undefined,
        ],
        [
          'Own vehicle',
          profile.ownVehicle
            ? (profile.vehicleTypes ?? [])
                .map((v) => mapped(VEHICLE, v))
                .filter(Boolean)
                .join(', ') || 'Yes'
            : undefined,
        ],
        ['Passport', passportText(profile)],
        ['Veteran', profile.isVeteran ? 'Ex-serviceman (armed forces)' : undefined],
      ])
    : [];

  // Kept for the design to show when the candidate turns them on. An address
  // is a street line at least (the city alone is the location)
  const street = [text(profile.addressLine1, 160), text(profile.addressLine2, 160)];
  const address = street.some(Boolean)
    ? [
        ...street,
        text(profile.city, 80),
        [text(profile.state, 80), text(profile.pincode, 12)].filter(Boolean).join(' ') || undefined,
        text(profile.country, 60),
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const breakKind = mapped(CAREER_BREAK, profile.careerBreakType);
  const breakReason = text(profile.careerBreakReason, 300);
  const careerBreak = profile.hasCareerBreak
    ? [breakKind, breakReason].filter(Boolean).join(': ') || 'Yes'
    : undefined;
  const altEmail = text(profile.alternateEmail, 160);
  const altPhone = text(profile.alternatePhone, 40);

  const currentHeadline =
    text(profile.currentRole) && text(profile.currentCompany)
      ? `${text(profile.currentRole)} at ${text(profile.currentCompany)}`
      : text(profile.currentRole);

  const some = <T>(list: T[]) => (list.length ? list : undefined);

  const email = profile.user.email;
  const phone = text(profile.phone, 40) ?? text(profile.mobileNumber, 40) ?? '';

  return {
    fullName,
    email,
    phone,
    location,
    // A second email or phone only when it isn't the first again
    altEmail: altEmail && altEmail.toLowerCase() !== email.toLowerCase() ? altEmail : undefined,
    altPhone:
      altPhone && altPhone.replace(/\D/g, '') !== phone.replace(/\D/g, '') ? altPhone : undefined,
    pronouns: text(profile.pronouns, 30),
    address: address || undefined,
    careerBreak,
    headline: text(profile.headline, 200) ?? currentHeadline,
    experienceYears: positive(profile.experienceYears),
    ...(profile.experienceLevel
      ? { careerStage: profile.experienceLevel === 'FRESHER' ? 'FRESHER' : 'EXPERIENCED' }
      : {}),
    linkedin: links.find((l) => l.kind === 'linkedin')?.url,
    github: links.find((l) => l.kind === 'github')?.url,
    portfolio: links.find((l) => l.kind === 'portfolio')?.url,
    links: some(links),
    summary: text(profile.bio),
    experience: some(experience),
    education: some(education),
    skills: some(words(profile.skills)),
    skillLevels: some(skillLevels),
    itSkills: some(itSkills),
    certifications: some(certifications),
    projects: some(projects),
    publications: some(publications),
    patents: some(patents),
    awards: some(awards),
    volunteering: some(volunteering),
    memberships: some(memberships),
    courses: some(courses),
    testScores: some(testScores),
    languages: some(languages),
    interests: some(words(profile.interests)),
    hobbies: some(words(profile.hobbies)),
    availability: some(availability),
    personal: some(personal),
  };
}

/** The sections a resume has, for the statistics (and in the order they read). */
export function resumeSections(d: ResumeData): string[] {
  const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : !!v);
  const all: Array<[string, unknown]> = [
    ['summary', d.summary],
    ['experience', d.experience],
    ['projects', d.projects],
    ['education', d.education],
    ['skills', d.skills ?? d.skillLevels],
    ['itSkills', d.itSkills],
    ['certifications', d.certifications],
    ['publications', d.publications],
    ['patents', d.patents],
    ['awards', d.awards],
    ['volunteering', d.volunteering],
    ['memberships', d.memberships],
    ['courses', d.courses],
    ['testScores', d.testScores],
    ['languages', d.languages],
    ['interests', d.interests ?? d.hobbies],
    ['links', d.links],
    ['availability', d.availability],
    ['personal', d.personal],
  ];
  return all.filter(([, v]) => has(v)).map(([k]) => k);
}
