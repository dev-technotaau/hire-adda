import type { DocumentForensics, IdentityCheck, RegistryRecord } from '@/types/company-integrity';

export type VerificationType = 'GST' | 'EMPLOYMENT' | 'IDENTITY';
export type VerificationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REQUESTED_CHANGES';
export type VerificationPriority = 'NORMAL' | 'HIGH' | 'URGENT';

/**
 * A company's papers on a company account's identity request (the request's
 * own document, the person's ID, is separate).
 */
export type VerificationDocumentKind =
  | 'COMPANY_PAN'
  | 'REGISTRATION_CERTIFICATE'
  | 'AUTHORISATION_LETTER';

/** One of a company's papers on a request; opens through GET /verifications/:id/document?kind=… */
export interface VerificationCompanyDocument {
  kind: VerificationDocumentKind;
  /** null for a reviewer without the Documents permission */
  fileName: string | null;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  /** Reviewers only: the file exists but opening it needs the Documents permission */
  redacted?: boolean;
  /** false once the retention rule deleted the file (the record stays) */
  available?: boolean;
}

/** What the identity document is (no number is collected). */
export type IdDocumentType =
  | 'PAN'
  | 'AADHAAR'
  | 'PASSPORT'
  | 'DRIVING_LICENCE'
  | 'VOTER_ID'
  | 'OTHER';

/** One step in a request's history. */
export interface VerificationEvent {
  id: string;
  type:
    | 'SUBMITTED'
    | 'RESUBMITTED'
    | 'APPROVED'
    | 'REJECTED'
    | 'CHANGES_REQUESTED'
    | 'REVOKED'
    | 'ESCALATED'
    | 'AUTO_ESCALATED'
    | 'SLA_SET'
    | 'CHAIN_SET'
    | 'CHAIN_CLEARED'
    | 'LEVEL_APPROVED'
    | 'EMPLOYER_CONTACTED'
    | 'EMPLOYER_CONFIRMED'
    | 'EMPLOYER_DENIED'
    | 'DOCUMENT_VIEWED'
    | 'DOCUMENTS_PURGED'
    | (string & {});
  comments: string | null;
  createdAt: string;
  /** Reviewers only */
  metadata?: Record<string, unknown> | null;
  /** Reviewers only; null for the system or a previous employer */
  actor?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string;
  } | null;
}

export interface VerificationRequest {
  id: string;
  userId: string;
  type: VerificationType;
  status: VerificationStatus;
  /**
   * Always null since Oct 2026: documents open through
   * GET /verifications/:id/document (see `openVerificationDocument`).
   */
  documentUrl: string | null;
  /** A document is attached (whether or not this viewer may open it) */
  hasDocument?: boolean;
  documentName?: string | null;
  documentMimeType?: string | null;
  documentSize?: number | null;
  /**
   * Set by the server when a document EXISTS but this reviewer lacks
   * `verifications.documents.view`. Distinguishes "no attachment" from
   * "attachment withheld" — without it a redacted row was indistinguishable
   * from a submission with nothing attached.
   */
  documentRedacted?: boolean;
  /** A company account's identity request: the company's papers (lists leave them out) */
  documents?: VerificationCompanyDocument[];
  /** When the retention rule deleted this request's files (the record stays) */
  documentsPurgedAt?: string | null;
  data: Record<string, unknown> | null;
  reviewedBy?: string | null;
  adminComments: string | null;
  reviewedAt: string | null;
  escalatedAt?: string | null;
  escalatedBy?: string | null;
  escalationReason?: string | null;
  priority?: VerificationPriority;
  slaDeadline: string | null;
  approvalChain?: Array<{
    level: number;
    approverId: string;
    approvedAt?: string;
    comments?: string;
  }> | null;
  currentApprovalLevel?: number | null;
  autoEscalated?: boolean;
  /** An approval withdrawn later (the status reads REJECTED) */
  revokedAt?: string | null;
  revokedBy?: string | null;
  revocationReason?: string | null;
  resubmittedAt?: string | null;
  resubmissionCount?: number;
  createdAt: string;
  updatedAt: string;
  /** The requester's own history (their list only) */
  events?: VerificationEvent[];
  user?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    avatar?: string | null;
    role?: string;
    companyProfile?: {
      id?: string;
      companyName: string;
      slug?: string | null;
      logo?: string | null;
      gstNumber?: string | null;
      isVerified?: boolean;
      accountType?: 'COMPANY' | 'INDIVIDUAL' | null;
      /** Hires for itself (DIRECT) or for clients (CONSULTANCY) */
      hiringType?: 'DIRECT' | 'CONSULTANCY' | null;
    } | null;
    candidateProfile?: { id: string; profileImage?: string | null } | null;
  };
  reviewer?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
  } | null;
}

/** The checks run for a reviewer (detail endpoint). */
export interface VerificationSignals {
  typeAllowedForRole: boolean;
  gstin: {
    value: string | null;
    problem: string | null;
    pan: string | null;
    matchesProfileGstin: boolean | null;
    matchesProfilePan: boolean | null;
    heldBy: { companyName: string; slug: string | null; owned: boolean } | null;
    sameGstinElsewhere: number;
  } | null;
  sameDocumentElsewhere: number;
  account: { ageDays: number; emailVerified: boolean; mobileVerified: boolean };
  /** Company integrity, for an employer's company request (null otherwise) */
  identity: {
    checks: IdentityCheck[];
    duplicates: Array<{
      id: string;
      companyName: string;
      slug: string | null;
      isVerified: boolean;
      integrityStatus: string;
      reasons: string[];
    }>;
    panHeldBy: { companyName: string; slug: string | null } | null;
    integrity: {
      status: 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';
      reason: string | null;
      openCases: Array<{ id: string; reference: string; kind: string; severity: string }>;
    };
    unclaimedMatches: Array<{
      id: string;
      matchedBy: string;
      employerConfirmed: boolean;
      company: { id: string; companyName: string; slug: string | null };
    }>;
    registry: RegistryRecord | null;
    registryConfigured: boolean;
  } | null;
  /** What the attached file says about itself */
  forensics: DocumentForensics | null;
  /** An employer's identity request: what it has to prove (null otherwise) */
  identityProof?: {
    /** A company account (not an individual or proprietor) */
    company: boolean;
    /** The company has a GSTIN on its profile: it is verified with GST, not identity */
    gstRequired: boolean;
    /** The company's papers are needed (a company without a GSTIN) */
    documentsRequired: boolean;
    /** Their role at the company, as they gave it */
    role: string | null;
    /** What an approval would still lack (empty: nothing) */
    missing: string[];
    /** Why the profile's PAN stops an approval (null: it doesn't) */
    panProblem: string | null;
    /**
     * An individual or proprietor account named like a registered company or
     * LLP: the ending ("Pvt Ltd", "LLP"), else null. A warning, not a refusal.
     */
    registeredName?: string | null;
  } | null;
  /** The company's papers: what each file says, and whether other accounts sent it */
  documents?: Array<{
    kind: VerificationDocumentKind;
    forensics: DocumentForensics | null;
    sameFileElsewhere: number;
  }>;
  /**
   * An employer's company request: whether a verified work email ties the
   * account to the company's website domain (null otherwise)
   */
  workEmail?: {
    /** The requester's email domain */
    domain: string | null;
    verified: boolean;
    freeMail: boolean;
    disposable: boolean;
    /** The website's domain on the company profile (null: no website) */
    websiteDomain: string | null;
    /** The requester's own address is on the website's domain (null: nothing to compare) */
    matchesWebsite: boolean | null;
    /** A verified address of the owner or a teammate is on the website's domain */
    teamMatch: boolean;
  } | null;
  /** A candidate's identity request: whose name the ID has to carry (null otherwise) */
  candidateIdentity?: {
    accountName: string;
    /** What they typed as the name on the document (null: not given) */
    nameOnDocument: string | null;
    /** That typed name isn't the account's (case and spacing aside) */
    nameDiffers: boolean;
  } | null;
  /** A candidate's employment request: what proves the job (null otherwise) */
  employment?: {
    companyName: string | null;
    designation: string | null;
    hasDocument: boolean;
    /** The former employer our team wrote to, and their reply */
    contact: {
      email: string;
      domain: string | null;
      freeMail: boolean;
      disposable: boolean;
      /** One of the candidate's own addresses */
      candidatesOwn: boolean;
      sentAt: string | null;
      response: 'confirm' | 'deny' | null;
      respondedAt: string | null;
      comments: string | null;
    } | null;
    /** A company on Hire Adda by that name, with its website's domain */
    companyOnSite: {
      companyName: string;
      slug: string | null;
      websiteDomain: string | null;
    } | null;
    /** The HR address is on that company's website domain (null: nothing to compare) */
    contactMatchesCompany: boolean | null;
    /** The jobs the candidate's own profile lists */
    profileExperience: Array<{
      company: string | null;
      role: string | null;
      from: string | null;
      to: string | null;
    }>;
    /** The claimed company is among them (null: nothing to compare) */
    onProfile: boolean | null;
  } | null;
}

export interface VerificationDetail {
  request: VerificationRequest;
  user: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    avatar: string | null;
    role: string;
    createdAt: string;
    isActive: boolean;
    isSuspended: boolean;
    isEmailVerified: boolean;
    isMobileVerified: boolean;
    companyProfile: {
      id: string;
      companyName: string;
      slug: string | null;
      logo: string | null;
      gstNumber: string | null;
      panLast4: string | null;
      cinNumber: string | null;
      llpinNumber: string | null;
      accountType: 'COMPANY' | 'INDIVIDUAL' | null;
      hiringType: 'DIRECT' | 'CONSULTANCY' | null;
      website: string | null;
      city: string | null;
      state: string | null;
      isVerified: boolean;
      claimStatus: 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';
      createdAt: string;
    } | null;
    candidateProfile: {
      id: string;
      headline: string | null;
      currentCompany: string | null;
      profileImage: string | null;
    } | null;
  };
  events: VerificationEvent[];
  /** The approval chain with who each level is (empty: decided by one reviewer) */
  chain: Array<{
    level: number;
    approverId: string;
    approvedAt?: string;
    comments?: string;
    approver: {
      id: string;
      firstName: string | null;
      lastName: string | null;
      email: string;
    } | null;
  }>;
  otherRequests: Array<{
    id: string;
    type: VerificationType;
    status: VerificationStatus;
    createdAt: string;
    reviewedAt: string | null;
    revokedAt: string | null;
  }>;
  signals: VerificationSignals;
}

/** What the requester's verification page needs besides the list. */
export interface VerificationSummary {
  role: string;
  allowedTypes: VerificationType[];
  documentRequired: VerificationType[];
  slaHours: Record<VerificationType, number>;
  company: {
    hasProfile: boolean;
    companyName: string | null;
    accountType: 'COMPANY' | 'INDIVIDUAL' | null;
    gstNumber: string | null;
    isVerified: boolean;
    /** null on a verified company: verified through a company claim */
    verifiedBy: { type: VerificationType; at: string | null } | null;
    /** A team member's view of the owner's company: the owner asks for verification */
    teamSeat?: boolean;
    /**
     * A verified company: whether its badge proves the company itself (GST,
     * identity with the company's papers, or a claim), so it survives a switch
     * from Individual to Company. Null when not verified.
     */
    badgeProvesCompany?: boolean | null;
    /** A verified company: when the badge was granted (null: not verified, or no date on record) */
    verifiedAt?: string | null;
    /** A verified company: when the two-year badge runs out (null: not verified, or no date) */
    expiresAt?: string | null;
    /** The badge runs out within 60 days (or has): a renewal request can be made now */
    renewalOpen?: boolean;
    /** What proving the company takes (backend companyProofRules) */
    proof?: {
      /** Identity is not offered: the company has a GSTIN, so it is verified with GST */
      gstRequired: boolean;
      /** Identity also needs the company's papers (a company without a GSTIN) */
      companyDocuments: boolean;
      /** Why the profile's PAN stops identity verification (null: it doesn't) */
      identityPanProblem: string | null;
    };
  } | null;
}

/** What last checked a verified company's GSTIN (backend gst-recheck.service.ts). */
export type GstLastCheckSource = 'VERIFICATION' | 'CLAIM' | 'LOOKUP' | 'REGISTRY' | 'MANUAL';

/** A verified company whose GSTIN is due a re-check (super admins). */
export interface GstRecheckDue {
  companyId: string;
  companyName: string;
  slug: string | null;
  /** The company owner's user id (the badge is revoked through them) */
  ownerId: string;
  gstin: string;
  verifiedAt: string | null;
  /**
   * DUE: the re-check period has passed. INACTIVE: the last check found the
   * registration cancelled, suspended or not found, and the badge is still on
   * (listed until the badge is revoked or a later check finds it active).
   */
  reason: 'DUE' | 'INACTIVE';
  /** The last time anything checked this GSTIN (null: never) */
  lastCheck: {
    at: string;
    source: GstLastCheckSource;
    /** The registry's or the super admin's word for it, when known */
    status: string | null;
    active: boolean | null;
  } | null;
  /** When the re-check fell due */
  dueSince: string;
  /** The registry's stored answer (read from the store: no lookup, no cost) */
  stored: RegistryRecord | null;
}

export interface GstRechecksResponse {
  items: GstRecheckDue[];
  /** Days after its last check that a GSTIN is due another */
  recheckDays: number;
  /** A paid registry API is set up (else only manual checks) */
  registryConfigured: boolean;
  /** The GST portal's taxpayer search, for checking by hand */
  portalUrl: string;
}

/** What a super admin found on the GST portal. */
export type GstManualStatus = 'ACTIVE' | 'CANCELLED' | 'SUSPENDED' | 'NOT_FOUND' | 'OTHER';

/** A recorded re-check (GstRecheck). */
export interface GstRecheck {
  id: string;
  companyId: string;
  gstin: string;
  method: 'REGISTRY' | 'MANUAL';
  status: string | null;
  active: boolean | null;
  note: string | null;
  checkedById: string | null;
  createdAt: string;
}

/** An admin who can be put in a request's approval chain. */
export interface EligibleApprover {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  role: string;
}

export interface CreateVerificationRequest {
  type: VerificationType;
  data?: Record<string, unknown>;
}

export interface ReviewVerificationRequest {
  status: VerificationStatus;
  comments?: string;
  /** Company integrity: the reviewer checked a held company is the business it says it is */
  integrityConfirmed?: boolean;
  /** Unclaimed pages to merge into the company once it is verified */
  mergeUnclaimedIds?: string[];
  /** Approve although the GST registry says the GSTIN was never issued or isn't active */
  registryOverride?: boolean;
  /** Why (kept in the request's history) */
  registryOverrideNote?: string;
}

export interface EscalateVerificationRequest {
  reason: string;
}

export interface VerificationStats {
  pending: number;
  approved: number;
  rejected: number;
  requestedChanges: number;
  revoked?: number;
  overdue?: number;
  total: number;
  byStatus?: Record<string, number>;
  byType?: Record<string, number>;
}

export interface VerificationFilters {
  type?: VerificationType;
  /** REVOKED is a filter only: an approval withdrawn later */
  status?: VerificationStatus | 'REVOKED';
  priority?: VerificationPriority;
  subject?: 'CANDIDATE' | 'EMPLOYER';
  search?: string;
  overdue?: 'true';
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}
