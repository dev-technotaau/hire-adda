import type { AnonymousRowFields } from './anonymous-profile';
/**
 * A candidate's fit for a job, as the match engine scores it (backend
 * matching/score.ts, 19 Nov 2026). The same score on both sides: the
 * candidate's "86% match" on a job is the employer's on the candidate.
 */
export type MatchLabel = 'Excellent' | 'Strong' | 'Good' | 'Fair' | 'Low';

/** What a card shows. */
export interface MatchSummary {
  /** 0–100 */
  score: number;
  label: MatchLabel;
  /** What fits, most telling first */
  reasons: string[];
  /** What doesn't */
  gaps: string[];
  /** The job's skills the candidate has */
  matchedSkills: string[];
  /** The job's skills the candidate doesn't list */
  missingSkills: string[];
}

export type MatchDimensionKey =
  | 'role'
  | 'skills'
  | 'experience'
  | 'location'
  | 'domain'
  | 'salary'
  | 'jobType'
  | 'workMode'
  | 'education';

export interface MatchDimension {
  key: MatchDimensionKey;
  label: string;
  weight: number;
  /** 0–1; null when the job or profile doesn't say */
  score: number | null;
}

/** A job page's full match. */
export interface MatchDetail extends MatchSummary {
  /** How much of the score's weight was known, 0–1 */
  confidence: number;
  dimensions: MatchDimension[];
}

/** Something the profile could add for better matches. */
export interface ProfileGap {
  key: string;
  label: string;
}

/** The recommendations feed's notes. */
export interface RecommendationMeta {
  /** The lowest match shown */
  minMatch: number;
  profileGaps: ProfileGap[];
  /** What the matches were read from */
  basis?: { roles: string[]; skills: number; places: string[] };
}

/** Why a candidate turned a recommended job down. */
export type DismissReason = 'ROLE' | 'LOCATION' | 'SALARY' | 'COMPANY' | 'SENIORITY' | 'OTHER';

/**
 * How a company's open jobs fit a candidate (the companies search, 20 Nov
 * 2026): its best job's match and how many of its jobs fit.
 */
export interface CompanyFit {
  /** Its best job's match, 0–100 */
  score: number;
  label: MatchLabel;
  /** Its open jobs that fit them, of those looked at */
  fitting: number;
  /** More may fit (only its likeliest few were looked at) */
  more: boolean;
  /** The job that fits best */
  job: { id: string; slug: string | null; title: string };
}

// ── Candidate Premium (20 Nov 2026; backend matching/coach.ts) ─────────

export type CheckStatus = 'met' | 'partly' | 'missing' | 'unknown';

export type CheckGroup =
  | 'role'
  | 'skills'
  | 'niceSkills'
  | 'experience'
  | 'location'
  | 'pay'
  | 'jobType'
  | 'workMode'
  | 'education'
  | 'field'
  | 'notice'
  | 'shift'
  | 'licence'
  | 'languages';

/** One thing a job asks, against the profile. */
export interface RequirementCheck {
  group: CheckGroup;
  /** What the job asks ("React", "2–5 years", "Pune") */
  label: string;
  status: CheckStatus;
  /** What they have, or how to find out */
  detail?: string;
}

/** Where on the profile a step is made. */
export type ProfileSection =
  | 'skills'
  | 'roles'
  | 'locations'
  | 'salary'
  | 'jobTypes'
  | 'workModes'
  | 'notice'
  | 'languages'
  | 'licence'
  | 'shift'
  | 'education'
  | 'experience';

/** A step that would lift a match: a profile change (if true), or what no edit changes. */
export interface CoachStep {
  id: string;
  kind: 'profile' | 'gap';
  title: string;
  detail: string;
  /** The score with this step made; null when it can't be known */
  projected: number | null;
  gain: number;
  section?: ProfileSection;
  /** The field in that section to bring into view (the career stage) */
  focus?: string;
  /** A page that helps with a gap */
  action?: { label: string; href: string };
}

/** What holds a match down, in words. */
export interface CoachBlocker {
  key: string;
  /** The most the match can be while it holds */
  cap: number;
  text: string;
}

export type VerdictKind = 'APPLY' | 'APPLY_WITH_NOTE' | 'STRETCH' | 'NOT_A_FIT';

export interface CoachVerdict {
  kind: VerdictKind;
  title: string;
  detail: string;
}

/** The match coach for one job. */
export interface MatchCoach {
  score: number;
  label: MatchLabel;
  verdict: CoachVerdict;
  checklist: RequirementCheck[];
  blockers: CoachBlocker[];
  steps: CoachStep[];
  /** The match with every profile step made, when higher */
  bestCase: number | null;
  /** An application note from what fits */
  note: string;
}

/** Where an applicant's match sits among a job's applicants: a band, never a count. */
export type StandingBand = 'TOP_10' | 'TOP_25' | 'TOP_50' | 'LOWER_HALF';

export interface ApplicantStanding {
  band: StandingBand | null;
  /** Too few scored applicants yet to say */
  tooFew: boolean;
  /**
   * Among applicants at their stage (STAGE-FEATURES FP3, EP3): freshers among
   * freshers, the rest among similar years; with their stage's toolkit
   */
  peers?: { label: string; band: StandingBand | null; tooFew: boolean };
}

/** Candidate Premium's matching for their career stage (FP1, EP2) */
export interface StageCoach {
  /** Switched on for the site (Super Admin → Career Stage → Settings) */
  enabled?: boolean;
  stage: 'FRESHER' | 'EXPERIENCED';
  locked: boolean;
  fresherSkills: (SkillGapReport & { city: string | null }) | null;
  nextLevel:
    | (SkillGapReport & {
        band: { label: 'JUNIOR' | 'MID' | 'SENIOR' | 'LEAD'; min: number; max: number | null };
      })
    | null;
}

/** A job page's coach answer: the match, and the coach (Premium) or its preview. */
export interface JobCoachData {
  match: MatchDetail;
  coach?: MatchCoach;
  standing?: ApplicantStanding | null;
  /** A free plan: how many steps there are and how high they reach */
  preview?: { steps: number; bestCase: number | null };
}

/** What a target role's open jobs ask that a candidate doesn't list. */
export interface SkillGapReport {
  role: string | null;
  jobs: number;
  skills: Array<{ name: string; share: number; opens: number }>;
  strengths: string[];
}

export type MatchPriority =
  | 'pay'
  | 'remote'
  | 'nearby'
  | 'growth'
  | 'skills'
  | 'fresh'
  | 'easyApply';

export interface MatchPrioritiesData {
  priorities: MatchPriority[];
  options: Array<{ key: MatchPriority; label: string; hint: string }>;
  max: number;
  /** In use: they hold Candidate Premium's smart ranking */
  active: boolean;
}

/** A Premium search's "one step away" hint on a job. */
export interface OneStepHint {
  title: string;
  detail: string;
  projected: number | null;
}

/** A search offered to a candidate on the job search ("Searches for you"). */
export interface SuggestedSearch {
  /** The words */
  q: string;
  /** Where, when somewhere */
  location?: string;
  /** Remote jobs */
  remote?: boolean;
  /** A role they want or do, or a search of their own */
  kind: 'role' | 'recent';
}

// ── The employer plans' matching (20 Nov 2026) ─────────────────────────

/** A change the employer could make to a job. */
export type JobChangeKind =
  | 'experience'
  | 'skill'
  | 'remote'
  | 'hybrid'
  | 'place'
  | 'pay'
  | 'education'
  | 'notice'
  | 'licence'
  | 'languages';

export type EmployerVerdictKind = 'SHORTLIST' | 'CONSIDER' | 'STRETCH' | 'NOT_A_FIT';

export interface EmployerVerdict {
  kind: EmployerVerdictKind;
  title: string;
  detail: string;
}

/** A change to the job, scored for one person. */
export interface ScoredChange {
  id: string;
  kind: JobChangeKind;
  title: string;
  detail: string;
  projected: number;
  gain: number;
}

/** One person against one job, as the employer reads it. */
export interface ApplicantBreakdown {
  score: number;
  label: MatchLabel;
  confidence: number;
  verdict: EmployerVerdict;
  checklist: RequirementCheck[];
  blockers: CoachBlocker[];
  strengths: string[];
  concerns: string[];
  oneChange: ScoredChange | null;
}

/** The breakdown as a plan without it sees it. */
export interface BreakdownPreview {
  score: number;
  label: MatchLabel;
  reasons: string[];
  gap: string | null;
  checks: { met: number; partly: number; missing: number };
}

/** The job's plan: 2 Premium, 1 Standard, 0 neither. */
export type JobPlanTier = 0 | 1 | 2;

export interface BreakdownData {
  /** The match stored when they applied (an application) */
  appliedScore?: number | null;
  breakdown?: ApplicantBreakdown;
  preview?: BreakdownPreview;
}

export interface BreakdownMeta {
  full: boolean;
  tier?: JobPlanTier;
  job?: { id: string; title: string };
}

export type PoolLimitKey =
  | 'experience'
  | 'location'
  | 'salary'
  | 'workMode'
  | 'jobType'
  | 'education'
  | 'skills'
  | 'notice'
  | 'licence'
  | 'languages';

export interface PoolLimit {
  key: PoolLimitKey;
  share: number;
  text: string;
}

/** A change to the job, scored over its whole talent pool. */
export interface PoolChange {
  id: string;
  kind: JobChangeKind;
  title: string;
  detail: string;
  strongGain: number;
  goodGain: number;
  lifted: number;
}

export interface RoleMarket {
  people: number;
  topSkills: Array<{ name: string; share: number }>;
  rareSkills: string[];
  years: { p25: number; median: number; p75: number } | null;
  pay: { p25: number; median: number; p75: number } | null;
  joinSoonShare: number | null;
}

/** The job coach: a job against its talent pool. */
export interface JobCoachReport {
  pool: number;
  capped: boolean;
  bands: { strong: number; good: number; fair: number };
  limits: PoolLimit[];
  changes: PoolChange[];
  market: RoleMarket | null;
  /** The pay similar live jobs at other companies show (the middle half, a year) */
  jobPay: { p25: number; p75: number } | null;
  notes: string[];
  headline: string;
  closeFits: number;
}

export interface EmployerCoachData {
  coach?: JobCoachReport;
  preview?: { headline: string; changes: number };
}

export interface EmployerCoachMeta {
  full: boolean;
  tier?: JobPlanTier;
}

/** A close fit: someone one change to the job lifts to a good match. */
export interface CloseFitCandidate extends AnonymousRowFields {
  id: string;
  userId: string;
  headline: string | null;
  currentRole: string | null;
  currentCompany: string | null;
  experienceYears: number;
  skills: string[];
  currentLocation: string | null;
  matchScore: number;
  projected: number;
  change: { id: string; kind: JobChangeKind; title: string };
  contactUnlocked?: boolean;
  user?: { firstName: string | null; lastName: string | null };
}

export interface CloseFitsData {
  items: CloseFitCandidate[];
  total: number;
  locked?: boolean;
}

export type HiringPriority =
  | 'joinSoon'
  | 'nearby'
  | 'withinBudget'
  | 'experienced'
  | 'verified'
  | 'recentlyActive'
  | 'mustHaves';

export interface HiringPrioritiesData {
  priorities: HiringPriority[];
  options: Array<{ key: HiringPriority; label: string; hint: string }>;
  max: number;
  /** In use: the job's plan, or the account's, has hiring priorities */
  active: boolean;
}

export type BenchmarkBand = 'TOP_10' | 'TOP_25' | 'TOP_50' | 'LOWER_HALF';

export interface BenchmarkMeasure {
  key: 'pay' | 'experience' | 'skills' | 'quality' | 'interest';
  label: string;
  band: BenchmarkBand | null;
  tooFew: boolean;
  /** higher: a higher band is better for the job; demanding: a higher band asks more */
  reads: 'higher' | 'demanding';
  text: string;
  typical?: string;
  tip?: string;
}

export interface JobBenchmark {
  similar: 'FEW' | 'SOME' | 'MANY';
  where: string;
  measures: BenchmarkMeasure[];
}

/** The form's fields the job coach reads while a job is written. */
export interface JobDraftCoachFields {
  jobId?: string;
  title: string;
  /** The job's Role (28 Nov 2026): another name for it, read as the title */
  role?: string | null;
  roleCategory?: string | null;
  department?: string | null;
  skillsRequired?: string[];
  niceToHaveSkills?: string[];
  location?: string | null;
  additionalLocations?: string[];
  workMode?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  experienceLevel?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryType?: string | null;
  salaryDisclosed?: boolean | null;
  currency?: string | null;
  type?: string | null;
  functionalArea?: string | null;
  industry?: string | null;
  educationRequired?: string | null;
  specificDegrees?: string[];
  shiftType?: string | null;
  noticePeriodPreference?: string[];
  languagesRequired?: Array<{ language: string }>;
  drivingLicenseRequired?: string | null;
}
