import type {
  DocumentForensics,
  DomainHealth,
  IdentityCheck,
  RegistryRecord,
} from '@/types/company-integrity';

/**
 * Company claims: someone who represents a company listed on Hire Adda (an
 * unclaimed profile, or a registered company that isn't verified) proves it
 * with GST/PAN documents, a reviewer decides, and the approved claimant sets
 * up the company's account. Mirrors backend/src/services/company-claim*.ts.
 */

export type ClaimStatus =
  | 'SUBMITTED'
  | 'INFO_REQUESTED'
  | 'RESUBMITTED'
  | 'APPROVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CANCELLED';

export type ClaimSubject = 'UNCLAIMED_PROFILE' | 'REGISTERED_ACCOUNT';

export type ClaimRelationship =
  | 'FOUNDER_OWNER'
  | 'DIRECTOR_PARTNER'
  | 'AUTHORISED_SIGNATORY'
  | 'HR_TALENT'
  | 'EMPLOYEE';

export type ClaimDocumentKind =
  | 'GST_CERTIFICATE'
  | 'COMPANY_PAN'
  | 'AUTHORISATION_LETTER'
  | 'ID_PROOF'
  | 'INCORPORATION_CERTIFICATE'
  | 'OTHER';

export type ClaimEventType =
  | 'SUBMITTED'
  | 'INFO_REQUESTED'
  | 'RESUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'LINK_RESENT'
  | 'ONBOARDING_OTP_SENT'
  | 'COMPLETED'
  | 'NOTE'
  | 'DOCUMENT_VIEWED';

export interface ClaimUploadLimits {
  maxFileBytes: number;
  maxTotalBytes: number;
  mimeTypes: string[];
}

/** The claim page's view of a company. */
export interface ClaimContext {
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    logo: string | null;
    website: string | null;
    industry: string | null;
    city: string | null;
    state: string | null;
    isVerified: boolean;
    unclaimed: boolean;
  };
  claimable: boolean;
  subject: ClaimSubject | null;
  reason: string | null;
  code: string | null;
  limits: ClaimUploadLimits;
}

export interface SubmitClaimResult {
  id: string;
  reference: string;
  email: string;
}

export interface RequestedItem {
  id: string;
  type: 'DOCUMENT' | 'TEXT';
  label: string;
  hint: string | null;
}

/** What a reviewer asked for (the claimant's information form). */
export interface ClaimInfoRequest {
  reference: string;
  company: { companyName: string; logo: string | null; slug: string | null };
  firstName: string;
  message: string | null;
  items: RequestedItem[];
  expiresAt: string;
  limits: ClaimUploadLimits;
}

/** An approved claim, for the account set-up page. */
export interface ClaimOnboardingContext {
  reference: string;
  subject: ClaimSubject;
  company: { companyName: string; logo: string | null; slug: string | null };
  prefill: { firstName: string; lastName: string; email: string; mobileNumber: string };
  otpPending: boolean;
  pendingEmail: string | null;
  expiresAt: string;
}

export interface StartOnboardingResult {
  email: string;
  resendCooldown: number;
  breachWarning?: string;
}

// ── Reviewers ────────────────────────────────────────────────────────────

export interface ClaimListItem {
  id: string;
  reference: string;
  status: ClaimStatus;
  subject: ClaimSubject;
  firstName: string;
  lastName: string;
  email: string;
  designation: string;
  relationship: ClaimRelationship;
  legalName: string;
  gstNumber: string | null;
  hasGst: boolean;
  emailDomainMatch: boolean;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  documents: number;
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    logo: string | null;
    isVerified: boolean;
  };
}

export interface ClaimList {
  items: ClaimListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts: Partial<Record<ClaimStatus, number>>;
}

export interface ClaimDocument {
  id: string;
  kind: ClaimDocumentKind;
  label: string | null;
  requestItemId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  round: number;
  createdAt: string;
  /** What the file says about itself (company integrity) */
  forensics?: DocumentForensics | null;
  /** The same file sent with other claims or verification requests */
  sameFileElsewhere?: { claims: number; verifications: number };
}

export interface ClaimEvent {
  id: string;
  type: ClaimEventType;
  actorId: string | null;
  actorName: string | null;
  message: string | null;
  note: string | null;
  data: Record<string, unknown> | null;
  createdAt: string;
}

export interface ClaimDetail {
  claim: {
    id: string;
    reference: string;
    companyId: string;
    subject: ClaimSubject;
    status: ClaimStatus;
    subjectUserId: string | null;
    firstName: string;
    lastName: string;
    email: string;
    mobileNumber: string;
    designation: string;
    relationship: ClaimRelationship;
    linkedinUrl: string | null;
    legalName: string;
    hasGst: boolean;
    gstNumber: string | null;
    noGstReason: string | null;
    panNumber: string;
    cinNumber: string | null;
    llpinNumber: string | null;
    website: string | null;
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    state: string;
    pincode: string;
    message: string | null;
    emailDomainMatch: boolean;
    reviewedBy: string | null;
    reviewerName: string | null;
    reviewedAt: string | null;
    decisionMessage: string | null;
    requestedItems: RequestedItem[];
    infoResponses: Record<string, string> | null;
    infoRound: number;
    infoTokenExpiresAt: string | null;
    approvalOptions: { removeTeamMembers?: boolean } | null;
    approvedAt: string | null;
    onboardTokenExpiresAt: string | null;
    pendingEmail: string | null;
    otpSentAt: string | null;
    userId: string | null;
    completedAt: string | null;
    closedAt: string | null;
    userAgent: string | null;
    createdAt: string;
    updatedAt: string;
    onboardLinkActive: boolean;
    infoLinkActive: boolean;
    accountSetupStarted: boolean;
  };
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    logo: string | null;
    website: string | null;
    primaryDomain: string | null;
    industry: string | null;
    city: string | null;
    state: string | null;
    userId: string | null;
    claimStatus: 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';
    isVerified: boolean;
    mergedIntoId: string | null;
    publicSearchable: boolean;
    gstNumber: string | null;
    cinNumber: string | null;
    panNumber: string | null;
    origin: 'NATIVE' | 'EXTERNAL';
    createdAt: string;
    contactEmail: string | null;
  };
  owner: {
    id: string;
    role: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    mobileNumber: string | null;
    isActive: boolean;
    isSuspended: boolean;
    isEmailVerified: boolean;
    mfaEnabled: boolean;
    createdAt: string;
    lastLoginAt: string | null;
  } | null;
  ownerStats: { teamSeats: number; nativeJobs: number; pendingVerifications: number } | null;
  documents: ClaimDocument[];
  events: ClaimEvent[];
  otherClaims: Array<{
    id: string;
    reference: string;
    status: ClaimStatus;
    firstName: string;
    lastName: string;
    email: string;
    createdAt: string;
  }>;
  signals: {
    emailDomainMatch: boolean;
    claimable: boolean;
    claimBlock: string | null;
    ownerChanged: boolean;
    legalClashes: Array<{
      id: string;
      companyName: string;
      slug: string | null;
      gstNumber: string | null;
      cinNumber: string | null;
    }>;
    sameEmailOtherCompanies: number;
    currentGstMismatch: boolean;
    // Company integrity
    identityChecks?: IdentityCheck[];
    registry?: RegistryRecord | null;
    registryConfigured?: boolean;
    panClashes?: Array<{
      id: string;
      companyName: string;
      slug: string | null;
      isVerified: boolean;
    }>;
    /** How alike the declared legal name and the company's name are (0–100) */
    legalNameMatch?: number | null;
    /** Other claims from the same connection in 90 days, with other emails */
    ipReuse?: number;
    emailRisk?: { domain: string | null; freeMail: boolean; disposable: boolean };
    domain?: DomainHealth | null;
    openCases?: Array<{ id: string; reference: string; kind: string; severity: string }>;
    integrityStatus?: 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';
  };
}

export type ClaimDecision =
  | {
      decision: 'APPROVE';
      message?: string;
      removeTeamMembers: boolean;
      note?: string;
      /** Approve although the GST registry says the GSTIN was never issued or isn't active */
      registryOverride?: boolean;
      /** Why (kept in the claim's history) */
      registryOverrideNote?: string;
    }
  | { decision: 'REJECT'; message: string; note?: string }
  | {
      decision: 'REQUEST_INFO';
      message: string;
      items: Array<{ type: 'DOCUMENT' | 'TEXT'; label: string; hint?: string }>;
      note?: string;
    };

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  SUBMITTED: 'Waiting for review',
  INFO_REQUESTED: 'Information requested',
  RESUBMITTED: 'Information received',
  APPROVED: 'Approved — account set-up pending',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

export const CLAIM_RELATIONSHIP_LABEL: Record<ClaimRelationship, string> = {
  FOUNDER_OWNER: 'Founder or owner',
  DIRECTOR_PARTNER: 'Director or partner',
  AUTHORISED_SIGNATORY: 'Authorised signatory',
  HR_TALENT: 'HR or talent acquisition',
  EMPLOYEE: 'Other employee',
};

export const CLAIM_DOCUMENT_LABEL: Record<ClaimDocumentKind, string> = {
  GST_CERTIFICATE: 'GST registration certificate',
  COMPANY_PAN: 'Company PAN card',
  AUTHORISATION_LETTER: 'Authorisation letter',
  ID_PROOF: "Claimant's proof of identity",
  INCORPORATION_CERTIFICATE: 'Certificate of incorporation or registration',
  OTHER: 'Other document',
};

export const CLAIM_SUBJECT_LABEL: Record<ClaimSubject, string> = {
  UNCLAIMED_PROFILE: 'Unclaimed profile',
  REGISTERED_ACCOUNT: 'Registered, unverified company',
};
