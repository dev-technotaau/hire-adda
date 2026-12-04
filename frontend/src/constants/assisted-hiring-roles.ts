/**
 * Assisted Hiring's roles (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md)
 *
 * The words the quote form, the offer, the request and both sides' pages
 * share, as the API defines them (backend services/assisted-hiring-roles.ts):
 * levels, CTC bands (lakh a year, each suggesting a level), work modes,
 * employment types and hiring timelines, and the candidates an offer
 * suggests for a role, by its level and vacancies (the figures are Assisted
 * Hiring settings, read from the API).
 *
 * A level and a band also check each other (30 Nov 2026): the band suggests
 * the level until someone chooses one, and a pair that rarely goes together
 * is worth a second look, though never refused.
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

/** A role of each level, in a sentence */
export const LEVEL_PHRASE: Record<AssistedHiringLevel, string> = {
  ENTRY: 'an entry-level role',
  MID: 'a mid-level role',
  SENIOR: 'a senior role',
  EXECUTIVE: 'an executive role',
  SPECIALIZED: 'a specialized role',
};

export type CtcBandKey = '0-3' | '3-5' | '5-10' | '10-15' | '15-30' | '30-50' | '50-70' | '70+';

export const CTC_BANDS: Array<{
  key: CtcBandKey;
  label: string;
  /** Its ends, in lakh a year (null: no upper end) */
  min: number;
  max: number | null;
  level: AssistedHiringLevel;
}> = [
  { key: '0-3', label: 'Up to ₹3 lakh', min: 0, max: 3, level: 'ENTRY' },
  { key: '3-5', label: '₹3–5 lakh', min: 3, max: 5, level: 'ENTRY' },
  { key: '5-10', label: '₹5–10 lakh', min: 5, max: 10, level: 'MID' },
  { key: '10-15', label: '₹10–15 lakh', min: 10, max: 15, level: 'MID' },
  { key: '15-30', label: '₹15–30 lakh', min: 15, max: 30, level: 'SENIOR' },
  { key: '30-50', label: '₹30–50 lakh', min: 30, max: 50, level: 'EXECUTIVE' },
  { key: '50-70', label: '₹50–70 lakh', min: 50, max: 70, level: 'EXECUTIVE' },
  { key: '70+', label: '₹70 lakh and above', min: 70, max: null, level: 'EXECUTIVE' },
];

export const ctcBandLabel = (key: string | null | undefined): string | null =>
  CTC_BANDS.find((b) => b.key === key)?.label ?? null;

/** The level a CTC band suggests */
export const levelForBand = (key: string | null | undefined): AssistedHiringLevel | null =>
  CTC_BANDS.find((b) => b.key === key)?.level ?? null;

/** A level or band as a form holds it: '' or nothing until one is chosen */
type MaybeLevel = AssistedHiringLevel | '' | null | undefined;
type MaybeBand = CtcBandKey | '' | null | undefined;

/**
 * A role read back (from a quote or a request) whose level someone chose:
 * it isn't just the one its band suggests. A new role starts as not chosen.
 */
export const levelWasChosen = (level: MaybeLevel, ctcBand: MaybeBand): boolean =>
  Boolean(level) && level !== levelForBand(ctcBand);

/**
 * The level once a band is picked, on the quote form and the team's forms
 * alike: the band's own, unless someone chose a level. Clearing the band
 * leaves the level as it is.
 */
export const levelAfterBand = <L extends MaybeLevel>(
  level: L,
  chosen: boolean,
  ctcBand: MaybeBand,
): L | AssistedHiringLevel => (chosen && level ? level : (levelForBand(ctcBand) ?? level));

/** How high each level is (Specialized has no place: a niche skill is paid at any salary) */
const LEVEL_STEP: Partial<Record<AssistedHiringLevel, number>> = {
  ENTRY: 0,
  MID: 1,
  SENIOR: 2,
  EXECUTIVE: 3,
};

/**
 * A level and a band that rarely go together: the level the band suggests is
 * two or more steps from it. Gives back that suggestion, or null when they
 * fit, one is missing or the role is Specialized. So: Entry from ₹15 lakh,
 * Mid from ₹30 lakh, Senior up to ₹5 lakh and Executive below ₹15 lakh.
 *
 * Only ever "please check", never a refusal: the same pay can be a fresher's
 * in one company and a senior's in another.
 */
export function levelMismatch(level: MaybeLevel, ctcBand: MaybeBand): AssistedHiringLevel | null {
  const suggested = levelForBand(ctcBand);
  if (!level || !suggested) return null;
  const chosenStep = LEVEL_STEP[level];
  const suggestedStep = LEVEL_STEP[suggested];
  if (chosenStep === undefined || suggestedStep === undefined) return null;
  return Math.abs(chosenStep - suggestedStep) >= 2 ? suggested : null;
}

/** A band as a brief's salary range, in lakh a year ("Up to ₹3 lakh" has no lower end) */
export function bandSalary(ctcBand: MaybeBand): { ctcMin: number | null; ctcMax: number | null } {
  const band = CTC_BANDS.find((b) => b.key === ctcBand);
  return { ctcMin: band?.min || null, ctcMax: band?.max ?? null };
}

/**
 * A brief's salary goes outside the band the role was sold on: a note as it
 * is written, and a flag for the team. A role without a band has nothing to
 * compare.
 */
export function salaryOutsideBand(role: {
  ctcBand: MaybeBand;
  ctcMin: number | null;
  ctcMax: number | null;
}): boolean {
  const band = CTC_BANDS.find((b) => b.key === role.ctcBand);
  if (!band) return false;
  return [role.ctcMin, role.ctcMax].some(
    (n) => n !== null && (n < band.min || (band.max !== null && n > band.max)),
  );
}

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

/**
 * How many candidates a role gets (Settings → Assisted Hiring → Candidates
 * per role): so many a vacancy and at least so many, by its level (30 Nov
 * 2026: one pair for every level before).
 */
export interface ProfileRule {
  /** Left out by an API from before levels counted */
  byLevel?: Record<AssistedHiringLevel, { perVacancy: number; min: number }>;
  /** A role with no level, nor a band that suggests one */
  perVacancy: number;
  min: number;
  /** Any role */
  max: number;
}

/**
 * The settings as they start, for the team's forms until the API's arrive.
 * Employers are only ever shown the API's.
 */
export const DEFAULT_PROFILE_RULE: Required<ProfileRule> = {
  byLevel: {
    ENTRY: { perVacancy: 3, min: 5 },
    MID: { perVacancy: 3, min: 5 },
    SENIOR: { perVacancy: 2, min: 3 },
    EXECUTIVE: { perVacancy: 2, min: 3 },
    SPECIALIZED: { perVacancy: 2, min: 3 },
  },
  perVacancy: 3,
  min: 5,
  max: 60,
};

interface RoleSize {
  vacancies: number;
  level?: MaybeLevel;
  ctcBand?: MaybeBand;
}

/** The level a role's candidates go by (its own, else its band's), and that level's figures */
export function ruleForRole(role: Omit<RoleSize, 'vacancies'>, rule: ProfileRule) {
  const level = role.level || levelForBand(role.ctcBand);
  const own = level ? rule.byLevel?.[level] : undefined;
  return {
    level: own ? level : null,
    perVacancy: own?.perVacancy ?? rule.perVacancy,
    min: own?.min ?? rule.min,
  };
}

/** The candidates an offer suggests for a role (backend suggestedProfiles) */
export function suggestedProfiles(role: RoleSize, rule: ProfileRule): number {
  const { perVacancy, min } = ruleForRole(role, rule);
  const v = Math.max(1, Math.floor(Number.isFinite(role.vacancies) ? role.vacancies : 1));
  return Math.min(rule.max, Math.max(min, perVacancy * v));
}

/** "2 per vacancy, at least 3 for a senior role": where a suggestion comes from */
export function ruleText(role: Omit<RoleSize, 'vacancies'>, rule: ProfileRule): string {
  const { level, perVacancy, min } = ruleForRole(role, rule);
  return `${perVacancy} per vacancy, at least ${min}${level ? ` for ${LEVEL_PHRASE[level]}` : ''}`;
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
  /**
   * Staff only (30 Nov 2026): the quote's role its brief starts from, by its
   * place on the quote; null: a blank brief
   */
  quoteRole?: number | null;
}
