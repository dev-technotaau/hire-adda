/**
 * Company integrity: duplicate and impersonation checks, holds, cases,
 * reports and team joining. Mirrors backend/src/services/company-identity,
 * company-integrity, company-join-request and company-integrity-admin.
 */

// ── What a person is shown when their company matches another ──────────

export type IdentityDecision = 'ALLOW' | 'FLAG' | 'CONFIRM' | 'BLOCK';
export type MatchDecision = 'BLOCK' | 'CONFIRM' | 'FLAG' | 'SUGGEST';

export interface PublicIdentityMatch {
  /** The company's id ("hidden-N" for one that isn't public) */
  id: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  status: 'VERIFIED' | 'REGISTERED' | 'UNCLAIMED';
  matchedOn: Array<'NAME' | 'DOMAIN' | 'EMAIL_DOMAIN' | 'LEGAL_ID'>;
  decision: MatchDecision;
  canJoin: boolean;
  canClaim: boolean;
}

/** POST /company-identity/check */
export interface IdentityCheckResult {
  decision: IdentityDecision;
  field: string | null;
  message: string | null;
  confirmKeys: string[];
  matches: PublicIdentityMatch[];
}

/** One entry of a 409 COMPANY_IDENTITY_CONFLICT's `details`. */
export interface IdentityConflictDetail {
  field: string;
  message: string;
  code: 'company_identity';
  decision: 'BLOCK' | 'CONFIRM' | 'CHOOSE' | 'FLAG' | 'ALLOW';
  acknowledgeable: boolean;
  confirmKeys: string[];
  matches: PublicIdentityMatch[];
}

/** The identity conflict inside an API error, or null. */
export function identityConflictOf(err: unknown): IdentityConflictDetail | null {
  const e = err as { code?: string; details?: unknown } | null | undefined;
  if (e?.code !== 'COMPANY_IDENTITY_CONFLICT' || !Array.isArray(e.details)) return null;
  const d = e.details[0] as IdentityConflictDetail | undefined;
  return d && d.code === 'company_identity' ? d : null;
}

// ── Integrity status ────────────────────────────────────────────────────

export type IntegrityStatus = 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';

export type JoinRequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
export type TeamRoleName =
  | 'OWNER'
  | 'ADMIN'
  | 'RECRUITER'
  | 'HIRING_MANAGER'
  | 'BILLING_MANAGER'
  | 'VIEWER';

export interface CompanyBrief {
  id: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  isVerified?: boolean;
}

export interface MyJoinRequest {
  id: string;
  status: JoinRequestStatus;
  message: string | null;
  /** Their job title at the company, as they gave it */
  title?: string | null;
  decisionNote: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  company: CompanyBrief;
}

/** GET /company-identity/me */
export interface EmployerIntegrityStatus {
  company: {
    id: string;
    companyName: string;
    isVerified: boolean;
    integrityStatus: IntegrityStatus;
    integrityReason: string | null;
    integrityUpdatedAt: string | null;
    /** Native jobs a hold or restriction paused */
    pausedJobs: number;
    /** Out of search and the directory while held or restricted */
    hidden: boolean;
    /**
     * Its jobs go to our team before going live, and it can't schedule: not
     * verified, once that rule is on (it starts 30 minutes after its deploy)
     */
    jobsNeedReview?: boolean;
    /** Not verified: jobs waiting for our team before going live */
    jobsInReview?: number;
    /** Not verified: a GST or identity verification is with the reviewers */
    verificationPending?: boolean;
  } | null;
  membership: { role: TeamRoleName; company: CompanyBrief } | null;
  joinRequests: MyJoinRequest[];
  unclaimedMatches: Array<{
    id: string;
    matchedBy: string;
    confirmed: boolean;
    company: CompanyBrief & { primaryDomain: string | null };
  }>;
  pendingAlerts: number;
}

export interface IncomingJoinRequest {
  id: string;
  status: JoinRequestStatus;
  message: string | null;
  role: TeamRoleName | null;
  decisionNote: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  requester: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    avatar: string | null;
    createdAt: string;
  };
}

export interface OwnerAlert {
  id: string;
  reference: string;
  status: CaseStatus;
  matchedOn: string;
  alertedAt: string | null;
  response: 'NOT_US' | 'KNOWN' | null;
  respondedAt: string | null;
  company: {
    companyName: string;
    slug: string | null;
    logo: string | null;
    restricted: boolean;
    createdAt: string;
  };
}

export const REPORT_REASONS = [
  { value: 'IMPERSONATION', label: 'It pretends to be another company' },
  { value: 'FAKE_COMPANY', label: "The company doesn't exist" },
  { value: 'SCAM', label: 'It asked for money, or looks like a scam' },
  { value: 'DUPLICATE', label: 'It duplicates another company page' },
  { value: 'OTHER', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['value'];

// ── Reviewer-facing evidence ────────────────────────────────────────────

export type CheckLevel = 'pass' | 'info' | 'warn' | 'fail';

export interface IdentityCheck {
  id: string;
  level: CheckLevel;
  title: string;
  detail?: string;
}

export interface RegistryRecord {
  provider: string;
  outcome: 'FOUND' | 'NOT_FOUND' | 'ERROR';
  gstin: string;
  status: string | null;
  active: boolean | null;
  legalName: string | null;
  tradeName: string | null;
  registeredOn: string | null;
  /** When a cancelled registration was cancelled (some providers) */
  cancelledOn: string | null;
  constitution: string | null;
  taxpayerType: string | null;
  address: string | null;
  addressState: string | null;
  natureOfBusiness: string[];
  lastUpdated: string | null;
  error: string | null;
  fetchedAt: string;
  cached: boolean;
}

/** The API refuses an approval over a GST registry red flag with these codes (409). */
export const REGISTRY_FLAG_CODES = ['REGISTRY_NOT_FOUND', 'REGISTRY_INACTIVE'];

/** The reviewer's reason for approving over a red flag: at least this long. */
export const REGISTRY_OVERRIDE_MIN_NOTE = 10;

/**
 * What the registry's stored answer says against approving (the API's
 * registryRedFlag): a GSTIN it never issued, or a registration that isn't
 * active. Null otherwise, including when it couldn't be asked.
 */
export function registryRedFlagOf(record: RegistryRecord | null | undefined): string | null {
  if (!record) return null;
  if (record.outcome === 'NOT_FOUND') {
    return `The GST registry has no GSTIN ${record.gstin}: it was never issued, so a certificate for it can't be genuine.`;
  }
  if (record.outcome === 'FOUND' && record.active === false) {
    return `The GST registry says GSTIN ${record.gstin} is ${record.status ?? 'not active'}${record.cancelledOn ? ` (since ${record.cancelledOn})` : ''}: only an active registration shows a running business.`;
  }
  return null;
}

export interface ForensicFlag {
  code: string;
  level: 'info' | 'warn' | 'fail';
  detail: string;
}

export interface DocumentForensics {
  version: 1;
  detectedType: 'pdf' | 'jpeg' | 'png' | 'webp' | 'unknown';
  declaredType: string;
  typeMatches: boolean;
  pdf?: {
    producer: string | null;
    creator: string | null;
    createdAt: string | null;
    modifiedAt: string | null;
    pages: number | null;
    encrypted: boolean;
    revisions: number;
    signatures: number;
  };
  image?: {
    width: number | null;
    height: number | null;
    software: string | null;
    hasExif: boolean;
  };
  flags: ForensicFlag[];
}

export interface DomainHealth {
  domain: string;
  resolves: boolean | null;
  hasMail: boolean | null;
}

// ── Cases (the reviewers' console) ──────────────────────────────────────

export type CaseKind = 'DUPLICATE' | 'IMPERSONATION' | 'SHARED_IDENTIFIER' | 'REPORT';
export type CaseStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';
export type CaseSource =
  | 'REGISTRATION'
  | 'PROFILE_UPDATE'
  | 'VERIFICATION'
  | 'CLAIM'
  | 'SWEEP'
  | 'REPORT'
  | 'ADMIN';
export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export const CASE_KIND_LABEL: Record<CaseKind, string> = {
  DUPLICATE: 'Duplicate',
  IMPERSONATION: 'Impersonation',
  SHARED_IDENTIFIER: 'Shared legal ID',
  REPORT: 'Report',
};

export const CASE_SOURCE_LABEL: Record<CaseSource, string> = {
  REGISTRATION: 'Registration',
  PROFILE_UPDATE: 'Profile change',
  VERIFICATION: 'Verification',
  CLAIM: 'Claim',
  SWEEP: 'Nightly sweep',
  REPORT: 'Report',
  ADMIN: 'Reviewer',
};

export const REASON_LABEL: Record<string, string> = {
  GSTIN: 'Same GSTIN',
  PAN: 'Same PAN',
  CIN: 'Same CIN',
  LLPIN: 'Same LLPIN',
  DOMAIN: 'Same domain',
  EMAIL_DOMAIN: 'Email on its domain',
  NAME_EXACT: 'Same name',
  NAME_LIKE: 'Same name (generic words aside)',
  NAME_SIMILAR: 'Similar name',
  NAME_CONTAINS: 'Contains its name',
  PROTECTED_NAME: 'Protected name',
  CONFIRMED_DIFFERENT: 'Owner says it is different',
  SAYS_PAGE_IS_THEIRS: 'Owner says the page is theirs',
  ADMIN: 'Opened by a reviewer',
  HELD_AT_SIGN_UP: 'Held at sign-up',
};

export function reasonLabel(code: string): string {
  if (REASON_LABEL[code]) return REASON_LABEL[code];
  if (code.startsWith('TRIED_')) return `Tried: ${reasonLabel(code.slice(6)).toLowerCase()}`;
  if (code.startsWith('REPORT_'))
    return `Reported: ${code.slice(7).toLowerCase().replace(/_/g, ' ')}`;
  return code.toLowerCase().replace(/_/g, ' ');
}

export interface CaseCompanyBrief {
  id: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  isVerified: boolean;
  integrityStatus: IntegrityStatus;
  origin: 'NATIVE' | 'EXTERNAL';
  claimStatus: 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';
}

export interface CaseRow {
  id: string;
  reference: string;
  kind: CaseKind;
  status: CaseStatus;
  severity: Severity;
  source: CaseSource;
  reasonCodes: string[];
  ownerResponse: 'NOT_US' | 'KNOWN' | null;
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
  subject: CaseCompanyBrief;
  matched: CaseCompanyBrief | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

/** Cases about the same companies, directly or through one another; a single case is a group of one. */
export interface CaseGroup {
  /** Its first case's */
  id: string;
  /** The one the others are compared with: verified, else the oldest */
  main: CaseCompanyBrief;
  /** Companies in it, the main one included */
  companies: number;
  /** Cases in it; `cases` holds at most the first 50 */
  total: number;
  cases: CaseRow[];
}

/** `total` counts groups; `cases`, every case that matches. */
export interface CaseGroupPage extends Paged<CaseGroup> {
  cases: number;
  /** More match than are grouped: some are on no page */
  partial: boolean;
}

export interface CaseSignal {
  code: string;
  label: string;
  detail?: string | null;
  at: string;
}

export interface CaseCompany {
  id: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  website: string | null;
  primaryDomain: string | null;
  domain: string | null;
  origin: 'NATIVE' | 'EXTERNAL';
  claimStatus: 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';
  isVerified: boolean;
  integrityStatus: IntegrityStatus;
  integrityReason: string | null;
  integrityUpdatedAt: string | null;
  publicSearchable: boolean;
  mergedIntoId: string | null;
  accountType: 'COMPANY' | 'INDIVIDUAL' | null;
  /** Hires for itself (DIRECT) or for clients (CONSULTANCY) */
  hiringType: 'DIRECT' | 'CONSULTANCY' | null;
  foundedYear: number | null;
  gstNumber: string | null;
  panMasked: string | null;
  cinNumber: string | null;
  llpinNumber: string | null;
  city: string | null;
  state: string | null;
  contactEmail: string | null;
  createdAt: string;
  userId: string | null;
  ownerEmailDomain: string | null;
  user: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    role: string;
    createdAt: string;
    lastLoginAt: string | null;
    isEmailVerified: boolean;
    isMobileVerified: boolean;
    isActive: boolean;
    isSuspended: boolean;
  } | null;
  counts: {
    openJobs: number;
    pausedJobs: number;
    totalJobs: number;
    applications: number;
    teamSeats: number;
    followers: number;
    reviews: number;
  };
  verifications: Array<{
    id: string;
    type: string;
    status: string;
    createdAt: string;
    reviewedAt: string | null;
    revokedAt: string | null;
  }>;
  identityChecks: IdentityCheck[];
  registry: RegistryRecord | null;
}

export interface CaseEvent {
  id: string;
  caseId: string;
  type: string;
  actorId: string | null;
  actorName: string | null;
  message: string | null;
  data: Record<string, unknown> | null;
  createdAt: string;
}

export interface CaseDetail {
  case: {
    id: string;
    reference: string;
    kind: CaseKind;
    status: CaseStatus;
    severity: Severity;
    source: CaseSource;
    subjectCompanyId: string;
    matchedCompanyId: string | null;
    signals: CaseSignal[];
    reasonCodes: string[];
    reporterUserId: string | null;
    reporterEmail: string | null;
    reportReason: string | null;
    reportMessage: string | null;
    ownerAlertedAt: string | null;
    ownerResponse: 'NOT_US' | 'KNOWN' | null;
    ownerRespondedAt: string | null;
    resolution: string | null;
    decidedBy: string | null;
    decidedByName: string | null;
    decidedAt: string | null;
    decisionNote: string | null;
    pausedJobIds: string[];
    createdAt: string;
    updatedAt: string;
  };
  subject: CaseCompany;
  matched: CaseCompany | null;
  sharedNow: string[];
  events: CaseEvent[];
  related: Array<{
    id: string;
    reference: string;
    kind: CaseKind;
    status: CaseStatus;
    severity: Severity;
    createdAt: string;
    subject: { companyName: string };
    matched: { companyName: string } | null;
  }>;
  unclaimedMatches: Array<{
    id: string;
    matchedBy: string;
    employerConfirmedAt: string | null;
    unclaimedCompany: { id: string; companyName: string; slug: string | null };
  }>;
  registry: { configured: boolean; portalUrl: string };
}

export interface IntegrityOverview {
  openBySeverity: Record<Severity, number>;
  byStatus: Record<CaseStatus, number>;
  held: { underReview: number; restricted: number };
  unclaimedMatches: { open: number; employerConfirmed: number };
  pendingJoinRequests: number;
  blocklist: number;
  lastSweep: (SweepResult & { at: string }) | null;
  registryConfigured: boolean;
}

/** What one run of the nightly integrity sweep did. */
export interface SweepResult {
  scanned: number;
  pairs: number;
  opened: number;
  updated: number;
  /** Cases nothing supports any more, closed by the check itself (since 26 Dec 2026) */
  closed?: number;
  expiredJoinRequests: number;
  /** Held or restricted companies' live jobs paused and visible pages hidden (each is a path that slipped) */
  enforced?: { pausedJobs: number; hiddenCompanies: number };
}

export type BlockType = 'GSTIN' | 'PAN' | 'CIN' | 'LLPIN' | 'DOMAIN' | 'EMAIL' | 'NAME';

export interface IdentityBlock {
  id: string;
  type: BlockType;
  value: string;
  action: 'BLOCK' | 'REVIEW';
  reason: string;
  caseId: string | null;
  createdBy: string;
  createdByName: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface UnclaimedMatchRow {
  id: string;
  companyId: string | null;
  unclaimedCompanyId: string;
  userId: string;
  matchedBy: string;
  matchedValue: string;
  status: 'OPEN' | 'MERGED' | 'DISMISSED';
  employerConfirmedAt: string | null;
  decidedAt: string | null;
  note: string | null;
  createdAt: string;
  unclaimedCompany: {
    id: string;
    companyName: string;
    slug: string | null;
    primaryDomain: string | null;
    logo: string | null;
  };
  employerCompany: {
    id: string;
    companyName: string;
    slug: string | null;
    website: string | null;
    isVerified: boolean;
    integrityStatus: IntegrityStatus;
  } | null;
}

export interface IntegritySettings {
  enforcement: {
    enabled: boolean;
    holdOnVerifiedNameMatch: boolean;
    holdOnUnclaimedNameMatch: boolean;
    blockVerifiedDomainReuse: boolean;
    blockVerifiedPanReuse: boolean;
  };
  matching: { similarNameThreshold: number };
  alerts: {
    notifyVerifiedOwners: boolean;
    restrictOnOwnerDenial: boolean;
    emailReviewersFrom: Severity | 'NONE';
  };
  claims: { blockDisposableEmail: boolean };
  registry: { autoCheck: boolean };
  sweep: { enabled: boolean };
  joinRequests: { expiryDays: number };
}
