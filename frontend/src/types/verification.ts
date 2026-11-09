import type { DocumentForensics, IdentityCheck, RegistryRecord } from '@/types/company-integrity';
export type VerificationType = 'GST' | 'EMPLOYMENT' | 'IDENTITY';
export type VerificationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REQUESTED_CHANGES';
export type VerificationPriority = 'NORMAL' | 'HIGH' | 'URGENT';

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
  } | null;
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
