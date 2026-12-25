/**
 * What the candidate data desk can export: the fields, in groups
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every field is one column of an export (one cell per candidate, lists
 * joined: "Java, React"; entries joined: "Developer at Infosys (Jan 2020 –
 * Present); ..."). Dates are YYYY-MM-DD in India time, money is a plain
 * number so a spreadsheet can add it up.
 *
 * Fields in a `private` group (contact details, salary, personal details)
 * need `candidate_data.private`. Left out on purpose, whatever the grant:
 * passport numbers, references (other people's contact details), the resume
 * parser's output, notification settings, and links to the CV files (the
 * bucket serves any key it is asked for; CVs go out in the CV bundle).
 */
import type { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { schoolEntry } from '../services/resume-document';

export type Cell = string | number | null;

/** The profile and account columns every export reads. */
export const BASE_SELECT = {
  id: true,
  userId: true,
  headline: true,
  bio: true,
  gender: true,
  dob: true,
  maritalStatus: true,
  nationality: true,
  hometown: true,
  category: true,
  resume: true,
  resumeOriginalName: true,
  resumeMimeType: true,
  resumeSize: true,
  resumeUploadedAt: true,
  generatedResumeUrl: true,
  generatedResumeAt: true,
  videoResumeUrl: true,
  profileImage: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  state: true,
  pincode: true,
  country: true,
  currentLocation: true,
  preferredLocations: true,
  phone: true,
  alternatePhone: true,
  alternateEmail: true,
  experienceYears: true,
  experienceLevel: true,
  currentCompany: true,
  currentRole: true,
  currentIndustry: true,
  currentDepartment: true,
  functionalArea: true,
  currSalary: true,
  expectedSalaryMin: true,
  expectedSalaryMax: true,
  salaryCurrency: true,
  noticePeriod: true,
  servingNoticePeriod: true,
  workStatus: true,
  hasCareerBreak: true,
  careerBreakType: true,
  openToWork: true,
  preferredJobType: true,
  preferredWorkMode: true,
  preferredShift: true,
  preferredIndustries: true,
  preferredRoleCategories: true,
  dateOfAvailability: true,
  willingToRelocate: true,
  travelWillingnessPercent: true,
  highestEducationLevel: true,
  highestDegree: true,
  visaStatus: true,
  workPermitStatus: true,
  hasDrivingLicense: true,
  drivingLicenseType: true,
  ownVehicle: true,
  vehicleTypes: true,
  isVeteran: true,
  skills: true,
  languages: true,
  interests: true,
  hobbies: true,
  isPhysicallyChallenged: true,
  disabilityType: true,
  disabilityPercentage: true,
  githubProfile: true,
  linkedinProfile: true,
  portfolioUrl: true,
  stackOverflowProfile: true,
  twitterProfile: true,
  personalBlogUrl: true,
  dribbbleProfile: true,
  behanceProfile: true,
  mediumProfile: true,
  youtubeChannel: true,
  profileCompleteness: true,
  // Candidate Premium's anonymous profile (STAGE-FEATURES EP4)
  anonymousToEmployers: true,
  anonymousSince: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      firstName: true,
      lastName: true,
      email: true,
      mobileNumber: true,
      isMobileVerified: true,
      whatsappNumber: true,
      isWhatsappVerified: true,
      isEmailVerified: true,
      isActive: true,
      isSuspended: true,
      createdAt: true,
      lastLoginAt: true,
      lastActiveAt: true,
    },
  },
} satisfies Prisma.CandidateProfileSelect;

/** Columns holding lists of entries (JSON): read only for a field that shows them. */
const HEAVY_SELECT = {
  itSkills: true,
  education: true,
  experience: true,
  certifications: true,
  projects: true,
  publications: true,
  patents: true,
  awards: true,
  volunteerExperience: true,
  professionalMemberships: true,
  courses: true,
  testScores: true,
  languageProficiency: true,
  skillsWithProficiency: true,
} satisfies Prisma.CandidateProfileSelect;

type Heavy = keyof typeof HEAVY_SELECT;

const COUNT_SELECT = {
  _count: { select: { applications: true } },
} satisfies Prisma.CandidateProfileSelect;

export type CandidateRecord = Prisma.CandidateProfileGetPayload<{
  select: typeof BASE_SELECT & typeof HEAVY_SELECT & typeof COUNT_SELECT;
}>;

export const GROUPS = [
  { key: 'identity', label: 'Identity' },
  { key: 'contact', label: 'Contact details', private: true },
  { key: 'location', label: 'Location' },
  { key: 'career', label: 'Career' },
  { key: 'salary', label: 'Salary', private: true },
  { key: 'skills', label: 'Skills and languages' },
  { key: 'education', label: 'Education' },
  { key: 'achievements', label: 'Projects and achievements' },
  { key: 'preferences', label: 'Job preferences' },
  { key: 'eligibility', label: 'Eligibility' },
  { key: 'personal', label: 'Personal details', private: true },
  { key: 'cv', label: 'CV' },
  { key: 'online', label: 'Online profiles' },
  { key: 'account', label: 'Account and activity' },
] as const;

type GroupKey = (typeof GROUPS)[number]['key'];

const PRIVATE_GROUPS = new Set<GroupKey>(
  GROUPS.filter((g) => 'private' in g && g.private).map((g) => g.key)
);

export interface FieldDef {
  key: string;
  label: string;
  group: GroupKey;
  /** In the "Essentials" set */
  essential?: boolean;
  /** The JSON columns it reads */
  heavy?: Heavy[];
  /** Reads how many jobs the candidate applied to */
  counts?: boolean;
  value: (c: CandidateRecord) => Cell;
}

// ── How values read ────────────────────────────────────────────────────

const yes = (b: boolean | null | undefined): Cell => (b == null ? null : b ? 'Yes' : 'No');

/** FULL_TIME → "Full time" */
export const words = (v: string | null | undefined): string | null =>
  v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : null;

const listText = (
  v: readonly string[] | null | undefined,
  map: (s: string) => string | null = (s) => s
): string | null => {
  const out = (v ?? []).map(map).filter((s): s is string => !!s && s.trim() !== '');
  return out.length ? out.join(', ') : null;
};

const amount = (v: Prisma.Decimal | number | null | undefined): number | null =>
  v == null ? null : Number(v);

/** India is UTC+5:30 all year (no daylight saving): a fixed shift, not a locale's format. */
const IST_MS = 330 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const inIndia = (v: unknown): Date | null => {
  if (typeof v !== 'string' && !(v instanceof Date)) return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : new Date(t + IST_MS);
};

/** A date as YYYY-MM-DD, India time. */
export const day = (d: Date | string | null | undefined): string | null =>
  inIndia(d)?.toISOString().slice(0, 10) ?? null;

/** "Jan 2020", India time. */
const monthYear = (v: unknown): string | null => {
  const d = inIndia(v);
  return d ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : null;
};

type Entry = Record<string, unknown>;

/** A JSON list of entries, without anything that isn't one. */
const entries = (v: Prisma.JsonValue | null | undefined): Entry[] =>
  Array.isArray(v)
    ? (v.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e)) as Entry[])
    : [];

const str = (v: unknown): string | null =>
  typeof v === 'string'
    ? v.trim() || null
    : typeof v === 'number' && Number.isFinite(v)
      ? String(v)
      : null;

/** "Jan 2020 – Present" */
const span = (e: Entry): string | null => {
  const from = monthYear(e.startDate);
  const to = e.isCurrent === true ? 'Present' : monthYear(e.endDate);
  return from || to ? `${from ?? '?'} – ${to ?? '?'}` : null;
};

const joined = (rows: Array<string | null>): string | null => {
  const out = rows.filter((r): r is string => !!r);
  return out.length ? out.join('; ') : null;
};

/** Each entry of a JSON list as a line of text. */
const each =
  (column: Heavy, line: (e: Entry) => string | null) =>
  (c: CandidateRecord): Cell =>
    joined(entries(c[column]).map(line));

const parts = (...p: Array<string | null | undefined>) => {
  const out = p.filter((s): s is string => !!s && s.trim() !== '');
  return out.length ? out.join(', ') : null;
};

const fullName = (u: { firstName: string | null; lastName: string | null }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || null;

const base = () => (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');

const ageOn = (dob: Date | null, now: Date): number | null => {
  if (!dob) return null;
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1;
  return age >= 0 && age < 120 ? age : null;
};

// ── Labels for the values stored as codes ──────────────────────────────

export const NOTICE_LABEL: Record<string, string> = {
  IMMEDIATE: 'Immediate',
  FIFTEEN_DAYS: '15 days',
  THIRTY_DAYS: '30 days',
  SIXTY_DAYS: '60 days',
  NINETY_DAYS: '90 days',
  MORE_THAN_NINETY_DAYS: 'More than 90 days',
};

export const EDUCATION_LABEL: Record<string, string> = {
  TENTH: '10th',
  TWELFTH: '12th',
  DIPLOMA: 'Diploma',
  BACHELORS: 'Bachelor’s',
  MASTERS: 'Master’s',
  PHD: 'PhD',
  POST_DOCTORAL: 'Post-doctoral',
};

const DEGREE_LABEL: Record<string, string> = {
  BTECH_BE: 'B.Tech / B.E.',
  BSC: 'B.Sc',
  BCOM: 'B.Com',
  BARCH: 'B.Arch',
  BDES: 'B.Des',
  BPHARM: 'B.Pharm',
  DIPLOMA_ENGINEERING: 'Diploma (Engineering)',
  MSC: 'M.Sc',
  MCOM: 'M.Com',
  MBA_PGDM: 'MBA / PGDM',
  MTECH_ME: 'M.Tech / M.E.',
  PHD: 'PhD',
  ANY_GRADUATE: 'Any graduate',
  ANY_POSTGRADUATE: 'Any postgraduate',
};

/** Candidates pick from the jobs' functional areas (the code is stored). */
export const FUNCTIONAL_AREA_LABEL: Record<string, string> = {
  IT_SOFTWARE: 'IT / Software',
  IT_HARDWARE: 'IT / Hardware',
  SALES: 'Sales',
  MARKETING: 'Marketing',
  HR: 'Human Resources',
  FINANCE: 'Finance / Accounting',
  ITES_BPO: 'ITES / BPO',
  ENGINEERING: 'Engineering',
  PRODUCTION: 'Production / Manufacturing',
  PHARMA: 'Pharma / Biotech',
  BANKING: 'Banking / Insurance',
  LEGAL: 'Legal',
  MEDIA: 'Media / Entertainment',
  HOSPITALITY: 'Hospitality / Travel',
  RETAIL: 'Retail',
  LOGISTICS: 'Logistics / Supply Chain',
  EDUCATION: 'Education / Training',
  HEALTHCARE: 'Healthcare',
  REAL_ESTATE: 'Real Estate',
  OTHER: 'Other',
};

const LICENCE_LABEL: Record<string, string> = {
  TWO_WHEELER: 'Two-wheeler',
  FOUR_WHEELER: 'Four-wheeler',
  BOTH: 'Two- and four-wheeler',
  HEAVY_VEHICLE: 'Heavy vehicle',
};

/** Codes that are words (Full time) or initials kept as they are (SC, BCA). */
const label = (map: Record<string, string>, v: string | null | undefined) =>
  v ? (map[v] ?? (/^[A-Z]{2,4}$/.test(v) ? v : words(v))) : null;

// ── The fields ─────────────────────────────────────────────────────────

const now = () => new Date();

export const FIELDS: FieldDef[] = [
  // Identity
  {
    key: 'userId',
    label: 'Candidate ID',
    group: 'identity',
    essential: true,
    value: (c) => c.userId,
  },
  {
    key: 'name',
    label: 'Name',
    group: 'identity',
    essential: true,
    value: (c) => fullName(c.user),
  },
  { key: 'firstName', label: 'First name', group: 'identity', value: (c) => c.user.firstName },
  { key: 'lastName', label: 'Last name', group: 'identity', value: (c) => c.user.lastName },
  {
    key: 'headline',
    label: 'Headline',
    group: 'identity',
    essential: true,
    value: (c) => c.headline,
  },
  { key: 'summary', label: 'Summary', group: 'identity', value: (c) => c.bio },
  {
    key: 'staffLink',
    label: 'Hire Adda link (staff)',
    group: 'identity',
    value: (c) => `${base()}/super-admin/users/${c.userId}`,
  },

  // Contact details (private)
  { key: 'email', label: 'Email', group: 'contact', essential: true, value: (c) => c.user.email },
  {
    key: 'mobile',
    label: 'Mobile',
    group: 'contact',
    essential: true,
    value: (c) => c.user.mobileNumber,
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    group: 'contact',
    value: (c) => c.user.whatsappNumber ?? (c.user.isWhatsappVerified ? c.user.mobileNumber : null),
  },
  { key: 'phone', label: 'Phone (on profile)', group: 'contact', value: (c) => c.phone },
  {
    key: 'alternatePhone',
    label: 'Alternate phone',
    group: 'contact',
    value: (c) => c.alternatePhone,
  },
  {
    key: 'alternateEmail',
    label: 'Alternate email',
    group: 'contact',
    value: (c) => c.alternateEmail,
  },
  {
    key: 'address',
    label: 'Address',
    group: 'contact',
    value: (c) => parts(c.addressLine1, c.addressLine2, c.city, c.state, c.pincode, c.country),
  },
  { key: 'pincode', label: 'PIN code', group: 'contact', value: (c) => c.pincode },

  // Location
  {
    key: 'location',
    label: 'Current location',
    group: 'location',
    essential: true,
    value: (c) => c.currentLocation ?? parts(c.city, c.state),
  },
  { key: 'city', label: 'City', group: 'location', value: (c) => c.city },
  { key: 'state', label: 'State', group: 'location', value: (c) => c.state },
  { key: 'country', label: 'Country', group: 'location', value: (c) => c.country },
  {
    key: 'preferredLocations',
    label: 'Preferred locations',
    group: 'location',
    value: (c) => listText(c.preferredLocations),
  },
  {
    key: 'relocate',
    label: 'Willing to relocate',
    group: 'location',
    value: (c) => yes(c.willingToRelocate),
  },
  {
    key: 'travel',
    label: 'Travel willingness (%)',
    group: 'location',
    value: (c) => c.travelWillingnessPercent,
  },

  // Career
  {
    key: 'currentRole',
    label: 'Current role',
    group: 'career',
    essential: true,
    value: (c) => c.currentRole,
  },
  {
    key: 'currentCompany',
    label: 'Current company',
    group: 'career',
    essential: true,
    value: (c) => c.currentCompany,
  },
  { key: 'industry', label: 'Industry', group: 'career', value: (c) => c.currentIndustry },
  { key: 'department', label: 'Department', group: 'career', value: (c) => c.currentDepartment },
  {
    key: 'functionalArea',
    label: 'Functional area',
    group: 'career',
    // A code since candidates pick from the jobs' list; one typed before shows as written
    value: (c) =>
      c.functionalArea ? (FUNCTIONAL_AREA_LABEL[c.functionalArea] ?? c.functionalArea) : null,
  },
  {
    key: 'experienceYears',
    label: 'Experience (years)',
    group: 'career',
    essential: true,
    value: (c) => Math.round(c.experienceYears * 10) / 10,
  },
  {
    key: 'experienceLevel',
    label: 'Experience level',
    group: 'career',
    value: (c) => words(c.experienceLevel),
  },
  { key: 'workStatus', label: 'Work status', group: 'career', value: (c) => words(c.workStatus) },
  {
    key: 'openToWork',
    label: 'Open to work',
    group: 'career',
    essential: true,
    value: (c) => words(c.openToWork),
  },
  {
    key: 'noticePeriod',
    label: 'Notice period',
    group: 'career',
    essential: true,
    value: (c) => label(NOTICE_LABEL, c.noticePeriod),
  },
  {
    key: 'servingNotice',
    label: 'Serving notice',
    group: 'career',
    value: (c) => yes(c.servingNoticePeriod),
  },
  {
    key: 'availableFrom',
    label: 'Available from',
    group: 'career',
    value: (c) => day(c.dateOfAvailability),
  },
  {
    key: 'careerBreak',
    label: 'Career break',
    group: 'career',
    value: (c) => (c.hasCareerBreak ? (words(c.careerBreakType) ?? 'Yes') : 'No'),
  },
  {
    key: 'workHistory',
    label: 'Work history',
    group: 'career',
    heavy: ['experience'],
    value: each('experience', (e) => {
      const role = str(e.role);
      const company = str(e.company);
      const head = role && company ? `${role} at ${company}` : (role ?? company);
      if (!head) return null;
      const when = span(e);
      return `${head}${str(e.location) ? `, ${str(e.location)}` : ''}${when ? ` (${when})` : ''}`;
    }),
  },
  {
    key: 'projects',
    label: 'Projects',
    group: 'achievements',
    heavy: ['projects'],
    value: each('projects', (e) => {
      const name = str(e.name);
      return name ? `${name}${str(e.role) ? ` (${str(e.role)})` : ''}` : null;
    }),
  },

  // Salary (private)
  {
    key: 'currentSalary',
    label: 'Current salary (a year)',
    group: 'salary',
    value: (c) => amount(c.currSalary),
  },
  {
    key: 'expectedSalaryFrom',
    label: 'Expected salary from (a year)',
    group: 'salary',
    value: (c) => amount(c.expectedSalaryMin),
  },
  {
    key: 'expectedSalaryTo',
    label: 'Expected salary to (a year)',
    group: 'salary',
    value: (c) => amount(c.expectedSalaryMax),
  },
  {
    key: 'salaryCurrency',
    label: 'Salary currency',
    group: 'salary',
    value: (c) => c.salaryCurrency,
  },

  // Skills and languages
  {
    key: 'skills',
    label: 'Skills',
    group: 'skills',
    essential: true,
    value: (c) => listText(c.skills),
  },
  {
    key: 'itSkills',
    label: 'IT skills',
    group: 'skills',
    heavy: ['itSkills'],
    value: each('itSkills', (e) => {
      const tech = str(e.technology);
      return tech
        ? `${tech}${str(e.experienceYears) ? ` (${str(e.experienceYears)} yrs)` : ''}`
        : null;
    }),
  },
  {
    key: 'skillLevels',
    label: 'Skill levels',
    group: 'skills',
    heavy: ['skillsWithProficiency'],
    value: each('skillsWithProficiency', (e) => {
      const skill = str(e.skill);
      const level = words(str(e.proficiency));
      return skill ? `${skill}${level ? ` (${level.toLowerCase()})` : ''}` : null;
    }),
  },
  { key: 'languages', label: 'Languages', group: 'skills', value: (c) => listText(c.languages) },
  {
    key: 'languageLevels',
    label: 'Language levels',
    group: 'skills',
    heavy: ['languageProficiency'],
    value: each('languageProficiency', (e) => {
      const lang = str(e.language);
      const level = words(str(e.proficiency));
      return lang ? `${lang}${level ? ` (${level.toLowerCase()})` : ''}` : null;
    }),
  },

  // Education
  {
    key: 'highestEducation',
    label: 'Highest education',
    group: 'education',
    essential: true,
    value: (c) => label(EDUCATION_LABEL, c.highestEducationLevel),
  },
  {
    key: 'highestDegree',
    label: 'Highest degree',
    group: 'education',
    value: (c) => label(DEGREE_LABEL, c.highestDegree),
  },
  {
    key: 'educationHistory',
    label: 'Education',
    group: 'education',
    heavy: ['education'],
    value: each('education', (e) => {
      const school = str(e.institution);
      // 10th and 12th keep a board's code in `degree` and a stream's or a
      // medium's in `field` ("STATE_BOARD in SCIENCE"): read as the resume does
      const level = e.educationLevel === 'TENTH' || e.educationLevel === 'TWELFTH';
      let what: string | null;
      if (level) {
        const s = schoolEntry(e);
        if (!s.named && !school) return null;
        const tenth = e.educationLevel === 'TENTH';
        const inside = [s.board, tenth ? s.field : undefined].filter(Boolean).join(', ');
        what = `${s.degree}${inside ? ` (${inside})` : ''}${!tenth && s.field ? ` in ${s.field}` : ''}`;
      } else {
        const degree = str(e.degree);
        const field = str(e.field) ?? str(e.specialization);
        what = degree ? `${degree}${field ? ` in ${field}` : ''}` : field;
      }
      const head = what && school ? `${what}, ${school}` : (what ?? school);
      if (!head) return null;
      const when = span(e);
      return `${head}${when ? ` (${when})` : ''}${str(e.grade) ? ` – ${str(e.grade)}` : ''}`;
    }),
  },
  {
    key: 'certifications',
    label: 'Certifications',
    group: 'education',
    heavy: ['certifications'],
    value: each('certifications', (e) => {
      const name = str(e.name);
      if (!name) return null;
      const when = monthYear(e.issueDate);
      return `${name}${str(e.issuer) ? ` (${str(e.issuer)})` : ''}${when ? `, ${when}` : ''}`;
    }),
  },
  {
    key: 'courses',
    label: 'Courses',
    group: 'education',
    heavy: ['courses'],
    value: each('courses', (e) => {
      const name = str(e.name);
      return name ? `${name}${str(e.provider) ? ` (${str(e.provider)})` : ''}` : null;
    }),
  },
  {
    key: 'testScores',
    label: 'Test scores',
    group: 'education',
    heavy: ['testScores'],
    value: each('testScores', (e) => {
      const test = str(e.testName);
      return test ? `${test}${str(e.score) ? `: ${str(e.score)}` : ''}` : null;
    }),
  },

  // Projects and achievements
  {
    key: 'awards',
    label: 'Awards',
    group: 'achievements',
    heavy: ['awards'],
    value: each('awards', (e) => {
      const title = str(e.title);
      return title ? `${title}${str(e.issuer) ? ` (${str(e.issuer)})` : ''}` : null;
    }),
  },
  {
    key: 'publications',
    label: 'Publications',
    group: 'achievements',
    heavy: ['publications'],
    value: each('publications', (e) => {
      const title = str(e.title);
      return title ? `${title}${str(e.publisher) ? ` (${str(e.publisher)})` : ''}` : null;
    }),
  },
  {
    key: 'patents',
    label: 'Patents',
    group: 'achievements',
    heavy: ['patents'],
    value: each('patents', (e) => {
      const title = str(e.title);
      const status = words(str(e.status));
      return title ? `${title}${status ? ` (${status.toLowerCase()})` : ''}` : null;
    }),
  },
  {
    key: 'volunteering',
    label: 'Volunteering',
    group: 'achievements',
    heavy: ['volunteerExperience'],
    value: each('volunteerExperience', (e) => {
      const role = str(e.role);
      const org = str(e.organization);
      return role && org ? `${role} at ${org}` : (role ?? org);
    }),
  },
  {
    key: 'memberships',
    label: 'Memberships',
    group: 'achievements',
    heavy: ['professionalMemberships'],
    value: each('professionalMemberships', (e) => {
      const org = str(e.organization);
      return org ? `${org}${str(e.role) ? ` (${str(e.role)})` : ''}` : null;
    }),
  },
  {
    key: 'interests',
    label: 'Interests',
    group: 'achievements',
    value: (c) => listText(c.interests),
  },
  { key: 'hobbies', label: 'Hobbies', group: 'achievements', value: (c) => listText(c.hobbies) },

  // Job preferences
  {
    key: 'jobTypes',
    label: 'Job types wanted',
    group: 'preferences',
    value: (c) => listText(c.preferredJobType, words),
  },
  {
    key: 'workModes',
    label: 'Work modes wanted',
    group: 'preferences',
    value: (c) => listText(c.preferredWorkMode, words),
  },
  {
    key: 'shift',
    label: 'Shift wanted',
    group: 'preferences',
    value: (c) => words(c.preferredShift),
  },
  {
    key: 'preferredIndustries',
    label: 'Industries wanted',
    group: 'preferences',
    value: (c) => listText(c.preferredIndustries),
  },
  {
    key: 'preferredRoles',
    label: 'Roles wanted',
    group: 'preferences',
    value: (c) => listText(c.preferredRoleCategories),
  },

  // Eligibility
  { key: 'visaStatus', label: 'Visa status', group: 'eligibility', value: (c) => c.visaStatus },
  {
    key: 'workPermit',
    label: 'Work permit',
    group: 'eligibility',
    value: (c) => c.workPermitStatus,
  },
  {
    key: 'drivingLicence',
    label: 'Driving licence',
    group: 'eligibility',
    value: (c) =>
      c.hasDrivingLicense || (c.drivingLicenseType && c.drivingLicenseType !== 'NONE')
        ? (label(LICENCE_LABEL, c.drivingLicenseType === 'NONE' ? null : c.drivingLicenseType) ??
          'Yes')
        : 'No',
  },
  {
    key: 'vehicle',
    label: 'Own vehicle',
    group: 'eligibility',
    value: (c) => (c.ownVehicle ? (listText(c.vehicleTypes, words) ?? 'Yes') : 'No'),
  },
  { key: 'veteran', label: 'Veteran', group: 'eligibility', value: (c) => yes(c.isVeteran) },

  // Personal details (private)
  { key: 'dob', label: 'Date of birth', group: 'personal', value: (c) => day(c.dob) },
  { key: 'age', label: 'Age', group: 'personal', value: (c) => ageOn(c.dob, now()) },
  { key: 'gender', label: 'Gender', group: 'personal', value: (c) => words(c.gender) },
  {
    key: 'maritalStatus',
    label: 'Marital status',
    group: 'personal',
    value: (c) => words(c.maritalStatus),
  },
  { key: 'nationality', label: 'Nationality', group: 'personal', value: (c) => c.nationality },
  { key: 'hometown', label: 'Hometown', group: 'personal', value: (c) => c.hometown },
  { key: 'category', label: 'Category', group: 'personal', value: (c) => label({}, c.category) },
  {
    key: 'disability',
    label: 'Disability',
    group: 'personal',
    value: (c) =>
      c.isPhysicallyChallenged
        ? `${(c.disabilityType && c.disabilityType !== 'NONE' ? words(c.disabilityType) : null) ?? 'Yes'}${
            c.disabilityPercentage ? ` (${c.disabilityPercentage}%)` : ''
          }`
        : 'No',
  },
  { key: 'photo', label: 'Photo link', group: 'personal', value: (c) => c.profileImage },

  // CV
  {
    key: 'hasCv',
    label: 'Has CV',
    group: 'cv',
    essential: true,
    value: (c) => yes(Boolean(c.resume || c.generatedResumeUrl)),
  },
  {
    key: 'cvFileName',
    label: 'CV file name',
    group: 'cv',
    value: (c) => (c.resume ? (c.resumeOriginalName ?? 'resume') : null),
  },
  { key: 'cvUploadedAt', label: 'CV uploaded', group: 'cv', value: (c) => day(c.resumeUploadedAt) },
  {
    key: 'builtCv',
    label: 'CV built on Hire Adda',
    group: 'cv',
    value: (c) =>
      c.generatedResumeUrl
        ? `Yes${c.generatedResumeAt ? ` (${day(c.generatedResumeAt)})` : ''}`
        : 'No',
  },
  {
    key: 'videoResume',
    label: 'Video resume',
    group: 'cv',
    value: (c) => yes(Boolean(c.videoResumeUrl)),
  },

  // Online profiles
  { key: 'linkedin', label: 'LinkedIn', group: 'online', value: (c) => c.linkedinProfile },
  { key: 'github', label: 'GitHub', group: 'online', value: (c) => c.githubProfile },
  { key: 'portfolio', label: 'Portfolio', group: 'online', value: (c) => c.portfolioUrl },
  {
    key: 'otherProfiles',
    label: 'Other profiles',
    group: 'online',
    value: (c) =>
      parts(
        c.stackOverflowProfile,
        c.twitterProfile,
        c.personalBlogUrl,
        c.dribbbleProfile,
        c.behanceProfile,
        c.mediumProfile,
        c.youtubeChannel
      ),
  },

  // Account and activity
  {
    key: 'registeredAt',
    label: 'Signed up',
    group: 'account',
    essential: true,
    value: (c) => day(c.user.createdAt),
  },
  {
    key: 'lastActiveAt',
    label: 'Last active',
    group: 'account',
    value: (c) => day(c.user.lastActiveAt),
  },
  {
    key: 'lastLoginAt',
    label: 'Last signed in',
    group: 'account',
    value: (c) => day(c.user.lastLoginAt),
  },
  {
    key: 'profileUpdatedAt',
    label: 'Profile updated',
    group: 'account',
    value: (c) => day(c.updatedAt),
  },
  {
    key: 'completeness',
    label: 'Profile complete (%)',
    group: 'account',
    essential: true,
    value: (c) => c.profileCompleteness,
  },
  {
    // Their anonymous profile (STAGE-FEATURES EP4): employers see a stand-in
    key: 'anonymousToEmployers',
    label: 'Anonymous to employers',
    group: 'account',
    value: (c) => (c.anonymousToEmployers ? `Yes, since ${day(c.anonymousSince) ?? '?'}` : 'No'),
  },
  {
    key: 'emailVerified',
    label: 'Email verified',
    group: 'account',
    value: (c) => yes(c.user.isEmailVerified),
  },
  {
    key: 'mobileVerified',
    label: 'Mobile verified',
    group: 'account',
    value: (c) => yes(c.user.isMobileVerified),
  },
  {
    key: 'accountStatus',
    label: 'Account status',
    group: 'account',
    value: (c) => (c.user.isSuspended ? 'Suspended' : c.user.isActive ? 'Active' : 'Deactivated'),
  },
  {
    key: 'applications',
    label: 'Jobs applied to',
    group: 'account',
    counts: true,
    value: (c) => c._count?.applications ?? null,
  },
];

export const FIELD_BY_KEY = new Map(FIELDS.map((f) => [f.key, f]));

export const isPrivateField = (f: FieldDef) => PRIVATE_GROUPS.has(f.group);

/** Ready-made field sets; a set skips the private fields an admin can't use. */
export const PRESETS: Array<{ key: string; label: string; fields: string[] }> = [
  {
    key: 'essentials',
    label: 'Essentials',
    fields: FIELDS.filter((f) => f.essential).map((f) => f.key),
  },
  {
    key: 'recruiter',
    label: 'Recruiter sheet',
    fields: [
      'name',
      'email',
      'mobile',
      'headline',
      'currentRole',
      'currentCompany',
      'experienceYears',
      'noticePeriod',
      'location',
      'expectedSalaryFrom',
      'expectedSalaryTo',
      'skills',
      'highestEducation',
      'hasCv',
      'staffLink',
    ],
  },
  {
    key: 'contacts',
    label: 'Contact list',
    fields: ['name', 'email', 'mobile', 'whatsapp', 'location'],
  },
  { key: 'full', label: 'Everything', fields: FIELDS.map((f) => f.key) },
];

/**
 * The fields asked for, in the order of the catalogue. Unknown keys are an
 * error; private ones without the grant too (never left out quietly: the
 * file would hold less than the person thinks).
 */
export function resolveFields(
  keys: string[],
  canPrivate: boolean
): { fields: FieldDef[]; unknown: string[]; refused: string[] } {
  const wanted = new Set(keys);
  const unknown = keys.filter((k) => !FIELD_BY_KEY.has(k));
  const fields = FIELDS.filter((f) => wanted.has(f.key));
  const refused = canPrivate ? [] : fields.filter(isPrivateField).map((f) => f.key);
  return { fields, unknown, refused };
}

/** What to read for these fields: the base columns, and the JSON ones they need. */
export function selectFor(fields: FieldDef[]): Prisma.CandidateProfileSelect {
  const select: Prisma.CandidateProfileSelect = { ...BASE_SELECT };
  for (const f of fields) {
    for (const h of f.heavy ?? []) select[h] = HEAVY_SELECT[h];
    if (f.counts) Object.assign(select, COUNT_SELECT);
  }
  return select;
}
