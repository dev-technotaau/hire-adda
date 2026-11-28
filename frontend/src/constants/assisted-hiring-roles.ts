/**
 * Assisted Hiring's roles (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md)
 *
 * The words the quote form, the offer, the request and both sides' pages
 * share, as the API defines them (backend services/assisted-hiring-roles.ts):
 * levels, CTC bands (lakh a year, each suggesting a level), work modes,
 * employment types and hiring timelines, and the candidates an offer
 * suggests for a role (3 per vacancy, at least 5, at most 60 by default; the
 * figures are Assisted Hiring settings).
 */

export type AssistedHiringLevel = 'ENTRY' | 'MID' | 'SENIOR' | 'EXECUTIVE' | 'SPECIALIZED';

export const LEVELS: AssistedHiringLevel[] = ['ENTRY', 'MID', 'SENIOR', 'EXECUTIVE', 'SPECIALIZED'];

export const LEVEL_LABEL: Record<AssistedHiringLevel, string> = {
  ENTRY: 'Entry level',
  MID: 'Mid level',
  SENIOR: 'Senior',
  EXECUTIVE: 'Executive',
  SPECIALIZED: 'Specialized',
};

/** What each level means, for the form's hints */
export const LEVEL_HINT: Record<AssistedHiringLevel, string> = {
  ENTRY: 'Freshers and early careers',
  MID: 'A few years in, working independently',
  SENIOR: 'Leads work or a small team',
  EXECUTIVE: 'Heads a function or business',
  SPECIALIZED: 'A niche skill, at any salary',
};

export type CtcBandKey = '0-3' | '3-5' | '5-10' | '10-15' | '15-30' | '30-50' | '50-70' | '70+';

export const CTC_BANDS: Array<{
  key: CtcBandKey;
  label: string;
  level: AssistedHiringLevel;
}> = [
  { key: '0-3', label: 'Up to ₹3 lakh', level: 'ENTRY' },
  { key: '3-5', label: '₹3–5 lakh', level: 'ENTRY' },
  { key: '5-10', label: '₹5–10 lakh', level: 'MID' },
  { key: '10-15', label: '₹10–15 lakh', level: 'MID' },
  { key: '15-30', label: '₹15–30 lakh', level: 'SENIOR' },
  { key: '30-50', label: '₹30–50 lakh', level: 'EXECUTIVE' },
  { key: '50-70', label: '₹50–70 lakh', level: 'EXECUTIVE' },
  { key: '70+', label: '₹70 lakh and above', level: 'EXECUTIVE' },
];

export const ctcBandLabel = (key: string | null | undefined): string | null =>
  CTC_BANDS.find((b) => b.key === key)?.label ?? null;

/** The level a CTC band suggests */
export const levelForBand = (key: string | null | undefined): AssistedHiringLevel | null =>
  CTC_BANDS.find((b) => b.key === key)?.level ?? null;

export type WorkMode = 'ONSITE' | 'HYBRID' | 'REMOTE';
export const WORK_MODES: WorkMode[] = ['ONSITE', 'HYBRID', 'REMOTE'];
export const WORK_MODE_LABEL: Record<WorkMode, string> = {
  ONSITE: 'On-site',
  HYBRID: 'Hybrid',
  REMOTE: 'Remote',
};

export type EmploymentType =
  | 'FULL_TIME'
  | 'PART_TIME'
  | 'CONTRACT'
  | 'INTERNSHIP'
  | 'FREELANCE'
  | 'TEMPORARY';
export const EMPLOYMENT_TYPES: EmploymentType[] = [
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERNSHIP',
  'FREELANCE',
  'TEMPORARY',
];
export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
  TEMPORARY: 'Temporary',
};

export type HiringTimeline =
  | 'IMMEDIATE'
  | 'WITHIN_2_WEEKS'
  | 'WITHIN_A_MONTH'
  | 'WITHIN_3_MONTHS'
  | 'FLEXIBLE';
export const HIRING_TIMELINES: HiringTimeline[] = [
  'IMMEDIATE',
  'WITHIN_2_WEEKS',
  'WITHIN_A_MONTH',
  'WITHIN_3_MONTHS',
  'FLEXIBLE',
];
export const HIRING_TIMELINE_LABEL: Record<HiringTimeline, string> = {
  IMMEDIATE: 'Immediately',
  WITHIN_2_WEEKS: 'Within 2 weeks',
  WITHIN_A_MONTH: 'Within a month',
  WITHIN_3_MONTHS: 'Within 3 months',
  FLEXIBLE: 'Flexible',
};

/**
 * What the team did with a candidate before putting them forward (backend
 * SCREENING_STEPS): ticked on the shortlist, shown to the employer.
 */
export const SCREENING_STEPS = [
  'PHONE_SCREENED',
  'INTEREST_CONFIRMED',
  'CTC_CONFIRMED',
  'NOTICE_CONFIRMED',
  'LOCATION_CONFIRMED',
  'SKILLS_CHECKED',
  'CV_CHECKED',
  'INTERVIEW_AVAILABLE',
] as const;
export type ScreeningStep = (typeof SCREENING_STEPS)[number];
export const SCREENING_STEP_LABEL: Record<ScreeningStep, string> = {
  PHONE_SCREENED: 'Phone screened',
  INTEREST_CONFIRMED: 'Interested in the role',
  CTC_CONFIRMED: 'Salary expectation confirmed',
  NOTICE_CONFIRMED: 'Notice period confirmed',
  LOCATION_CONFIRMED: 'Location confirmed',
  SKILLS_CHECKED: 'Key skills checked',
  CV_CHECKED: 'CV details checked',
  INTERVIEW_AVAILABLE: 'Available for interviews',
};

/** Most roles one quote, offer or request holds */
export const MAX_ROLES = 25;
/** Most vacancies one role has */
export const MAX_VACANCIES = 500;
/** Most candidates staff may promise for one role (whatever the settings say) */
export const MAX_COMMITTED_PROFILES = 200;

/** The candidates an offer suggests for a role (the settings' rule) */
export function suggestedProfiles(
  vacancies: number,
  rule: { perVacancy: number; min: number; max: number } = { perVacancy: 3, min: 5, max: 60 },
): number {
  const v = Math.max(1, Math.floor(Number.isFinite(vacancies) ? vacancies : 1));
  return Math.min(rule.max, Math.max(rule.min, rule.perVacancy * v));
}

/** The title of a role nobody has named yet (the backend's PLACEHOLDER_ROLE) */
export const UNNAMED_ROLE_TITLE = 'To be discussed on call';

/** Most CVs in one ZIP: past it the download comes in parts (assisted-hiring-export.ts) */
export const MAX_ZIP_CVS = 100;

/**
 * "Mid level · ₹5–10 lakh · Bengaluru, Pune · Hybrid". Three places and "+2
 * more" in a list; `allLocations` on a page that shows the whole quote.
 */
export function roleDetail(
  role: {
    level?: AssistedHiringLevel | null;
    ctcBand?: string | null;
    locations?: string[] | null;
    workMode?: string | null;
  },
  opts: { allLocations?: boolean } = {},
): string {
  const places = role.locations ?? [];
  return [
    role.level ? LEVEL_LABEL[role.level] : null,
    ctcBandLabel(role.ctcBand),
    places.length
      ? opts.allLocations || places.length <= 3
        ? places.join(', ')
        : `${places.slice(0, 3).join(', ')} +${places.length - 3} more`
      : null,
    role.workMode && role.workMode in WORK_MODE_LABEL
      ? WORK_MODE_LABEL[role.workMode as WorkMode]
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

// ── What the quote form sends and the offer sells ──

/** One role on the employer's quote form */
export interface QuoteRole {
  title: string;
  vacancies: number;
  level: AssistedHiringLevel;
  ctcBand: CtcBandKey;
  locations: string[];
  workMode?: WorkMode;
  employmentType?: EmploymentType;
  experienceMin?: number;
  experienceMax?: number;
  skills: string[];
  notes?: string;
}

/** Everything an Assisted Hiring quote asks besides the contact details */
export interface AssistedHiringRequirements {
  roles: QuoteRole[];
  hiringTimeline: HiringTimeline;
  industry?: string;
  companyWebsite?: string;
  companyCity?: string;
}

/** One role an offer sells, with the candidates it promises */
export interface OfferRole {
  title: string;
  vacancies: number;
  level?: AssistedHiringLevel | null;
  ctcBand?: CtcBandKey | null;
  profilesCommitted: number;
}
