import type { Role } from './auth';
import type { ListSortParams } from './api';
import type { CandidateProfile } from './candidate';
import type { CompanyProfile } from './employer';

export interface AdminStats {
  totalUsers: number;
  totalCandidates: number;
  totalEmployers: number;
  totalJobs: number;
  activeJobs: number;
  totalApplications: number;
  newUsersToday: number;
  newUsersThisWeek: number;
  newUsersThisMonth: number;
  pendingVerifications: number;
  // Comprehensive stats (from getComprehensiveStats)
  totalAdmins?: number;
  activeThisWeek?: number;
  expiredJobs?: number;
  newJobsThisWeek?: number;
  newJobsThisMonth?: number;
  /** Jobs from the external jobs engine; the job fields above are employers' only */
  externalJobs?: number;
  externalActiveJobs?: number;
  externalNewJobsThisWeek?: number;
  applicationsThisWeek?: number;
  applicationConversionRate?: number;
  verificationsApproved?: number;
  verificationsRejected?: number;
  topSkills?: Array<{ skill: string; count: number }>;
  topLocations?: Array<{ location: string; count: number }>;
  registrationTrends?: Array<{ date: string; count: number }>;
}

export interface RecentActivity {
  users: Array<{
    id: string;
    email: string;
    role: Role;
    createdAt: string;
    firstName: string | null;
  }>;
  jobs: Array<{
    id: string;
    title: string;
    company: { companyName: string } | null;
    createdAt: string;
  }>;
  applications: Array<{
    id: string;
    status: string;
    job: { title: string } | null;
    candidate: { user: { email: string } } | null;
  }>;
}

export interface UserListItem {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: Role;
  isActive: boolean;
  isSuspended: boolean;
  isEmailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Last request the account made (the list sends it; older callers may not) */
  lastActiveAt?: string | null;
  /** The account's picture (a candidate's photo; employers usually have none) */
  avatar?: string | null;
  candidateProfile?: { profileCompleteness?: number; profileImage?: string | null } | null;
  /** An employer's picture is the company logo */
  companyProfile?: {
    id?: string;
    companyName?: string;
    logo?: string | null;
    isVerified?: boolean;
    /** A company or an individual (onboarding, or later Settings) */
    accountType?: 'COMPANY' | 'INDIVIDUAL' | null;
    /** Hires for itself (DIRECT) or for clients (CONSULTANCY) */
    hiringType?: 'DIRECT' | 'CONSULTANCY' | null;
  } | null;
  /**
   * An employer who owns no company but is on another company's team: that
   * company, with its type (the list sends it; null otherwise)
   */
  teamCompany?: {
    companyName: string;
    accountType: 'COMPANY' | 'INDIVIDUAL' | null;
    hiringType: 'DIRECT' | 'CONSULTANCY' | null;
  } | null;
}

export interface UserDetail extends UserListItem {
  avatar: string | null;
  mobileNumber: string | null;
  isMobileVerified: boolean;
  whatsappNumber: string | null;
  isWhatsappVerified: boolean;
  loginAttempts: number;
  updatedAt: string;
  lastActiveAt: string | null;
  candidateProfile?: CandidateProfile; // Full candidate profile data
  companyProfile?: CompanyProfile; // Full employer profile data
  /**
   * Set when the profile EXISTS but the caller lacks
   * `users.candidates.profile.view` / `users.employers.company.view`.
   * Without these, a withheld profile looked identical to an account that
   * simply has none — the difference an operator needs to know.
   */
  candidateProfileRedacted?: boolean;
  companyProfileRedacted?: boolean;
  /** Employer teams: the seats this account holds or held in other companies */
  teamSeats?: Array<{
    id: string;
    role: 'OWNER' | 'ADMIN' | 'RECRUITER' | 'HIRING_MANAGER' | 'BILLING_MANAGER' | 'VIEWER';
    status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
    title: string | null;
    joinedAt: string | null;
    revokedAt: string | null;
    company: {
      id: string;
      companyName: string;
      slug: string | null;
      /** The company's type, as its owner set it (older APIs don't send it) */
      accountType?: 'COMPANY' | 'INDIVIDUAL' | null;
      hiringType?: 'DIRECT' | 'CONSULTANCY' | null;
    };
  }>;
}

/** How an audit entry stands against its seal (backend services/audit-seal.ts) */
export type AuditIntegrityStatus =
  | 'VERIFIED'
  | 'UNCHANGED_SINCE_SEALED'
  | 'MATCHES_WITHOUT_KEY'
  | 'CHANGED'
  | 'OTHER_KEY'
  | 'NO_KEY'
  | 'NOT_SEALED';

export interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  performedBy: string | null;
  /** The person's id as written: kept when their account is deleted, which clears performedBy */
  actorId?: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  sealedAt?: string | null;
  integrity?: { status: AuditIntegrityStatus; sealedAt: string | null };
  user?: { email: string; firstName: string | null; lastName: string | null } | null;
}

export interface AuditLogFilters extends ListSortParams {
  action?: string;
  entity?: string;
  performedBy?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

export interface AnalyticsData {
  period: string;
  registrations: number;
  jobPostings: number;
  applications: number;
}

export interface AnalyticsFilters {
  startDate?: string;
  endDate?: string;
  groupBy?: 'day' | 'week' | 'month';
}

export interface SuspendUserRequest {
  reason: string;
  duration?: number;
}

export interface UpdateUserRoleRequest {
  role: Role;
}

export interface FlagJobRequest {
  reason: string;
}

export interface CreateUserRequest {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: 'CANDIDATE' | 'EMPLOYER' | 'ADMIN';
  /** E.164, optional — matches what /auth/register accepts. */
  mobileNumber?: string;
  /**
   * Initial admin access, honoured by the server only when
   * `role === 'ADMIN'`. Same contract as `adminService.createAdmin` — keys
   * are validated against the permission registry before the account row is
   * written, so a bad payload fails with nothing created.
   */
  roleIds?: string[];
  permissions?: { permissionKey: string; effect?: 'ALLOW' | 'DENY' }[];
  /**
   * EMPLOYER only, and required for one: the company made with the account,
   * checked as at sign-up. A name that resembles a company answers a 409
   * COMPANY_IDENTITY_CONFLICT; sending again with `companyIntent: 'NEW'` and
   * the acknowledged `confirmKeys` makes it as a separate business.
   */
  companyName?: string;
  companyIntent?: 'NEW';
  identityAcknowledged?: string[];
}

/** POST /super-admin/users answers with the new account */
export interface CreatedUser {
  id: string;
  email: string;
  role: CreateUserRequest['role'];
  firstName: string;
  lastName: string;
  createdAt: string;
  /** An employer's company, made with the account; null if it couldn't be (onboarding makes it) */
  company?: { id: string; companyName: string } | null;
  /** The password appears in a known breach (the account is made anyway) */
  breachWarning?: string;
}

export interface UpdateUserProfileRequest {
  firstName?: string;
  lastName?: string;
  email?: string;
  mobileNumber?: string | null;
  whatsappNumber?: string | null;
  isMobileVerified?: boolean;
  isWhatsappVerified?: boolean;
}

export interface AdminResetPasswordRequest {
  newPassword: string;
  otp: string;
}

export interface UserSession {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  isActive: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  deviceName?: string | null;
  browser?: string | null;
  os?: string | null;
  location?: string | null;
  lastActivityAt?: string | null;
}

export interface DailyActiveUsersData {
  date: string;
  total: number;
  candidates: number;
  employers: number;
}

export interface AdminApplication {
  id: string;
  status: string;
  appliedAt: string;
  jobTitle: string;
  companyName: string;
  candidateName: string;
  candidateEmail: string;
  candidateHeadline: string | null;
  /** The candidate's account (their user page). */
  candidateUserId?: string;
  /** Worked out when they applied, as a percentage. */
  matchScore: number | null;
  /** Whether a resume came with the application (staff open it by the application's id). */
  hasResume?: boolean;
}

export interface ApplicationStats {
  total: number;
  byStatus: Record<string, number>;
  dailyTrend: Array<{ date: string; count: number }>;
}

export interface ExportJob {
  jobId: string;
  exportType: 'USER_DATA' | 'CANDIDATE_EXPORT' | 'RESUME_EXPORT';
  format: string | null;
  candidateCount: number;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  userRole: string | null;
  status: string;
  createdAt: string | null;
  processedAt: string | null;
  finishedAt: string | null;
  failedReason: string | null;
  attempts: number;
}

export interface JobApplication {
  id: string;
  jobId: string;
  candidateId: string;
  status: string;
  appliedAt: string;
  matchScore: number | null;
  coverLetter: string | null;
  /** The resume sent with the application, as it was then (its stored file). */
  resumeSnapshot?: string | null;
  job: {
    id: string;
    title: string;
    location: string;
    type: string;
    status: string;
    company: {
      id: string;
      companyName: string;
      logo: string | null;
      industry: string | null;
    };
  };
  candidate: {
    userId: string;
    headline?: string | null;
    user: {
      email: string;
      firstName: string | null;
      lastName: string | null;
    };
  };
}

export interface JobPost {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  _applicationCount: number;
  _savedCount: number;
  company: {
    id: string;
    companyName: string;
    logo: string | null;
    industry: string | null;
    companySize: string | null;
  };
}

export interface VerificationRequest {
  id: string;
  userId: string;
  type: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REQUESTED_CHANGES';
  /** Always null: documents open from the verification queue */
  documentUrl: string | null;
  hasDocument?: boolean;
  data: Record<string, unknown> | null;
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  adminComments: string | null;
  /** An approval withdrawn later (the status reads REJECTED) */
  revokedAt?: string | null;
  revocationReason?: string | null;
}

export interface ImageVariants {
  thumbnail: string;
  small: string;
  medium: string;
  original: string;
}

export interface TrendingJob {
  id: string;
  title: string;
  location: string;
  company: { companyName: string; logo: string | null };
  viewCount: number;
  /** How many times it was shared (job shares) */
  shareCount?: number;
}

export interface TrendingSearch {
  query: string;
  score: number;
}

export interface TrendingData {
  trendingJobs: TrendingJob[];
  trendingSearches: TrendingSearch[];
}

export interface OnlineStats {
  onlineUsers: number;
}

export interface KafkaDlqMessage {
  id: string;
  originalTopic: string;
  partition: number;
  offset: string;
  originalValue: string | null;
  error: string | null;
  stack: string | null;
  timestamp: string;
  replayed: boolean;
  replayedAt: string | null;
  createdAt: string;
}

export interface KafkaLagInfo {
  connected: boolean;
  lag: Record<string, number> | null;
  totalLag: number;
  healthy: boolean;
}

export interface HealthReadyResponse {
  status: string;
  checks: {
    database: string;
    redis: string;
    kafka: KafkaLagInfo;
  };
  timestamp: string;
}
