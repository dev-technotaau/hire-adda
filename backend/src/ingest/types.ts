import type {
  EducationLevel,
  ExperienceLevel,
  FunctionalArea,
  IngestOperation,
  JobSourceKind,
  JobSourceMedium,
  JobType,
  SalaryType,
  WorkMode,
} from '@prisma/client';

/**
 * Shared shapes of the external jobs engine
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A connector reads its source and yields `RawJob`s: the item exactly as
 * fetched (`raw`, kept in the warehouse) plus the fields it could read,
 * under common names (`fields`). The pipeline turns each into one
 * `NormalisedJob`, the single internal shape every later stage reads
 * (external-jobs-free-routes-scope.md §3.3–§3.4; master §6.2–§6.3).
 */

/** One place a job is in, as the source gives it. */
export interface RawLocation {
  text?: string | null;
  city?: string | null;
  region?: string | null;
  /** ISO code or country name */
  country?: string | null;
  postalCode?: string | null;
  /** The workplace within the city (a branch, an office), shown before it: "Dadar (East)" */
  site?: string | null;
  /** The source's own id for that workplace (connectors/oracle-workplace.ts) */
  siteKey?: string | null;
}

/** What a connector could read from one item, under common names. */
export interface RawJobFields {
  title?: string | null;
  companyName?: string | null;
  /** The employer's own site or careers page (never the ATS host) */
  companyWebsite?: string | null;
  companyLogoUrl?: string | null;
  companyIndustry?: string | null;
  companySize?: string | null;
  /** HTML (descriptionIsHtml) or plain text */
  description?: string | null;
  descriptionIsHtml?: boolean;
  /** The source gives a snippet, not the full text */
  snippetOnly?: boolean;
  /** An official notice charges an application fee: no JobPosting markup (§8) */
  applicationFeeCharged?: boolean;
  requirements?: string | null;
  benefits?: string | null;
  locations?: RawLocation[];
  /** Explicit remote flag, when the source has one */
  remote?: boolean | null;
  /** "remote" | "hybrid" | "onsite", in the source's words */
  workplaceType?: string | null;
  employmentType?: string | null;
  department?: string | null;
  category?: string | null;
  team?: string | null;
  industry?: string | null;
  experienceText?: string | null;
  experienceLevel?: string | null;
  educationText?: string | null;
  salaryText?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  /** "year" | "month" | "hour" | "day" | "week", in the source's words */
  salaryPeriod?: string | null;
  /** Adzuna's salary_is_predicted and the like: such salaries are never used */
  salaryPredicted?: boolean;
  skills?: string[];
  /** ISO 8601 or epoch ms */
  postedAt?: string | number | Date | null;
  updatedAt?: string | number | Date | null;
  /** A real deadline: an explicit expiry, application deadline or last date */
  expiresAt?: string | number | Date | null;
  applyUrl?: string | null;
  /** The posting at the source */
  sourceUrl?: string | null;
  /** Aggregator items: the declared original source (employer, ATS or board) */
  originalSource?: string | null;
  openings?: number | null;
  referenceCode?: string | null;
  isWalkIn?: boolean;
  walkInVenue?: string | null;
  walkInStartDate?: string | Date | null;
  walkInEndDate?: string | Date | null;
  walkInTime?: string | null;
  /** The source says this job is closed (push API close, a status field) */
  closed?: boolean;
}

/** One item as a connector yields it. */
export interface RawJob {
  /** The source's own id; when absent the pipeline derives a stable one */
  externalId?: string | null;
  /** The item as fetched, kept in the warehouse */
  raw: unknown;
  fields: RawJobFields;
  /**
   * The source still lists the job, but its details weren't read this run
   * (Workday reads a known job's page once a week, not at every run). A live
   * record of the run's board is kept as seen, as it stands; anything else is
   * passed over, so a connector reads the details of every job it doesn't hold.
   */
  listedOnly?: boolean;
  /**
   * The id the source gave this job before its ids changed form: Oracle's bare
   * requisition number, before 18 Nov 2026 (connectors/partners.ts
   * oracleJobKey). A record of the run's board stored under it moves to the
   * new id when the job is next seen; another board's stays for its own board.
   */
  formerExternalId?: string;
}

/** The single internal shape of a job (stored as the record's `normalised`). */
export interface NormalisedJob {
  externalId: string;
  title: string;
  companyName: string;
  /** Registrable domain of the employer's own site, when known */
  companyDomain: string | null;
  companyWebsite: string | null;
  companyLogoUrl: string | null;
  companyIndustry: string | null;
  companySize: string | null;
  /** Sanitised to the allow-list; PII scrubbed */
  descriptionHtml: string;
  descriptionText: string;
  snippetOnly: boolean;
  requirements: string | null;
  benefits: string | null;
  /** Display text, e.g. "Bengaluru, Karnataka" or "Remote (India)" */
  location: string;
  city: string | null;
  /** Indian state or territory */
  region: string | null;
  country: 'IN';
  /**
   * The workplace within the city where the source names one (a branch, an
   * office), already in `location`; and the source's id for it, which tells
   * one branch's opening from another's (dedupe/resolve.ts). Left out of the
   * content hash. Absent on records stored before 18 Nov 2026 until filled in.
   */
  site?: string | null;
  siteKey?: string | null;
  additionalLocations: string[];
  isRemote: boolean;
  workMode: WorkMode | null;
  latitude: number | null;
  longitude: number | null;
  jobType: JobType;
  jobTypeKnown: boolean;
  experienceMin: number;
  experienceMax: number | null;
  experienceLevel: ExperienceLevel | null;
  experienceKnown: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryType: SalaryType | null;
  currency: string;
  salaryDisclosed: boolean;
  functionalArea: FunctionalArea | null;
  department: string | null;
  roleCategory: string | null;
  industry: string | null;
  skills: string[];
  educationRequired: EducationLevel | null;
  /** ISO strings, so the shape round-trips through JSON */
  sourcePostedAt: string | null;
  sourceUpdatedAt: string | null;
  sourceExpiresAt: string | null;
  applyUrl: string;
  /** Registrable domain of the apply URL */
  applyHost: string;
  sourceUrl: string;
  originalSource: string | null;
  isWalkIn: boolean;
  walkInVenue: string | null;
  walkInStartDate: string | null;
  walkInEndDate: string | null;
  walkInTime: string | null;
  numberOfOpenings: number | null;
  referenceCode: string | null;
  /** PII_SCRUBBED, SNIPPET_ONLY, EXPERIENCE_UNKNOWN, JOBTYPE_UNKNOWN, POSTED_DATE_MISSING… */
  flags: string[];
  /** Values no mapping rule matched, by field, for the "Unmapped values" review */
  unmapped: Record<string, string>;
}

/** What a source can tell the engine, which decides how its runs are read. */
export interface ConnectorCapabilities {
  /** complete: every run lists every open job, so absence may close jobs */
  snapshot: 'complete' | 'delta' | 'query';
  expirySignal: 'explicit' | 'absence' | 'none';
  /** False makes every job SNIPPET_ONLY (never indexed) */
  fullDescription: boolean;
  /** Uses JobSourceBoard rows: one employer account per board */
  multiBoard: boolean;
  /** True: click URLs are paid tracking links and are never fetched server-side */
  clickUrlIsTracking: boolean;
}

/** A board a discovery run found. */
export interface BoardRef {
  boardKey: string;
  displayName?: string | null;
  careersUrl?: string | null;
  primaryDomain?: string | null;
  discoveredVia: string;
  /** Jobs in India and fresh ones, when discovery counted them */
  indiaJobs?: number;
  freshIndiaJobs?: number;
  /** Jobs on the board, when discovery counted them (a careers site's job pages) */
  jobCount?: number;
  postsForOthers?: boolean;
  meta?: Record<string, unknown>;
  /** A careers-site board's settings: kept when the board already has its own */
  config?: Record<string, unknown> | null;
}

/** The outcome of a connection test. */
export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  /** A few items, normalised enough to show */
  sample?: Array<{ externalId: string | null; title: string | null; location: string | null }>;
  itemCount?: number;
  httpStatus?: number;
}

export type IngestOperationName = IngestOperation;

/** What a connector is told about the run it serves. */
export interface ConnectorRunInfo {
  sourceId: string;
  sourceKey: string;
  kind: JobSourceKind;
  medium: JobSourceMedium;
  /** The source's validated config */
  config: Record<string, unknown>;
  /** Decrypted credentials, when the source has any */
  credentials: Record<string, string> | null;
  /**
   * The run's mass-change share (policy expiry): a connector that reads closed
   * jobs back so they can come back keeps under it (Oracle; reopenBudget)
   */
  massChangeSharePct?: number;
  board: {
    id: string;
    boardKey: string;
    etag: string | null;
    lastModified: string | null;
    careersUrl: string | null;
    primaryDomain: string | null;
    displayName: string | null;
    /** A careers-site board's own settings (its sitemaps and job-page pattern) */
    config?: Record<string, unknown> | null;
    /** Jobs in India its last successful run found (null before one) */
    lastIndiaCount?: number | null;
  } | null;
}
