/**
 * The cards for a candidate's career stage (backend services/stage-insights.service.ts;
 * docs/candidate-career-stage/STAGE-FEATURES.md, 27 Nov 2026).
 */

export interface StageBand {
  label: 'JUNIOR' | 'MID' | 'SENIOR' | 'LEAD';
  min: number;
  max: number | null;
}

export interface StageInsights {
  stage: 'FRESHER' | 'EXPERIENCED';
  detail: 'STUDENT' | 'GRADUATE' | 'EXPERIENCED' | 'RETURNING';
  years: number;
  /** The role the cards are about */
  role: string | null;
  city: string | null;
  /** F2 / E3: what open jobs at their stage ask for */
  skills: {
    scope: 'ENTRY' | 'LEVEL';
    band: StageBand | null;
    /** False: too few jobs in their role, so all roles at their stage */
    roleMatched: boolean;
    jobs: number;
    top: Array<{ name: string; share: number; have: boolean }>;
    haveOfTop5: number;
  } | null;
  /** F3: companies with the most fresher jobs in their city */
  companies: {
    roleMatched: boolean;
    list: Array<{
      id: string;
      name: string;
      slug: string | null;
      logo: string | null;
      openings: number;
      following: boolean;
    }>;
  } | null;
  /** How many jobs each stage list holds (null: not their stage) */
  counts: {
    fresherFriendly: number | null;
    atLevel: number | null;
    returners: number | null;
    /** H2: jobs that take their notice period (null: none on their profile) */
    noticeMine: number | null;
    /** H3: jobs open to their degree, field or batch (null: none on their profile) */
    openToMe: number | null;
  };
  /** H1: walk-in drives not yet over near them (null: no place on their profile) */
  walkIns: {
    near: { latitude: number; longitude: number; km: number } | null;
    city: string | null;
    list: Array<{
      id: string;
      slug: string | null;
      title: string;
      companyName: string | null;
      location: string;
      startDate: string | null;
      endDate: string | null;
      time: string | null;
      venue: string | null;
      distanceKm: number | null;
    }>;
  } | null;
  /**
   * The features Super Admin has switched on (Career Stage → Settings;
   * backend stage-settings.service.ts). A card whose switch is off shows nothing.
   */
  enabled?: Partial<Record<StageFeatureSwitch, boolean>>;
  prompts: {
    /** Their current employer, when they haven't hidden their profile from it (E2) */
    hideFromEmployer: string | null;
    /** Employed and not marked as serving notice (E4) */
    servingNotice: boolean;
    lastWorkingDayMissing: boolean;
    careerBreak: boolean;
  };
}

/** What a band of years is called on the cards. */
export const STAGE_BAND_LABEL: Record<StageBand['label'], string> = {
  JUNIOR: 'junior',
  MID: 'mid-level',
  SENIOR: 'senior',
  LEAD: 'lead',
};

/** The career-stage features' switches (backend services/stage-settings.service.ts) */
export type StageFeatureSwitch =
  | 'stageLists'
  | 'skillsCard'
  | 'fresherCompanies'
  | 'walkIns'
  | 'payInsights'
  | 'stageAlerts'
  | 'stageCoach'
  | 'projectBriefs'
  | 'interviewPrep'
  | 'anonymousProfile';

/** Candidate Premium's stage alerts (backend services/stage-alerts.service.ts) */
export type StageAlertKind = 'WALK_IN' | 'NOTICE' | 'ELIGIBLE';

export interface StageAlertsState {
  /** Switched on for the site (Super Admin → Career Stage → Settings) */
  enabled?: boolean;
  entitled: boolean;
  kinds: Array<{
    kind: StageAlertKind;
    name: string;
    on: boolean;
    /** What the profile needs before it can run */
    needs: string | null;
    alertId: string | null;
  }>;
}

/** Pay for their role and level (backend services/pay-insights.service.ts; F5, H4) */
export interface PayRange {
  jobs: number;
  /** Rupees a year: the 25th percentile, the median, the 75th */
  low: number;
  median: number;
  high: number;
  fromDescription: number;
}

export type PayPosition = 'BELOW' | 'LOWER_MIDDLE' | 'UPPER_MIDDLE' | 'ABOVE';

export interface PayInsights {
  /** Switched on for the site (Super Admin → Career Stage → Settings) */
  enabled?: boolean;
  stage: 'FRESHER' | 'EXPERIENCED';
  level: string;
  role: string | null;
  city: string | null;
  benchmark:
    | (PayRange & { scope: 'ROLE_LEVEL_CITY' | 'ROLE_LEVEL' | 'AREA_LEVEL'; area: string | null })
    | null;
  /** Null: not on Premium's Pay insights */
  premium: {
    byPlace: Array<PayRange & { place: string }>;
    bySize: Array<PayRange & { size: string }>;
    position: { pay: number; basis: 'CURRENT' | 'EXPECTED'; where: PayPosition } | null;
  } | null;
}

/** First-job interview prep (backend services/career-content.service.ts; FP4) */
export interface InterviewQuestion {
  id: string;
  question: string;
  whyAsked: string | null;
  howToAnswer: string;
}

export interface InterviewPrep {
  /** Switched on (super admin Settings) */
  enabled: boolean;
  /** It's for a first job: false for an experienced candidate, and nothing else is filled */
  fresher: boolean;
  /** A fresher without the fresher toolkit */
  locked: boolean;
  /** Their role family, from the role they want */
  family: string | null;
  families: Array<{ key: string; label: string; count: number }>;
  hrRound: InterviewQuestion[];
  roleQuestions: InterviewQuestion[];
  /** "Tell me about yourself", from their profile; the parts it lacks */
  intro: { text: string; missing: string[] } | null;
}

/** An approved project brief for a missing skill (FP2) */
export interface ProjectBrief {
  skill: string;
  title: string;
  body: string;
  resumeLine: string | null;
  timeNeeded: string | null;
}
