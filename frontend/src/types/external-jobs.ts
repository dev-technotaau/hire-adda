import type { BenefitItem } from '@/lib/benefits-catalog';

/**
 * Shapes of the External Jobs console API (`/super-admin/external-jobs/*`;
 * external-jobs-free-routes-scope.md §3.10), mirroring the backend services
 * in `backend/src/ingest/admin/*`. Rows carry the columns the pages read;
 * nested JSON (decisions, normalised jobs, raw payloads) stays loosely typed.
 */

// ── Enums (Prisma) ───────────────────────────────────────────────────────

export type EngineState = 'RUNNING' | 'PAUSED' | 'STOPPED';
export type HealthLight = 'green' | 'amber' | 'red' | 'grey';
export type PublishMode = 'AUTO_PUBLISH' | 'REVIEW_FIRST' | 'MANUAL';
export type LegalBasis =
  | 'PUBLISHER_AGREEMENT'
  | 'PARTNER_PROGRAMME'
  | 'EMPLOYER_CONSENT'
  | 'PUBLIC_CAREERS_API'
  | 'OFFICIAL_NOTICE';
export type SourceCategory =
  | 'ATS_PUBLIC'
  | 'ATS_PARTNER'
  | 'EMPLOYER_FEED'
  | 'STAFFING_FEED'
  | 'CAREERS_SITE'
  | 'AGGREGATOR'
  | 'GOVERNMENT';
export type SourceKind =
  | 'WORKABLE_FEED'
  | 'LEVER'
  | 'ASHBY'
  | 'ASHBY_PARTNER_FEED'
  | 'SMARTRECRUITERS'
  | 'GREENHOUSE'
  | 'WORKDAY_SITEMAP'
  | 'ICIMS_FEED'
  | 'PERSONIO'
  | 'BREEZY'
  | 'BAMBOOHR'
  | 'TEAMTAILOR'
  | 'RECRUITEE'
  | 'JAZZHR'
  | 'ORACLE_RECRUITING'
  | 'XML_FEED'
  | 'JSONLD'
  | 'JSON_API'
  | 'RSS_ATOM'
  | 'FILE_IMPORT'
  | 'PUSH_API'
  | 'ADZUNA'
  | 'JOOBLE'
  | 'EDITORIAL';
export type SourceStatus =
  | 'DRAFT'
  | 'TESTING'
  | 'ACTIVE'
  | 'PAUSED'
  | 'HIDDEN'
  | 'PURGING'
  | 'REMOVED';
export type SourceMedium =
  | 'JSON_API'
  | 'XML_FEED'
  | 'RSS_ATOM'
  | 'SITEMAP_JSONLD'
  | 'PUSH_API'
  | 'FILE_IMPORT'
  | 'MANUAL';
export type RouteStatus = 'ACTIVE' | 'PAUSED';
export type BoardStatus =
  | 'CANDIDATE'
  | 'NOTICE_PERIOD'
  | 'ACTIVE'
  | 'PAUSED'
  | 'OPTED_OUT'
  | 'REJECTED'
  | 'DEAD';
export type RecordState =
  | 'STAGED'
  | 'QUARANTINED'
  | 'HELD'
  | 'REJECTED'
  | 'ACTIVE'
  | 'HIDDEN_TEMP'
  | 'DUPLICATE'
  | 'SUPPRESSED'
  | 'CLOSED'
  | 'PURGED';
export type ChangeType = 'NEW' | 'UPDATED' | 'REMOVED' | 'REAPPEARED' | 'EDITED';
export type RecordAction =
  | 'NONE'
  | 'PUBLISHED'
  | 'APPLIED'
  | 'PENDING'
  | 'STAGED'
  | 'HELD'
  | 'REJECTED'
  | 'QUARANTINED'
  | 'DUPLICATE'
  | 'SUPPRESSED'
  | 'CLOSED'
  | 'REOPENED'
  | 'REVERTED'
  | 'PURGED';
export type Operation = 'DISCOVER' | 'FETCH_NEW' | 'REFRESH' | 'CHECK_EXPIRY' | 'REMOVE';
export type OperationMode = 'AUTO' | 'MANUAL';
export type ScheduleType = 'INTERVAL' | 'CRON';
export type MissedRunPolicy = 'COLLAPSE' | 'SKIP';
export type RunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'PARTIAL'
  | 'SUSPECT'
  | 'FAILED'
  | 'CANCELLED'
  | 'ABORTED';
export type Trigger =
  | 'SCHEDULE'
  | 'MANUAL'
  | 'ONE_TIME'
  | 'RERUN'
  | 'RESUME'
  | 'EVENT'
  | 'PUSH'
  | 'DRY_RUN'
  | 'BACKFILL';
export type ClusterStatus = 'AUTO_RESOLVED' | 'NEEDS_REVIEW' | 'REVIEWED' | 'DISSOLVED';
export type MatchType =
  | 'ATS_IDENTITY'
  | 'APPLY_URL'
  | 'FINGERPRINT'
  | 'SIMHASH'
  | 'NATIVE'
  | 'MANUAL';
export type NoticeStatus =
  | 'PENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'BOUNCED'
  | 'FAILED'
  | 'OPTED_OUT'
  | 'CONSENTED'
  | 'SUPERSEDED';
export type RequestStatus = 'PENDING_CONFIRMATION' | 'OPEN' | 'ACTIONED' | 'DISMISSED';
export type RequestKind = 'OPT_OUT' | 'CONSENT' | 'TAKEDOWN';
export type BlocklistType =
  | 'COMPANY_NAME'
  | 'COMPANY_DOMAIN'
  | 'APPLY_HOST'
  | 'KEYWORD'
  | 'EXTERNAL_ID'
  | 'BOARD'
  | 'EMPLOYER_OPT_OUT';
export type ClaimStatus = 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';
export type SeoMode = 'INDEX_MARKUP' | 'INDEX_NO_MARKUP' | 'CANONICAL_SOURCE' | 'NOINDEX';
export type ReportReason =
  | 'CLOSED'
  | 'BROKEN_LINK'
  | 'SCAM'
  | 'FEE_REQUESTED'
  | 'DUPLICATE'
  | 'WRONG_DETAILS'
  | 'RIGHTS_HOLDER'
  | 'OTHER';
export type ReportStatus = 'OPEN' | 'ACTIONED' | 'DISMISSED';
export type ChangeStatus = 'APPLIED' | 'REVERTED' | 'LOCKED';
export type BulkJobStatus = 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';
export type CompanyMatchStatus = 'OPEN' | 'MERGED' | 'DISMISSED';
export type LivenessStatus = 'UNKNOWN' | 'LIVE' | 'GONE' | 'ERROR';
/** Keys of `normalised.unmapped` and of old rule rows. */
export type MappingField =
  | 'functionalArea'
  | 'department'
  | 'category'
  | 'jobType'
  | 'workMode'
  | 'experienceLevel'
  | 'education'
  | 'location'
  | 'skill';
/** The fields the pipeline asks mapping rules about. */
export type RuleField =
  | 'functionalArea'
  | 'jobType'
  | 'workMode'
  | 'experienceLevel'
  | 'education'
  | 'location';
/** The rule field that maps an unmapped key's values (functional-area misses are recorded as "category"). */
export const RULE_FIELD_FOR_UNMAPPED: Partial<Record<MappingField, RuleField>> = {
  category: 'functionalArea',
  jobType: 'jobType',
  workMode: 'workMode',
  experienceLevel: 'experienceLevel',
};
export type ChangeKind =
  | 'TITLE'
  | 'SALARY'
  | 'LOCATION'
  | 'DESCRIPTION'
  | 'EXPIRY'
  | 'COMPANY'
  | 'CLOSED'
  | 'REOPENED'
  | 'MASS_CLOSE'
  | 'SUSPECT_RUN'
  | 'SOURCE_HEALTH'
  | 'OPT_OUT'
  | 'REPORT'
  | 'COMPANY_MATCH'
  | 'GOV_NOTICE';

/** Fields a person may edit on a record (backend `EDITABLE_FIELDS`). */
export const EDITABLE_FIELDS = [
  'title',
  'description',
  'requirements',
  'benefits',
  'location',
  'additionalLocations',
  'isRemote',
  'workMode',
  'type',
  'salaryMin',
  'salaryMax',
  'salaryType',
  'currency',
  'experienceMin',
  'experienceMax',
  'experienceLevel',
  'educationRequired',
  'functionalArea',
  'department',
  'roleCategory',
  'industry',
  'skillsRequired',
  'expiresAt',
  'numberOfOpenings',
  // Read from the description (backend ingest/pipeline/requirements.ts), correctable by hand
  'specificDegrees',
  'degreeSpecializations',
  'eligibleBatches',
  'noticePeriodPreference',
  'isWalkIn',
  'walkInStartDate',
  'walkInEndDate',
  'walkInTime',
  'walkInVenue',
  // The job fields and offer of 28 Nov 2026: a source sends none; Role and
  // the offer are read from the description, all correctable by hand
  'role',
  'summary',
  'keyTechnicalSkills',
  'preferredSkillsText',
  'benefitItems',
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

/** The job columns the description's reading writes (backend READING_COLUMNS). */
export interface ReadingColumns {
  specificDegrees: string[];
  degreeSpecializations: string[];
  eligibleBatches: number[];
  noticePeriodPreference: string[];
  descriptionPayMin: number | null;
  descriptionPayMax: number | null;
  isWalkIn: boolean;
  walkInStartDate: string | null;
  walkInEndDate: string | null;
  walkInTime: string | null;
  walkInVenue: string | null;
  // Labelled lines and the benefits part (rules 2, 28 Nov 2026)
  role?: string | null;
  industry?: string | null;
  department?: string | null;
  roleCategory?: string | null;
  type?: string | null;
  jobTypeKnown?: boolean;
  benefitItems?: BenefitItem[] | null;
}

export type ReadingField =
  | 'degrees'
  | 'branches'
  | 'batches'
  | 'notice'
  | 'walkIn'
  | 'pay'
  | 'role'
  | 'industry'
  | 'department'
  | 'roleCategory'
  | 'employmentType'
  | 'benefits';

/** What a record's description says now, with the words each value came from. */
export interface DescriptionReading {
  rulesVersion: number;
  degrees: string[];
  branches: string[];
  batches: number[];
  notice: string[];
  walkIn: {
    startDate: string | null;
    endDate: string | null;
    time: string | null;
    venue: string | null;
  } | null;
  /** Rupees a year */
  pay: { min: number | null; max: number | null } | null;
  /** The labelled lines ("Role: …"); absent from rules 1 */
  labelled?: {
    role: string | null;
    industry: string | null;
    department: string | null;
    roleCategory: string | null;
    employmentType: string | null;
  };
  /** Benefits catalogue keys, from a benefits part only */
  benefits?: string[];
  evidence: Array<{ field: ReadingField; text: string }>;
}

/** Live external jobs with each kind of fact, and the night walk's progress. */
export interface RequirementsCoverage {
  rulesVersion: number;
  live: number;
  counts: {
    degrees: number;
    branches: number;
    batches: number;
    notice: number;
    walkIns: number;
    pay: number;
  };
  walk: {
    total: number;
    read: number;
    filled: number;
    done: boolean;
    startedAt: string | null;
    finishedAt: string | null;
  };
  countedAt: string;
}

// ── Common ───────────────────────────────────────────────────────────────

/** The console's response envelope. */
export interface XjResponse<T> {
  success: boolean;
  data: T;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export type Counts = Record<string, number>;

/** A measure this period against the previous one. */
export interface Change {
  current: number;
  previous: number;
  deltaPct: number | null;
}

// ── Overview and health ──────────────────────────────────────────────────

export interface HealthSource {
  id: string;
  key: string;
  displayName: string;
  kind: SourceKind;
  medium: SourceMedium;
  status: SourceStatus;
  publishMode: PublishMode;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  live: number;
  health: { light: HealthLight; reason: string };
}

export interface PageOneAudit {
  at: string;
  sampled: number;
  onPageOne: number;
  sharePct: number | null;
  targetPct: number;
  misses: Array<{ id: string; title: string; city: string }>;
}

export interface HealthRoute {
  id: string;
  key: string;
  name: string;
  status: RouteStatus;
  publishMode: PublishMode;
  legalBasis: LegalBasis;
  live: number;
  health: HealthLight;
  sources: HealthSource[];
}

export interface QueueCounts {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

export interface HideAllState {
  active: boolean;
  at: string | null;
  by: string | null;
}

/** The crawler's way out: the server its requests leave from (checked every minute) */
export interface CrawlProxy {
  /** `closed`: no usable setting, nothing leaves; `direct`: a development machine */
  mode: 'proxy' | 'direct' | 'closed';
  up: boolean;
  address: string | null;
  checkedAt: string;
  problem: string | null;
  certExpiresAt: string | null;
  /** Traffic of its server this month, both ways, and what its plan includes */
  monthBytes: number;
  monthAllowanceBytes: number;
}

export type CrawlLimitKey = 'new_websites' | 'missing_pages' | 'notices' | 'link_checks';

/** One of the crawler's daily limits (IST days) */
export interface CrawlLimit {
  key: CrawlLimitKey;
  used: number;
  max: number;
  /** Days running it was reached, up to today or yesterday */
  daysReached: number;
}

export interface CrawlToday {
  /** Null when it wasn't checked in the last minutes (the ingest worker isn't running) */
  proxy: CrawlProxy | null;
  limits: CrawlLimit[] | null;
  websitesChecked: number | null;
  /** Why discovery waits until tomorrow */
  discoveryHeld: string | null;
  websitesPerDay: number;
  nameProbesPerDay: number;
}

/** One request HireAddaBot made to another site */
export interface CrawlRequest {
  at: string;
  method: string;
  url: string;
  /** 0 when no answer came: `error` says why */
  status: number;
  bytes: number;
  ms: number;
  for: string;
  source?: string;
  run?: string;
  error?: string;
}

export interface CrawlRequests {
  lines: CrawlRequest[];
  /** More matched than are listed */
  more: boolean;
  total: number;
  byStatus: Counts;
  keptDays: number;
}

export interface Overview {
  /** Absent from a server that hasn't this release yet */
  crawl?: CrawlToday;
  engine: {
    state: EngineState;
    codeSwitchOn: boolean;
    changedAt: string | null;
    changedBy: string | null;
    reason: string | null;
    hideAll: HideAllState;
    counselCleared: boolean;
    publishSharePct: number;
    globalMaxActive: number;
  };
  kpis: {
    live: number;
    softHidden: number;
    staged: number;
    held: number;
    quarantined: number;
    duplicates: number;
    externalShare: number;
    capUsedPct: number;
    /** The weekly page-one audit: employers' jobs on page one of their own searches */
    pageOne: PageOneAudit | null;
    today: {
      fetchedNew: number;
      published: number;
      closed: number;
      changes: number;
      applyClicks: number;
      runs: Counts;
    };
  };
  attention: {
    suspectRuns: number;
    quarantine: number;
    boardsToReview: number;
    reports: { open: number; overdue: number };
    optOutRequests: { open: number; overdue: number };
    boards: Counts;
  };
  queues: QueueCounts[];
  health: HealthRoute[];
  recentRuns: Array<{
    id: string;
    source: { key: string; displayName: string };
    board: { boardKey: string; displayName: string | null } | null;
    operation: Operation;
    trigger: Trigger;
    status: RunStatus;
    dryRun: boolean;
    startedAt: string;
    finishedAt: string | null;
    fetched: number;
    created: number;
    updated: number;
    published: number;
    closed: number;
    errors: number;
  }>;
}

// ── Policies ─────────────────────────────────────────────────────────────

export interface FieldPolicy {
  description: 'FULL' | 'SNIPPET';
  salary: boolean;
  logo: boolean;
  skills: boolean;
  experience: boolean;
  education: boolean;
  requirements: boolean;
  benefits: boolean;
}
export type FieldPolicyPatch = Partial<FieldPolicy>;

export interface FieldPolicyRow {
  id: string;
  routeId: string | null;
  sourceId: string | null;
  fields: FieldPolicyPatch;
  updatedBy: string | null;
  updatedAt: string;
}

/** A source policy, resolved (category ← route ← source, capped by the licence). */
export interface SourcePolicy {
  permissions: {
    displayFullText: boolean;
    allowIndexing: boolean;
    allowJobPostingMarkup: boolean;
    allowAlerts: boolean;
    allowRecommendations: boolean;
    allowCloudTalent: boolean;
    allowSyndicationFeeds: boolean;
    allowLogo: boolean;
    clickUrlImmutable: boolean;
    retentionDays: number;
  };
  caps: {
    maxActive: number;
    maxNewPerDay: number;
    perBoardMaxActive: number;
    perCity?: Record<string, number>;
    perCategory?: Record<string, number>;
  };
  filters: {
    countries: string[];
    includeCities?: string[];
    excludeCities?: string[];
    includeCategories?: string[];
    excludeCategories?: string[];
    titleInclude?: string;
    titleExclude?: string;
    companyAllow?: string[];
    companyDeny?: string[];
    jobTypes?: string[];
    minDescriptionChars: number;
    requireSalary: boolean;
    remote: 'include' | 'exclude' | 'only';
    experienceMin?: number;
    experienceMax?: number;
  };
  expiry: {
    maxAgeDays: number;
    ttlDays: number;
    hardMaxAgeDays: number;
    missingRunsToClose: 1 | 2 | 3;
    massDropGuardPct: number;
    massChangeSharePct: number;
    staleFuseHours: number | null;
    reportsToHide: number;
    liveness: { enabled: boolean; everyHours: number };
  };
  ranking: { weight: number; maxShareTop10?: number };
  surfaces: {
    homepage: boolean;
    trending: boolean;
    related: boolean;
    landingCounts: boolean;
    companyPages: boolean;
    rssFeeds: boolean;
    recommendations: boolean;
    alerts: boolean;
  };
  seo: {
    mode: SeoMode;
    maxNewIndexablePerDay: number;
    minDescriptionCharsForIndex: number;
    minQualityScoreForIndex: number;
  };
  fanout: {
    alerts: 'off' | 'digest';
    matchDigest: 'off' | 'daily' | 'weekly';
    followers: 'off' | 'daily';
    indexNow: boolean;
    kafkaPublic: boolean;
    cloudTalent: boolean;
  };
  attribution: {
    cardLabel: string;
    detailLine: string;
    ctaLabel: string;
    linkUrl?: string;
    logoUrl?: string;
    minLogoPx?: [number, number];
    rel: 'nofollow' | 'sponsored' | 'nofollow sponsored';
  };
  apply: { requireLogin: boolean; appendParams?: Record<string, string> };
  boards: { autoApproveDiscovered: boolean; minIndiaJobs: number; noticePeriodDays: number };
  quality: { minQualityScore: number; scamWeight: number };
}

/** What a route's defaults or a source's overrides hold: any part of a policy. */
export type SourcePolicyPatch = {
  [K in keyof SourcePolicy]?: K extends 'expiry'
    ? Partial<Omit<SourcePolicy['expiry'], 'liveness'>> & {
        liveness?: Partial<SourcePolicy['expiry']['liveness']>;
      }
    : Partial<SourcePolicy[K]>;
};

// ── Routes and sources ───────────────────────────────────────────────────

export interface JobRoute {
  id: string;
  key: string;
  name: string;
  description: string | null;
  legalBasis: LegalBasis;
  category: SourceCategory | null;
  publishMode: PublishMode;
  status: RouteStatus;
  defaults: SourcePolicyPatch;
  seeded: boolean;
  sortOrder: number;
  pausedAt: string | null;
  pausedBy: string | null;
  pauseReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RouteListItem extends JobRoute {
  fieldPolicy: FieldPolicyRow | null;
  sources: number;
  sourcesByStatus: Counts;
  live: number;
}

export interface RouteDetail extends JobRoute {
  fieldPolicy: FieldPolicyRow | null;
  sources: Array<{
    id: string;
    key: string;
    displayName: string;
    kind: SourceKind;
    medium: SourceMedium;
    status: SourceStatus;
    publishMode: PublishMode | null;
    lastSuccessAt: string | null;
    activeJobCount: number;
  }>;
}

export interface RouteInput {
  key: string;
  name: string;
  description?: string;
  legalBasis: LegalBasis;
  category?: SourceCategory;
  publishMode?: PublishMode;
  defaults?: SourcePolicyPatch;
  sortOrder?: number;
}

export interface JobSource {
  id: string;
  routeId: string;
  key: string;
  displayName: string;
  kind: SourceKind;
  medium: SourceMedium;
  category: SourceCategory;
  status: SourceStatus;
  publishMode: PublishMode | null;
  legalBasis: LegalBasis;
  licenceRef: string | null;
  licenceNotes: string | null;
  licenceStartsAt: string | null;
  licenceEndsAt: string | null;
  config: Record<string, unknown>;
  credentialsUpdatedAt: string | null;
  policy: SourcePolicyPatch;
  pushKeyPrefix: string | null;
  pushKeyCreatedAt: string | null;
  pushIpAllowList: string[];
  pushRateLimitPerMin: number | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  circuitOpenUntil: string | null;
  blockedSince: string | null;
  activeJobCount: number;
  pausedAt: string | null;
  pausedBy: string | null;
  pauseReason: string | null;
  pausedUntil: string | null;
  hiddenAt: string | null;
  removedAt: string | null;
  dryRunPassedAt: string | null;
  createdBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SourceListItem extends JobSource {
  route: { id: string; key: string; name: string; publishMode: PublishMode; status: RouteStatus };
  effectivePublishMode: PublishMode;
  legalGate: string | null;
  live: number;
  boards: Counts;
  connector: { label: string; multiBoard: boolean };
}

export interface SourceInput {
  routeId: string;
  key: string;
  displayName: string;
  kind: SourceKind;
  medium: SourceMedium;
  category: SourceCategory;
  legalBasis: LegalBasis;
  licenceRef?: string;
  licenceNotes?: string;
  licenceStartsAt?: string;
  licenceEndsAt?: string;
  publishMode?: PublishMode | null;
  config: Record<string, unknown>;
  policy?: SourcePolicyPatch;
}

export interface SourceUpdate {
  displayName?: string;
  routeId?: string;
  category?: SourceCategory;
  publishMode?: PublishMode | null;
  config?: Record<string, unknown>;
  policy?: SourcePolicyPatch;
}

export interface LicenceUpdate {
  legalBasis?: LegalBasis;
  licenceRef?: string | null;
  licenceNotes?: string | null;
  licenceStartsAt?: string | null;
  licenceEndsAt?: string | null;
}

export interface CredentialField {
  key: string;
  label: string;
  secret: boolean;
}

export interface ConnectorKind {
  kind: SourceKind;
  label: string;
  mediums: SourceMedium[];
  available: boolean;
  unavailableReason: string | null;
  multiBoard: boolean;
  credentialFields: CredentialField[];
  capabilities: Record<string, unknown>;
  boardUrlExample: string | null;
  /** A starting configuration to prefill */
  configExample: Record<string, unknown>;
  /** The configuration as JSON Schema (input side), for the field reference */
  configSchema: JsonSchema | null;
}

/** The slice of JSON Schema the console reads. */
export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  default?: unknown;
  enum?: unknown[];
  format?: string;
  description?: string;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  minimum?: number;
  maximum?: number;
}

export interface OperationRow {
  id: string;
  sourceId: string;
  operation: Operation;
  enabled: boolean;
  mode: OperationMode;
  scheduleType: ScheduleType;
  intervalMinutes: number | null;
  cronExpression: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  pausedUntil: string | null;
  ratePerMinute: number | null;
  boardConcurrency: number | null;
  maxItemsPerRun: number | null;
  maxItemsPerDay: number | null;
  missedRunPolicy: MissedRunPolicy;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunId: string | null;
  lastStatus: RunStatus | null;
  itemsToday: number;
}

export interface RunRow {
  id: string;
  sourceId: string;
  boardId: string | null;
  operation: Operation;
  trigger: Trigger;
  status: RunStatus;
  complete: boolean;
  dryRun: boolean;
  cancelRequested: boolean;
  rerunOfId: string | null;
  itemLimit: number | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  fetched: number;
  parsed: number;
  inScope: number;
  created: number;
  updated: number;
  unchanged: number;
  published: number;
  held: number;
  closed: number;
  reopened: number;
  duplicates: number;
  quarantined: number;
  staged: number;
  rejected: number;
  errors: number;
  boardsDiscovered: number;
  bytes: number;
  httpSummary: Counts | null;
  rejectCounts: Counts | null;
  suspectReason: string | null;
  suspectDecision: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  errorMessage: string | null;
  triggeredBy: string | null;
}

export interface SourceDetail {
  source: JobSource & {
    route: JobRoute;
    credentials: { configured: boolean; keys: string[]; updatedAt: string | null };
    pushKey: { configured: boolean; prefix: string | null; createdAt: string | null };
    fieldPolicy: FieldPolicyRow | null;
  };
  connector: {
    label: string;
    multiBoard: boolean;
    capabilities: Record<string, unknown>;
    credentialFields: CredentialField[];
    boardUrlExample: string | null;
  };
  legalGate: string | null;
  effectivePolicy: SourcePolicy;
  effectiveFields: FieldPolicy;
  operations: OperationRow[];
  boards: Counts;
  records: Counts;
  live: number;
  lastRuns: RunRow[];
}

export interface SourceHistory {
  audit: Array<{
    id: string;
    action: string;
    details: unknown;
    performedBy: string | null;
    createdAt: string;
    user: { email: string; firstName: string | null; lastName: string | null } | null;
  }>;
  runs: Array<
    Pick<
      RunRow,
      | 'id'
      | 'operation'
      | 'trigger'
      | 'status'
      | 'startedAt'
      | 'finishedAt'
      | 'fetched'
      | 'published'
      | 'closed'
      | 'errorMessage'
    >
  >;
}

/** A connection test's outcome (connector-specific detail rides along). */
export interface TestResult {
  ok: boolean;
  message?: string;
  [key: string]: unknown;
}

export interface RunStarted {
  runIds: string[];
  duplicate?: boolean;
}

// ── Boards and discovery ─────────────────────────────────────────────────

export interface Board {
  id: string;
  sourceId: string;
  boardKey: string;
  companyId: string | null;
  displayName: string | null;
  status: BoardStatus;
  legalBasis: LegalBasis | null;
  discoveredVia: string | null;
  discoveredAt: string;
  careersUrl: string | null;
  primaryDomain: string | null;
  postsForOthers: boolean;
  reviewNote: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  noticeContact: string | null;
  noticeSentAt: string | null;
  noticePeriodEndsAt: string | null;
  consentAt: string | null;
  consentBy: string | null;
  connectedBy: string | null;
  /** A careers-site board's settings: { sitemapUrls, urlPattern, discovery } (D31) */
  config: Record<string, unknown> | null;
  optedOutAt: string | null;
  optOutReason: string | null;
  cadenceMinutes: number | null;
  nextRunAt: string | null;
  pausedUntil: string | null;
  lastFetchAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  lastJobCount: number | null;
  lastIndiaCount: number | null;
  lastFreshIndiaCount: number | null;
  consecutiveFailures: number;
  circuitOpenUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardListItem extends Board {
  source: {
    id: string;
    key: string;
    displayName: string;
    kind: SourceKind;
    legalBasis: LegalBasis;
  };
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    claimStatus: ClaimStatus;
  } | null;
  live: number;
  boardUrl: string | null;
  effectiveLegalBasis: LegalBasis;
}

/** A Connect your ATS request that waits for a reviewer (backend ingest/connect-ownership.ts). */
export type ConnectRequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'WITHDRAWN' | 'REVOKED';

/** Where an employer's connection stands (backend ingest/admin/connections.ts). */
export type EmployerConnectionState =
  | 'syncing'
  | 'paused'
  | 'disconnected'
  | 'awaiting activation'
  | 'board not found'
  | 'opted out'
  | 'rejected'
  | 'pending'
  | 'removed'
  | 'failing';

/** A board or feed a registered employer connected with Connect your ATS. */
export interface EmployerConnection {
  kind: 'board' | 'feed';
  /** The board's id, or the feed's source id */
  id: string;
  /** The ATS's name ("Lever", "SAP SuccessFactors"…) */
  ats: string;
  /** The board key, or the feed's address */
  value: string;
  state: EmployerConnectionState;
  /** The board's or source's own status */
  status: string;
  /** The board syncs with the employer's consent */
  consented: boolean;
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    primaryDomain: string | null;
    isVerified: boolean;
  } | null;
  source: { id: string; key: string; displayName: string; kind: SourceKind; status: string };
  connectedBy: { id: string; email: string; name: string } | null;
  connectedAt: string;
  /** How it was shown to be theirs: at once on a verified domain, the website check, a reviewer */
  how: string;
  liveJobs: number;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  nextRunAt: string | null;
  /** The board on the ATS, or the feed's address */
  url: string | null;
  pauseReason?: string | null;
}

/** Why it waits: the website check is running, nothing shows it's theirs, or another company has the board. */
export type ConnectRequestReason = 'CHECKING' | 'NOT_PROVEN' | 'LINKED_ELSEWHERE';

export interface ConnectRequestItem {
  id: string;
  sourceId: string;
  boardKey: string;
  companyId: string;
  requestedBy: string;
  /** The option picked (LEVER, WORKDAY, JSONLD…) and what was typed */
  ats: string;
  value: string;
  status: ConnectRequestStatus;
  reason: ConnectRequestReason;
  /** How the board was shown to be the company's, when it was */
  proof: 'DOMAIN' | 'WEBSITE' | null;
  checks: {
    verifiedDomains?: string[];
    boardDomains?: string[];
    proofDomain?: string | null;
    listedUnder?: { id: string; companyName: string; unclaimed: boolean } | null;
    boardStatus?: BoardStatus | null;
    website?: {
      pagesRead: Array<{ start: string; status: string; error?: string }>;
      found: { page: string; link: string } | null;
    };
  } | null;
  checkedAt: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    primaryDomain: string | null;
    website: string | null;
    isVerified: boolean;
  };
  source: { id: string; key: string; displayName: string; kind: SourceKind };
  requester: { id: string; email: string; name: string | null; isEmailVerified: boolean } | null;
  boardUrl: string | null;
  /** The board as it is now, when it exists */
  board: {
    id: string;
    status: BoardStatus;
    careersUrl: string | null;
    discoveredVia: string | null;
    lastIndiaCount: number | null;
    liveJobs: number;
    company: {
      id: string;
      companyName: string;
      slug: string | null;
      claimStatus: ClaimStatus;
      unclaimed: boolean;
    } | null;
  } | null;
}

export interface BoardUpdate {
  displayName?: string | null;
  careersUrl?: string | null;
  primaryDomain?: string | null;
  noticeContact?: string | null;
  cadenceMinutes?: number | null;
  companyId?: string | null;
  postsForOthers?: boolean;
  reviewNote?: string | null;
  /** A careers site's sitemaps (none: its robots.txt's, else /sitemap.xml) */
  sitemapUrls?: string[];
  /** A careers site's job-page pattern (none: the usual job paths) */
  urlPattern?: string | null;
}

export type BoardActionName = 'approve' | 'reject' | 'pause' | 'resume' | 'run' | 'purge';

export interface NoticeRow {
  id: string;
  boardId: string;
  sourceId: string;
  companyId: string | null;
  recipient: string;
  recipientSource: string;
  templateId: string | null;
  templateVersion: number | null;
  status: NoticeStatus;
  noticePeriodEndsAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  bouncedAt: string | null;
  /** Why it bounced, in the list of boards only. */
  bounceReason?: string | null;
  optedOutAt: string | null;
  consentedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface NoticeEvent {
  id: string;
  noticeId: string | null;
  boardId: string;
  type: string;
  channel: string;
  actorId: string | null;
  reason: string | null;
  evidence: Record<string, unknown> | null;
  createdAt: string;
}

export interface BoardDetail extends Board {
  source: {
    id: string;
    key: string;
    displayName: string;
    kind: SourceKind;
    legalBasis: LegalBasis;
    routeId: string;
  };
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    claimStatus: ClaimStatus;
    origin: string;
  } | null;
  notices: NoticeRow[];
  noticeEvents: NoticeEvent[];
  runs: RunRow[];
  records: Counts;
  boardUrl: string | null;
  effectiveLegalBasis: LegalBasis;
}

export interface DiscoverySeed {
  id: string;
  name: string;
  website: string | null;
  domain: string | null;
  scope: string;
  origin: string;
  submittedBy: string | null;
  lastFingerprintAt: string | null;
  /** ok | unreachable | robots | challenge | http_error | parked | error (our code failed) */
  lastStatus: string | null;
  /** Why the last check failed (the network or TLS error, or our code's message) */
  lastError?: string | null;
  atsRefs: unknown;
  jobBoards: string[];
  careersUrl: string | null;
  probedKinds: string[];
  lastProbeAt: string | null;
  createdAt: string;
}

export interface BulkOutcome {
  succeeded: number;
  failed: number;
  failures: Array<{ id: string; error: string }>;
}

type SourceRef = { id: string; key: string; displayName: string };

/** "Dry run & activate" on the Sources page */
export interface ActivateReadyResult {
  activated: SourceRef[];
  /** Each is activated when its dry run passes (within a day) */
  dryRunsStarted: SourceRef[];
  /** With what each one needs first */
  skipped: Array<SourceRef & { reason: string }>;
}

// ── Schedules ────────────────────────────────────────────────────────────

export interface ScheduleOperation extends Omit<OperationRow, 'sourceId'> {
  source: { id: string; key: string; displayName: string; status: SourceStatus };
  route: { id: string; key: string; status: RouteStatus };
  blockedBy: string | null;
}

export interface ScheduledRun {
  id: string;
  sourceId: string;
  boardId: string | null;
  operation: Operation;
  runAt: string;
  trigger: Trigger;
  rerunOfId: string | null;
  status: 'PENDING' | 'DISPATCHED' | 'CANCELLED';
  runId: string | null;
  note: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ScheduleBoard {
  operations: ScheduleOperation[];
  calendar: Array<{
    at: string;
    sourceId: string;
    source: string;
    operation: Operation;
    kind: 'recurring' | 'one-time';
    scheduledRunId?: string;
  }>;
  oneTime: Array<ScheduledRun & { source: { key: string; displayName: string } }>;
}

export type OperationPatch = Partial<
  Pick<
    OperationRow,
    | 'enabled'
    | 'mode'
    | 'scheduleType'
    | 'intervalMinutes'
    | 'cronExpression'
    | 'windowStart'
    | 'windowEnd'
    | 'pausedUntil'
    | 'ratePerMinute'
    | 'boardConcurrency'
    | 'maxItemsPerRun'
    | 'maxItemsPerDay'
    | 'missedRunPolicy'
  >
>;

// ── Runs ─────────────────────────────────────────────────────────────────

export interface RunListItem extends RunRow {
  source: { id: string; key: string; displayName: string };
  board: { id: string; boardKey: string; displayName: string | null } | null;
  _count: { issues: number };
}

export interface RunIssue {
  id: string;
  runId: string;
  sourceId: string;
  externalId: string | null;
  stage: string;
  code: string;
  severity: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  excerpt: string | null;
  createdAt: string;
}

export interface IssueCodeCount {
  code: string;
  severity: string;
  stage: string;
  count: number;
}

export interface RunDetail {
  run: RunRow & {
    preview: unknown;
    source: {
      id: string;
      key: string;
      displayName: string;
      kind: SourceKind;
      medium: SourceMedium;
      routeId: string;
    };
    board: { id: string; boardKey: string; displayName: string | null } | null;
  };
  issues: Paged<RunIssue>;
  issuesByCode: IssueCodeCount[];
  reruns: Array<{ id: string; status: RunStatus; startedAt: string; trigger: Trigger }>;
  pendingChanges: number;
  /** An undecided held run's changes by kind: apply, suppress, close, quarantine, reopen */
  pendingByAction: Record<string, number>;
  /**
   * The board's newest run after this held one that read it (clean or not):
   * Confirm would replay an old snapshot, closing jobs listed since
   */
  laterReadAt: string | null;
}

/** A held run's decision: "apply" applies its content updates only. */
export type SuspectDecision = 'confirm' | 'apply' | 'ignore';

/** One request of a bulk held-run decision; `remaining` are left for the next one. */
export interface SuspectBulkOutcome {
  succeeded: number;
  failed: number;
  failures: Array<{ id: string; error: string }>;
  /**
   * Runs Confirm left undecided, every one this request: their board was read
   * after them (`readAt`), so confirming would close jobs listed since
   */
  skipped: number;
  skips: Array<{ id: string; readAt: string }>;
  remaining: number;
  applied: number;
  recheck: number;
  dropped: number;
  discarded: number;
  /** Jobs closed by confirmed runs */
  closed: number;
}

// ── Warehouse ────────────────────────────────────────────────────────────

export interface RecordRow {
  id: string;
  sourceId: string;
  boardId: string | null;
  externalId: string;
  jobPostId: string | null;
  companyId: string | null;
  state: RecordState;
  changeType: ChangeType;
  version: number;
  /** The source's own title */
  title: string;
  /** The title as shown: the role and its qualifiers (ingest/pipeline/title.ts) */
  displayTitle?: string;
  companyName: string;
  locationText: string | null;
  city: string | null;
  functionalArea: string | null;
  isRemote: boolean;
  applyHost: string;
  clusterId: string | null;
  qualityScore: number;
  scamScore: number;
  flags: string[];
  rejectCode: string | null;
  lockedFields: string[];
  pendingRunId: string | null;
  pinned: boolean;
  pinWeight: number | null;
  sourcePostedAt: string | null;
  sourceExpiresAt: string | null;
  ttlExpiresAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastChangedAt: string;
  livenessStatus: LivenessStatus;
  publishedAt: string | null;
  hiddenReason: string | null;
  closedAt: string | null;
  closedReason: string | null;
  decisions: Record<string, unknown> | null;
  source: { key: string; displayName: string };
  board: { boardKey: string; displayName: string | null } | null;
  company: { companyName: string; slug: string | null; claimStatus: ClaimStatus } | null;
  /** The published job (the Warehouse list; Live jobs has `job`) */
  jobPost?: { slug: string | null } | null;
}

export interface LiveJobRow extends RecordRow {
  job: {
    slug: string | null;
    status: string;
    seoMode: SeoMode;
    views: number;
    saves: number;
    reports: number;
    /** Times shared (job shares) */
    shares?: number;
    clicks7d: number;
  } | null;
}

export interface RecordCounts {
  byState: Counts;
  byChangeType: Counts;
  pending: number;
}

export interface RecordVersion {
  id: string;
  linkId: string;
  version: number;
  runId: string | null;
  changeType: ChangeType;
  diff: Record<string, { before?: unknown; after?: unknown }> | null;
  contentHash: string | null;
  action: RecordAction;
  actorId: string | null;
  note: string | null;
  createdAt: string;
}

export interface ChangeEvent {
  id: string;
  jobPostId: string;
  linkId: string;
  sourceId: string;
  runId: string | null;
  kinds: string[];
  changes: Record<string, unknown>;
  notable: boolean;
  status: ChangeStatus;
  actedBy: string | null;
  actedAt: string | null;
  createdAt: string;
}

export interface ChangeListItem extends ChangeEvent {
  jobPost: {
    id: string;
    slug: string | null;
    title: string;
    status: string;
    company: { companyName: string } | null;
  };
  link: {
    id: string;
    state: RecordState;
    lockedFields: string[];
    source: { key: string; displayName: string };
  };
}

export interface RecordOverrides {
  values?: Partial<Record<EditableField, unknown>>;
  fields?: FieldPolicyPatch;
}

export interface RecordDetail {
  record: RecordRow & {
    region: string | null;
    sourceUrl: string;
    applyUrl: string;
    canonicalApplyUrl: string | null;
    atsIdentity: string | null;
    contentHash: string;
    fingerprint: string;
    simhash: string | null;
    duplicateOfId: string | null;
    rawPayload: unknown;
    normalised: Record<string, unknown> | null;
    pendingPatch: unknown;
    overrides: RecordOverrides | null;
    rawDroppedAt: string | null;
    missingRuns: number;
    reopenCount: number;
    lastLivenessAt: string | null;
    pinExpiresAt: string | null;
    publishedBy: string | null;
    heldBy: string | null;
    heldAt: string | null;
    rejectedBy: string | null;
    rejectedAt: string | null;
    decisionNote: string | null;
    hiddenBy: string | null;
    source: {
      id: string;
      key: string;
      displayName: string;
      kind: SourceKind;
      routeId: string;
      legalBasis: LegalBasis;
    };
    board: Board | null;
    company: {
      id: string;
      companyName: string;
      slug: string | null;
      claimStatus: ClaimStatus;
      origin: string;
      logo: string | null;
    } | null;
    cluster: {
      id: string;
      matchType: MatchType;
      confidence: number;
      status: ClusterStatus;
      memberCount: number;
      canonicalLinkId: string | null;
      canonicalJobPostId: string | null;
    } | null;
    versions: RecordVersion[];
    changes: ChangeEvent[];
    jobPost:
      | ({
          id: string;
          slug: string | null;
          title: string;
          status: string;
          seoMode: SeoMode;
          views: number;
          publishedAt: string | null;
          sourcePostedAt: string | null;
          expiresAt: string | null;
          closedAt: string | null;
          closedReason: string | null;
          externalApplyUrl: string | null;
          companyId: string | null;
          _count: { outboundClicks: number; savedBy: number; reports: number; shares?: number };
        } & Partial<ReadingColumns>)
      | null;
  };
  effectivePolicy: Pick<SourcePolicy, 'surfaces' | 'seo' | 'ranking' | 'apply'>;
  effectiveFields: FieldPolicy;
  overrides: RecordOverrides;
  preview: Record<string, unknown> | null;
  /** What its description says now (absent before 27 Nov 2026's backend) */
  reading?: DescriptionReading | null;
  clusterMembers: Array<{
    id: string;
    state: RecordState;
    title: string;
    displayTitle?: string;
    companyName: string;
    source: { key: string };
    jobPostId: string | null;
  }>;
  duplicateOf: {
    id: string;
    slug: string | null;
    title: string;
    origin: 'NATIVE' | 'EXTERNAL';
    status: string;
  } | null;
  editableFields: EditableField[];
}

export type WarehouseRecordAction =
  | 'publish'
  | 'hold'
  | 'reject'
  | 'restore'
  | 'close'
  | 'purge'
  | 'recheck'
  | 'remoderate'
  | 'pin'
  | 'unpin'
  | 'lock'
  | 'unlock'
  | 'move-company'
  | 'reread';

export interface RecordActionInput {
  action: WarehouseRecordAction;
  note?: string;
  fields?: string[];
  companyId?: string;
  weight?: number;
  until?: string;
}

export type BulkAction =
  | 'publish'
  | 'hold'
  | 'reject'
  | 'restore'
  | 'edit'
  | 'remoderate'
  | 'recheck'
  | 'move-company'
  | 'close'
  | 'purge'
  | 'pin'
  | 'unpin'
  | 'export';

export interface WarehouseFilter {
  q?: string;
  routeId?: string;
  sourceId?: string;
  boardId?: string;
  companyId?: string;
  city?: string;
  functionalArea?: string;
  state?: RecordState[];
  changeType?: ChangeType[];
  stagedReason?: string;
  rejectCode?: string;
  flag?: string;
  duplicate?: 'yes' | 'no';
  minQuality?: number;
  maxQuality?: number;
  minScam?: number;
  from?: string;
  to?: string;
  pending?: 'yes' | 'no';
  pinned?: 'yes' | 'no';
}

export type WarehouseSort = 'changed' | 'seen' | 'quality' | 'posted' | 'title' | 'created';

export interface BulkRequest {
  action: BulkAction;
  selection: { ids: string[] } | { filter: WarehouseFilter; excludeIds?: string[] };
  params?: {
    field?: EditableField;
    value?: unknown;
    companyId?: string;
    note?: string;
    format?: 'csv' | 'xlsx';
    weight?: number;
    until?: string;
  };
}

/** A record a bulk action couldn't apply to, and why. */
export interface BulkFailure {
  id: string;
  /** The record's title as shown */
  title: string;
  reason: string;
}

export interface BulkStart {
  jobId?: string;
  total: number;
  done?: { succeeded: number; failed: number; failures?: BulkFailure[] };
  resultKey?: string;
}

export interface BulkJob {
  id: string;
  action: string;
  selection: unknown;
  params: unknown;
  status: BulkJobStatus;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  resultKey: string | null;
  error: string | null;
  /** The records it couldn't apply to, with the reason (the first 50; older jobs have none) */
  failures?: BulkFailure[] | null;
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

// ── Review ───────────────────────────────────────────────────────────────

export type ReviewQueueKey = 'quarantine' | 'company' | 'low-quality';

export interface ReviewItem {
  id: string;
  title: string;
  displayTitle?: string;
  companyName: string;
  locationText: string | null;
  applyUrl: string;
  applyHost: string;
  scamScore: number;
  qualityScore: number;
  flags: string[];
  decisions: Record<string, unknown> | null;
  rejectCode: string | null;
  firstSeenAt: string;
  lastChangedAt: string;
  source: { key: string; displayName: string };
  board: { boardKey: string } | null;
}

export interface UnmappedValue {
  field: string;
  value: string;
  count: number;
  sources: string[];
}

// ── Duplicates ───────────────────────────────────────────────────────────

export interface NativeJobRef {
  id: string;
  title: string;
  slug: string | null;
  status: string;
}

export interface ClusterBase {
  id: string;
  canonicalLinkId: string | null;
  canonicalJobPostId: string | null;
  matchType: MatchType;
  confidence: number;
  status: ClusterStatus;
  memberCount: number;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClusterListItem extends ClusterBase {
  members: Array<{
    id: string;
    state: RecordState;
    title: string;
    displayTitle?: string;
    companyName: string;
    city: string | null;
    jobPostId: string | null;
    source: { key: string; displayName: string };
  }>;
  nativeCanonical: NativeJobRef | null;
}

export interface ClusterDetail extends ClusterBase {
  native: (NativeJobRef & { origin: string; companyId: string | null }) | null;
  members: Array<{
    id: string;
    state: RecordState;
    title: string;
    displayTitle?: string;
    companyName: string;
    city: string | null;
    applyUrl: string;
    atsIdentity: string | null;
    fingerprint: string | null;
    firstSeenAt: string;
    qualityScore: number;
    source: {
      id: string;
      key: string;
      displayName: string;
      category: SourceCategory;
      legalBasis: LegalBasis;
    };
    jobPost: { id: string; slug: string | null; status: string } | null;
    canonical: boolean;
    precedence: number;
    descriptionLength: number;
  }>;
}

// ── Employer notices ─────────────────────────────────────────────────────

export interface NoticeBoardRow extends Board {
  source: { id: string; key: string; displayName: string; routeId: string };
  company: { id: string; companyName: string; slug: string | null } | null;
  notice: NoticeRow | null;
}

export interface NoticeHistory extends Board {
  source: { id: string; key: string; displayName: string };
  company: { id: string; companyName: string; slug: string | null } | null;
  notices: NoticeRow[];
  noticeEvents: NoticeEvent[];
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface OptOutRequest {
  id: string;
  channel: string;
  kind: RequestKind;
  requesterName: string | null;
  requesterEmail: string;
  companyName: string | null;
  domain: string | null;
  boardId: string | null;
  companyId: string | null;
  message: string | null;
  status: RequestStatus;
  dueAt: string;
  confirmedAt: string | null;
  handledBy: string | null;
  handledAt: string | null;
  resolution: string | null;
  createdAt: string;
  overdue: boolean;
  msLeft: number;
  matchingBoards: Array<{
    id: string;
    boardKey: string;
    displayName: string | null;
    primaryDomain: string | null;
    status: BoardStatus;
    source: { key: string };
  }>;
  /** Listed unclaimed companies the request names, on its domain, or with its name */
  matchingCompanies: Array<{
    id: string;
    companyName: string;
    slug: string | null;
    primaryDomain: string | null;
    openJobs: number;
  }>;
}

export interface NoticeTemplateState {
  templateId: string | null;
  approvedVersion: number | null;
  approvedBy: string | null;
  approvedAt: string | null;
  counselRef: string | null;
  currentVersion: number | null;
  approvedIsCurrent: boolean;
  template: {
    id: string;
    name: string;
    subject: string;
    htmlBody: string;
    textBody: string | null;
    version: number;
    status: string;
    updatedAt: string;
  } | null;
  versions: Array<{
    version: number;
    subject: string;
    createdAt: string;
    createdBy: string | null;
  }>;
  variables: Array<{ key: string; label: string; required: boolean; sample: string }>;
}

export interface ManualDecisionInput {
  decision: 'opt-out' | 'opt-in';
  reason: string;
  evidence?: { forwardedEmail?: string; attachmentUrl?: string; reference?: string };
}

// ── Companies ────────────────────────────────────────────────────────────

export interface CompanyRow {
  id: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  website: string | null;
  primaryDomain: string | null;
  claimStatus: ClaimStatus;
  publicSearchable: boolean;
  mergedIntoId: string | null;
  createdAt: string;
  liveJobs: number;
  _count: { aliases: number; sourceBoards: number; followers: number; registrationMatches: number };
}

export interface CompanyAlias {
  id: string;
  companyId: string;
  kind: 'NAME' | 'DOMAIN' | 'SOURCE_REF';
  value: string;
  confidence: number;
  mappedBy: string;
  createdAt: string;
}

export interface RegistrationMatch {
  id: string;
  companyId: string | null;
  unclaimedCompanyId: string;
  userId: string;
  matchedBy: string;
  matchedValue: string;
  status: CompanyMatchStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
  createdAt: string;
}

/** A part a super-admin removed or replaced, or an opt-out cleared: upkeep leaves it alone */
export interface BrandingLock {
  kind: 'removed' | 'replaced' | 'opt-out';
  by: string | null;
  at: string;
}

/** Where an unclaimed company's logo came from and how its cover was made (ingest/companies/branding.ts) */
export interface CompanyBranding {
  version: 1;
  logo: {
    via: 'feed' | 'workable-account' | 'job-page' | 'website' | 'admin' | 'existing';
    /** Where on the employer's website, or its careers site's named logo */
    how?: string;
    /** A white logo: its sizes are on a dark tile */
    tile?: 'dark';
    sourceKey?: string | null;
    boardKey?: string | null;
    recordId?: string | null;
    pageUrl?: string | null;
    imageUrl?: string | null;
    format?: string | null;
    width?: number | null;
    height?: number | null;
    colour?: string | null;
    publicId?: string | null;
    fetchedAt: string;
  } | null;
  cover: {
    kind: 'generated' | 'admin';
    from?: 'logo' | 'name';
    colour?: string | null;
    publicId?: string | null;
    madeAt: string;
  } | null;
  website?: { value: string; via: string; at: string };
  locked?: { logo?: BrandingLock; cover?: BrandingLock };
  /** The last look at the employer's website */
  websiteCheck?: {
    at: string;
    outcome: string;
    url?: string | null;
  };
  checkedAt?: string;
  nextCheckAt?: string;
  lastOutcome?: string;
  lastError?: string | null;
}

export type BrandingPart = 'logo' | 'cover';

export interface CompanyBrandingView {
  logo: string | null;
  logoVariants: Record<string, string> | null;
  coverImage: string | null;
  coverVariants: Record<string, string> | null;
  website: string | null;
  externalBranding: CompanyBranding | null;
}

export interface CompanyDetail {
  id: string;
  userId: string | null;
  companyName: string;
  slug: string | null;
  logo: string | null;
  logoVariants: Record<string, string> | null;
  coverImage: string | null;
  externalBranding: CompanyBranding | null;
  website: string | null;
  industry: string | null;
  companySize: string | null;
  headquarters: string | null;
  primaryDomain: string | null;
  origin: 'NATIVE' | 'EXTERNAL';
  claimStatus: ClaimStatus;
  publicSearchable: boolean;
  mergedIntoId: string | null;
  mergedInto: { id: string; companyName: string; slug: string | null } | null;
  createdAt: string;
  aliases: CompanyAlias[];
  sourceBoards: Array<{
    id: string;
    boardKey: string;
    displayName: string | null;
    status: BoardStatus;
    source: { key: string; displayName: string };
  }>;
  registrationMatches: RegistrationMatch[];
  _count: { followers: number; reviews: number };
  records: Counts;
  recentJobs: Array<{
    id: string;
    title: string;
    displayTitle?: string;
    state: RecordState;
    city: string | null;
    jobPostId: string | null;
    source: { key: string };
  }>;
}

export interface RegistrationMatchRow extends RegistrationMatch {
  unclaimedCompany: {
    id: string;
    companyName: string;
    slug: string | null;
    primaryDomain: string | null;
  };
  employerCompany: {
    id: string;
    companyName: string;
    slug: string | null;
    website: string | null;
    isVerified: boolean;
  } | null;
}

export interface SalesLead {
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    userId: string | null;
    website: string | null;
  } | null;
  jobs: number;
  lastSeenAt: string | null;
}

// ── Rules ────────────────────────────────────────────────────────────────

export type MappingTarget = Record<string, string | number | boolean | string[]>;
export type MatchMode = 'EXACT' | 'CONTAINS' | 'REGEX';

export interface MappingRule {
  id: string;
  sourceId: string | null;
  field: MappingField;
  matchType: MatchMode;
  pattern: string;
  target: MappingTarget;
  priority: number;
  enabled: boolean;
  hits: number;
  description: string | null;
  seeded: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  source: { key: string; displayName: string } | null;
}

export interface MappingRuleInput {
  sourceId?: string | null;
  field: RuleField;
  matchType: MatchMode;
  pattern: string;
  target: MappingTarget;
  priority?: number;
  enabled?: boolean;
  description?: string;
}

export interface RuleTestResult {
  typed: Array<{ value: string; matched: boolean }>;
  wouldMap: UnmappedValue[];
  wouldMapRecords: number;
  target: MappingTarget;
}

export interface BlocklistEntry {
  id: string;
  type: BlocklistType;
  value: string;
  scope: string;
  reason: string;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface BlocklistInput {
  type: Exclude<BlocklistType, 'EMPLOYER_OPT_OUT'>;
  value: string;
  scope?: string;
  reason: string;
  expiresAt?: string | null;
  applyNow?: boolean;
}

// ── Reports ──────────────────────────────────────────────────────────────

/** Who went to apply on an employer's site through us (External Jobs → Applicants). */
export type ApplicantKind = 'GUEST' | 'CANDIDATE';

export interface ApplicantRow {
  id: string;
  kind: ApplicantKind;
  /** The candidate's account; null for a guest */
  userId: string | null;
  name: string;
  email: string;
  /**
   * E.164: a guest's from the apply form (optional), or a candidate's from their
   * account, else profile, else alternate number (13 Nov 2026). Null when none
   */
  mobileNumber: string | null;
  location: string | null;
  /** Where the last click came from (card, detail, ...) */
  surface: string | null;
  clicks: number;
  firstAt: string;
  lastAt: string;
  jobPost: {
    id: string;
    slug: string | null;
    title: string;
    status: string;
    company: { id: string; companyName: string; slug: string | null } | null;
    source: { id: string; key: string; displayName: string } | null;
  };
}

export interface JobReportRow {
  id: string;
  jobPostId: string;
  userId: string | null;
  reporterEmail: string | null;
  verifiedReporter: boolean;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  dueAt: string;
  resolution: string | null;
  handledBy: string | null;
  handledAt: string | null;
  createdAt: string;
  overdue: boolean;
  msLeft: number;
  jobPost: {
    id: string;
    slug: string | null;
    title: string;
    status: string;
    origin: 'NATIVE' | 'EXTERNAL';
    company: { companyName: string } | null;
    source: { key: string; displayName: string } | null;
    externalLink: {
      id: string;
      state: RecordState;
      hiddenReason: string | null;
      applyUrl: string;
    } | null;
  };
  user: { id: string; email: string; firstName: string | null; lastName: string | null } | null;
}

export type ReportAction = 'hide' | 'blocklist' | 'restore' | 'dismiss' | 'respond';
export type LiveBlocklistType = 'COMPANY_DOMAIN' | 'COMPANY_NAME' | 'APPLY_HOST' | 'EXTERNAL_ID';

export interface ReportResolveInput {
  action: ReportAction;
  resolution: string;
  allForJob?: boolean;
  blocklist?: { type: LiveBlocklistType; reason: string };
  message?: string;
}

// ── Settings ─────────────────────────────────────────────────────────────

export interface GlobalSettings {
  state: EngineState;
  stateChangedAt: string | null;
  stateChangedBy: string | null;
  stateReason: string | null;
  counselCleared: boolean;
  counselRef: string | null;
  counselClearedAt: string | null;
  counselClearedBy: string | null;
  publicApiFullText: boolean;
  globalMaxActive: number;
  publishSharePct: number;
  ranking: {
    nativeBoost: number;
    defaultExternalWeight: number;
    maxExternalShareTop10: number | null;
    homepageMode: 'native_only' | 'native_first' | 'mixed';
  };
  guestExternalApplyRequiresLogin: boolean;
  cityCaps: Record<string, number>;
  categoryCaps: Record<string, number>;
  seo: {
    maxNewIndexablePerDayGlobal: number;
    /** Index external jobs (at publish, and the daily promotion) */
    rampEnabled: boolean;
    searchConsoleHealthy: boolean;
  };
  livenessBudgetPerDay: number;
  /** Websites never contacted before that anything may reach in a day */
  newWebsitesPerDay: number;
  /** 404 and 410 answers after which discovery waits for the next day */
  missingPagesPerDay: number;
  /** Emails telling an employer it is listed */
  noticesPerDay: number;
  /** Board discovery: employers' websites checked a day, spread evenly; 0 stops it */
  discoveryWebsitesPerDay: number;
  /** Board discovery: names tried against each public ATS API a day, spread evenly; 0 stops it */
  discoveryNameProbesPerDay: number;
  quietHours: { enabled: boolean; start: string; end: string };
  unclaimedReviews: 'on' | 'premoderated' | 'off';
  hideAll: HideAllState;
  dailyDigestHourIst: number;
  newRouteDefaults: { publishMode: PublishMode };
  newSourceDefaults: { publishMode: PublishMode | null };
}

export type SettingsPatch = Partial<{
  publicApiFullText: boolean;
  globalMaxActive: number;
  publishSharePct: number;
  ranking: Partial<GlobalSettings['ranking']>;
  guestExternalApplyRequiresLogin: boolean;
  cityCaps: Record<string, number>;
  categoryCaps: Record<string, number>;
  seo: Partial<GlobalSettings['seo']>;
  livenessBudgetPerDay: number;
  newWebsitesPerDay: number;
  missingPagesPerDay: number;
  noticesPerDay: number;
  discoveryWebsitesPerDay: number;
  discoveryNameProbesPerDay: number;
  quietHours: Partial<GlobalSettings['quietHours']>;
  unclaimedReviews: GlobalSettings['unclaimedReviews'];
  dailyDigestHourIst: number;
  newRouteDefaults: Partial<GlobalSettings['newRouteDefaults']>;
  newSourceDefaults: Partial<GlobalSettings['newSourceDefaults']>;
}>;

export interface NotifyPrefs {
  inApp: ChangeKind[];
  dailyDigest: boolean;
  weeklyReport: boolean;
}

export interface SettingsResponse {
  settings: GlobalSettings;
  notify: NotifyPrefs;
  live: number;
}

// ── Government notices ───────────────────────────────────────────────────

export type CopyrightTerms = 'ACKNOWLEDGEMENT' | 'PRIOR_PERMISSION' | 'NONE';

export interface GovWatch {
  id: string;
  sourceId: string;
  name: string;
  domain: string;
  url: string;
  copyrightTerms: CopyrightTerms;
  permissionRef: string | null;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastChangedAt: string | null;
  lastStatus: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  linksSeen: number;
  openFlags: number;
}

export interface GovWatchInput {
  sourceId: string;
  name: string;
  url: string;
  copyrightTerms?: CopyrightTerms;
  permissionRef?: string;
}

export interface GovFlag {
  id: string;
  watchId: string;
  url: string;
  title: string | null;
  status: 'OPEN' | 'ENTERED' | 'DISMISSED';
  dueAt: string;
  enteredBy: string | null;
  enteredAt: string | null;
  externalId: string | null;
  note: string | null;
  createdAt: string;
  overdue: boolean;
  /** Until the due date when the list was read (negative: overdue) */
  msLeft: number;
  watch: {
    id: string;
    name: string;
    domain: string;
    sourceId: string;
    copyrightTerms: CopyrightTerms;
  };
}

export interface GovNoticeInput {
  sourceId: string;
  flagId?: string;
  externalId?: string;
  organisation: string;
  post: string;
  advertNo?: string;
  vacancies?: number;
  eligibility: string;
  ageLimit?: string;
  payScale?: string;
  fee: { charged: boolean; details?: string };
  locations: string[];
  startDate?: string;
  lastDate: string;
  examDate?: string;
  noticeUrl: string;
  applyUrl?: string;
  corrigendumNote?: string;
}

export interface InboundResult {
  runId: string;
  accepted: number;
  rejected: Array<{ externalId: string; code: string; message: string }>;
  closed: number;
}

export interface GovNoticeEntered extends InboundResult {
  externalId: string;
  linkId: string | null;
  state: RecordState | null;
}

export interface GovNoticeForm {
  linkId: string;
  externalId: string;
  sourceId: string;
  state: RecordState;
  form: GovNoticeInput | null;
}

// ── Inbound jobs (manual entry; same shape as the push API) ──────────────

export interface InboundLocation {
  text?: string;
  city?: string;
  region?: string;
  country?: string;
  postalCode?: string;
}

/** A job a partner pushes or a super-admin types in (schema.org-like). */
export interface InboundJob {
  id: string;
  title: string;
  company: { name: string; website?: string; logoUrl?: string; industry?: string; size?: string };
  description: string;
  descriptionIsHtml?: boolean;
  requirements?: string;
  benefits?: string;
  locations?: InboundLocation[];
  remote?: boolean;
  workplaceType?: string;
  employmentType?: string;
  department?: string;
  category?: string;
  industry?: string;
  experience?: string;
  experienceLevel?: string;
  education?: string;
  salary?: { min?: number; max?: number; currency?: string; period?: string; text?: string };
  skills?: string[];
  postedAt?: string;
  updatedAt?: string;
  expiresAt?: string;
  applyUrl: string;
  url?: string;
  openings?: number;
  referenceCode?: string;
  walkIn?: { venue: string; startDate?: string; endDate?: string; time?: string };
  closed?: boolean;
}

// ── Analytics ────────────────────────────────────────────────────────────

export interface AnalyticsFilter {
  from?: string;
  to?: string;
  routeId?: string;
  sourceId?: string;
  medium?: SourceMedium;
  boardId?: string;
  city?: string;
  category?: string;
  compare?: 'yes' | 'no';
}

export interface KeyCount {
  key: string;
  n: number;
}

export interface Analytics {
  range: {
    from: string;
    to: string;
    days: number;
    previous: { from: string; to: string } | null;
  };
  filtersApply: { daily: string[]; perRecord: string[] };
  engine: {
    liveNow: number;
    activeOnLastDay: Change;
    externalSharePct: number | null;
    liveByRoute: Record<string, number>;
    liveBySource: Array<{ sourceId: string; source: string; route: string; live: number }>;
    added: Change;
    updated: Change;
    closed: Change;
    purged: Change;
    series: Array<{
      day: string;
      activeJobs: number;
      newJobs: number;
      updatedJobs: number;
      closedJobs: number;
      purgedJobs: number;
      outboundClicks: number;
      detailViews: number;
    }>;
    uptimePct: number | null;
    hours: { running: number; paused: number; stopped: number };
    changes: Array<{ at: string; state: string; by: string | null }>;
  };
  funnel: {
    fetched: number;
    parsed: number;
    inScope: number;
    created: number;
    updated: number;
    unchanged: number;
    duplicates: number;
    quarantined: number;
    rejected: number;
    staged: number;
    held: number;
    published: number;
    dropOffs: {
      parse: number;
      scope: number;
      duplicates: number;
      quarantined: number;
      rejected: number;
    };
    rejectCodes: Array<{ code: string; n: number }>;
  };
  freshness: {
    listLagP50Sec: number | null;
    listLagP95Sec: number | null;
    removeLagP95Sec: number | null;
    targetListRemoveP95Sec: number;
    averageAgeDays: number | null;
    softHidden: Counts;
  };
  runs: {
    table: Array<{
      source: string;
      operation: string;
      runs: number;
      successPct: number | null;
      partialPct: number | null;
      suspectPct: number | null;
      failurePct: number | null;
      cancelled: number;
      durationP50Ms: number | null;
      durationP95Ms: number | null;
      itemsPerRun: number;
    }>;
    total: Change;
    failed: Change;
    suspect: Change;
    http: Counts;
    openCircuits: number;
    lateOperations: number;
  };
  warehouse: {
    byState: Counts;
    backlog: Array<{ state: string; count: number; avgAgeHours: number | null }>;
    decisions: Counts;
    manualDecisions: Counts;
  };
  quality: {
    distribution: Array<{ range: string; n: number }>;
    quarantined: Change;
    scamSignals: number;
    deadLinkRatePct: number | null;
    deadLinkRatePrevPct: number | null;
    reports: {
      total: number;
      byReason: Counts;
      withinSlaPct: number | null;
      takedowns: number;
      takedownsWithinSlaPct: number | null;
    };
  };
  dedupe: {
    ratePerSource: Array<{
      source: string;
      records: number;
      duplicates: number;
      ratePct: number | null;
    }>;
    clusters: Array<{ status: ClusterStatus; matchType: MatchType; n: number }>;
    reviewed: number;
    winners: Array<{ source: string; n: number }>;
  };
  notices: {
    sent: number;
    delivered: number;
    bounced: number;
    optOutRatePct: number | null;
    consentRatePct: number | null;
    timeToConsentHours: number | null;
    boardsByStatus: Counts;
    boardsLive: number;
  };
  engagement: {
    views: Change;
    applyClicks: Change;
    clickThroughPct: number | null;
    uniqueClickers: Change;
    saves: Change;
    /** Links to these jobs people shared (job shares) */
    shares?: Change;
    appliedElsewhere: Counts;
    appliedElsewhereYes: number;
    nativeApplications: number;
  };
  companies: {
    created: number;
    withLiveJobs: number;
    jobsPerCompany: number;
    registrationMatches: Counts;
  };
  revenue: { estRevenueInr: number; costInr: number; previousEstRevenueInr: number };
  breakdowns: {
    city: KeyCount[];
    category: KeyCount[];
    jobType: KeyCount[];
    experience: KeyCount[];
    topCompanies: KeyCount[];
    topTitles: KeyCount[];
  };
  bySource: Array<{
    sourceId: string;
    source: string;
    route: string;
    medium: SourceMedium;
    active: number;
    added: number;
    closed: number;
    published: number;
    clicks: number;
    views: number;
    deadLinkRatePct: number | null;
    estRevenueInr: number;
  }>;
  today: { published: number; closed: number; applyClicks: number; runs: number };
}
