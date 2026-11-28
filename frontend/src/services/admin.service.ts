import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import { fileDateStamp, saveFile } from '@/lib/save-file';
import type { ApiResponse, ListSortParams, PaginatedData, PaginatedResponse } from '@/types/api';
import type {
  CandidateProfile,
  UpdateCandidateRequest,
  VerifiedEmployment,
} from '@/types/candidate';
import type {
  CompanyProfile,
  OfficePhotoList,
  OfficePhotoText,
  UpdateCompanyRequest,
} from '@/types/employer';
import type {
  AdminStats,
  RecentActivity,
  UserListItem,
  UserDetail,
  AuditLog,
  AuditLogFilters,
  AnalyticsData,
  AnalyticsFilters,
  SuspendUserRequest,
  UpdateUserRoleRequest,
  FlagJobRequest,
  CreateUserRequest,
  CreatedUser,
  UpdateUserProfileRequest,
  AdminResetPasswordRequest,
  UserSession,
  DailyActiveUsersData,
  AdminApplication,
  ApplicationStats,
  ExportJob,
  JobApplication,
  JobPost,
  VerificationRequest,
  OnlineStats,
  TrendingData,
  KafkaDlqMessage,
  HealthReadyResponse,
} from '@/types/admin';
import type { Job } from '@/types/job';
import type { AnonymousState } from '@/types/anonymous-profile';
import type { JobReviewQueuePage } from '@/types/job-review';
import type { FeatureFlags } from '@/types/feature-flag';

interface RawStatsData {
  users?: {
    total?: number;
    candidates?: number;
    employers?: number;
    admins?: number;
    newThisWeek?: number;
    newThisMonth?: number;
    activeThisWeek?: number;
  };
  jobs?: {
    total?: number;
    active?: number;
    expired?: number;
    newThisWeek?: number;
    newThisMonth?: number;
    /** The external jobs engine's jobs, apart from employers' (the fields above) */
    external?: { total?: number; active?: number; newThisWeek?: number };
  };
  applications?: { total?: number; thisWeek?: number; conversionRate?: number };
  verifications?: { pending?: number; approved?: number; rejected?: number };
  totalUsers?: number;
  totalCandidates?: number;
  totalEmployers?: number;
  totalJobs?: number;
  activeJobs?: number;
  totalApplications?: number;
  newUsersToday?: number;
  newUsersThisWeek?: number;
  newUsersThisMonth?: number;
  pendingVerifications?: number;
  topSkills?: Array<{ skill: string; count: number }>;
  topLocations?: Array<{ location: string; count: number }>;
  registrationTrends?: Array<{ date: string; count: number }>;
}

function transformStats(body: ApiResponse<RawStatsData>): ApiResponse<AdminStats> {
  const d = body.data;
  return {
    ...body,
    data: {
      totalUsers: d?.users?.total ?? d?.totalUsers ?? 0,
      totalCandidates: d?.users?.candidates ?? d?.totalCandidates ?? 0,
      totalEmployers: d?.users?.employers ?? d?.totalEmployers ?? 0,
      totalJobs: d?.jobs?.total ?? d?.totalJobs ?? 0,
      activeJobs: d?.jobs?.active ?? d?.activeJobs ?? 0,
      totalApplications: d?.applications?.total ?? d?.totalApplications ?? 0,
      newUsersToday: d?.newUsersToday ?? 0,
      newUsersThisWeek: d?.users?.newThisWeek ?? d?.newUsersThisWeek ?? 0,
      newUsersThisMonth: d?.users?.newThisMonth ?? d?.newUsersThisMonth ?? 0,
      pendingVerifications: d?.verifications?.pending ?? d?.pendingVerifications ?? 0,
      // Comprehensive fields
      totalAdmins: d?.users?.admins,
      activeThisWeek: d?.users?.activeThisWeek,
      expiredJobs: d?.jobs?.expired,
      newJobsThisWeek: d?.jobs?.newThisWeek,
      newJobsThisMonth: d?.jobs?.newThisMonth,
      externalJobs: d?.jobs?.external?.total,
      externalActiveJobs: d?.jobs?.external?.active,
      externalNewJobsThisWeek: d?.jobs?.external?.newThisWeek,
      applicationsThisWeek: d?.applications?.thisWeek,
      applicationConversionRate: d?.applications?.conversionRate,
      verificationsApproved: d?.verifications?.approved,
      verificationsRejected: d?.verifications?.rejected,
      topSkills: d?.topSkills,
      topLocations: d?.topLocations,
      registrationTrends: d?.registrationTrends,
    },
  };
}

export const adminService = {
  async getStats(): Promise<ApiResponse<AdminStats>> {
    const res = await api.get(API.ADMIN.STATS);
    return transformStats(res.data);
  },

  async getComprehensiveStats(): Promise<ApiResponse<AdminStats>> {
    const res = await api.get(API.ADMIN.COMPREHENSIVE_STATS);
    return transformStats(res.data);
  },

  async getActivity(): Promise<ApiResponse<RecentActivity>> {
    const res = await api.get(API.ADMIN.ACTIVITY);
    return res.data;
  },

  async getUsers(
    filters?: Record<string, string | number | string[] | undefined>,
  ): Promise<PaginatedResponse<UserListItem>> {
    const qs = buildQueryString(filters || {});
    const res = await api.get(`${API.ADMIN.USERS}${qs}`);
    return res.data;
  },

  async getUserDetails(id: string): Promise<ApiResponse<UserDetail>> {
    const res = await api.get(API.ADMIN.USER_DETAIL(id));
    return res.data;
  },

  async deleteUser(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.ADMIN.DELETE_USER(id));
    return res.data;
  },

  async suspendUser(id: string, data: SuspendUserRequest): Promise<ApiResponse<null>> {
    const res = await api.patch(API.ADMIN.SUSPEND_USER(id), data);
    return res.data;
  },

  async activateUser(id: string): Promise<ApiResponse<null>> {
    const res = await api.patch(API.ADMIN.ACTIVATE_USER(id));
    return res.data;
  },

  async updateUserRole(id: string, data: UpdateUserRoleRequest): Promise<ApiResponse<null>> {
    const res = await api.patch(API.ADMIN.UPDATE_USER_ROLE(id), data);
    return res.data;
  },

  async moderateJob(
    id: string,
    data: { status: string; reason?: string },
  ): Promise<ApiResponse<null>> {
    const res = await api.patch(API.ADMIN.MODERATE_JOB(id), data);
    return res.data;
  },

  async flagJob(id: string, data: FlagJobRequest): Promise<ApiResponse<null>> {
    const res = await api.patch(API.ADMIN.FLAG_JOB(id), data);
    return res.data;
  },

  async getAnalytics(filters?: AnalyticsFilters): Promise<ApiResponse<AnalyticsData[]>> {
    const qs = buildQueryString((filters || {}) as Record<string, string | undefined>);
    const res = await api.get(`${API.ADMIN.ANALYTICS}${qs}`);
    const body = res.data;
    const d = body.data;
    // Backend may return a single summary object → Frontend expects AnalyticsData[]
    if (Array.isArray(d)) return body;
    return {
      ...body,
      data: [
        {
          period: d?.period ?? filters?.groupBy ?? 'month',
          registrations: d?.newRegistrations ?? d?.registrations ?? 0,
          jobPostings: d?.newJobs ?? d?.jobPostings ?? 0,
          applications: d?.totalApplications ?? d?.applications ?? 0,
        },
      ],
    };
  },

  async getAuditLogs(filters?: AuditLogFilters): Promise<PaginatedResponse<AuditLog>> {
    const qs = buildQueryString((filters || {}) as Record<string, string | number | undefined>);
    const res = await api.get(`${API.ADMIN.AUDIT_LOGS}${qs}`);
    return res.data;
  },

  async createAdmin(data: {
    email: string;
    firstName: string;
    lastName: string;
    password: string;
    /** E.164, optional — same shape /auth/register accepts. */
    mobileNumber?: string;
    /**
     * Initial access, applied by the server in the same request. Both are
     * optional — an admin created with neither simply sees an empty console
     * until a super-admin grants something from their Permissions tab.
     *
     * The server validates every key against the registry BEFORE writing the
     * account, so a bad payload fails with nothing created.
     */
    roleIds?: string[];
    permissions?: { permissionKey: string; effect?: 'ALLOW' | 'DENY' }[];
  }): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.CREATE_ADMIN, data);
    return res.data;
  },

  async listAdmins(): Promise<PaginatedResponse<UserListItem>> {
    const res = await api.get(API.SUPER_ADMIN.LIST_ADMINS);
    return res.data;
  },

  async removeAdmin(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REMOVE_ADMIN(id));
    return res.data;
  },

  async exportUsers(): Promise<Blob> {
    const res = await api.get(API.ADMIN.REPORTS.USERS, { responseType: 'blob' });
    return res.data;
  },

  async exportJobs(): Promise<Blob> {
    const res = await api.get(API.ADMIN.REPORTS.JOBS, { responseType: 'blob' });
    return res.data;
  },

  async exportAnalytics(period: 'week' | 'month' | 'year'): Promise<Blob> {
    const res = await api.get(API.ADMIN.REPORTS.ANALYTICS, {
      params: { period },
      responseType: 'blob',
    });
    return res.data;
  },

  // ── Super-Admin User Management ──

  async createUser(data: CreateUserRequest): Promise<ApiResponse<CreatedUser>> {
    const res = await api.post(API.SUPER_ADMIN.CREATE_USER, data);
    return res.data;
  },

  async updateUserProfile(id: string, data: UpdateUserProfileRequest): Promise<ApiResponse<null>> {
    const res = await api.patch(API.SUPER_ADMIN.UPDATE_USER_PROFILE(id), data);
    return res.data;
  },

  async sendPasswordResetOtp(id: string): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.SEND_PASSWORD_RESET_OTP(id));
    return res.data;
  },

  /** Email the account a one-hour link to set its own new password. */
  async sendPasswordResetLink(id: string): Promise<ApiResponse<{ email: string }>> {
    const res = await api.post(API.SUPER_ADMIN.SEND_PASSWORD_RESET_LINK(id));
    return res.data;
  },

  async resetUserPassword(id: string, data: AdminResetPasswordRequest): Promise<ApiResponse<null>> {
    const res = await api.patch(API.SUPER_ADMIN.RESET_USER_PASSWORD(id), data);
    return res.data;
  },

  async deactivateUser(id: string): Promise<ApiResponse<null>> {
    const res = await api.patch(API.SUPER_ADMIN.DEACTIVATE_USER(id));
    return res.data;
  },

  async uploadUserAvatar(id: string, file: File): Promise<ApiResponse<{ avatar: string }>> {
    const formData = new FormData();
    formData.append('avatar', file);
    const res = await api.post(API.SUPER_ADMIN.UPLOAD_USER_AVATAR(id), formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async removeUserAvatar(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REMOVE_USER_AVATAR(id));
    return res.data;
  },

  async getUserSessions(id: string): Promise<ApiResponse<UserSession[]>> {
    const res = await api.get(API.SUPER_ADMIN.USER_SESSIONS(id));
    return res.data;
  },

  async revokeUserSessions(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REVOKE_USER_SESSIONS(id));
    return res.data;
  },

  // ── Daily Active Users ──

  async getDailyActiveUsers(days?: number): Promise<ApiResponse<DailyActiveUsersData[]>> {
    const qs = days ? `?days=${days}` : '';
    const res = await api.get(`${API.ADMIN.DAILY_ACTIVE_USERS}${qs}`);
    return res.data;
  },

  // ── Content Moderation ──

  async getModerationKeywords(): Promise<ApiResponse<string[]>> {
    const res = await api.get(API.ADMIN.MODERATION_KEYWORDS);
    return res.data;
  },

  async addModerationKeyword(keyword: string): Promise<ApiResponse<string[]>> {
    const res = await api.post(API.ADMIN.MODERATION_KEYWORDS, { keyword });
    return res.data;
  },

  async removeModerationKeyword(keyword: string): Promise<ApiResponse<string[]>> {
    const res = await api.delete(API.ADMIN.MODERATION_KEYWORD_DELETE(keyword));
    return res.data;
  },

  // ── Admin Jobs Management ──

  async getJobs(
    filters?: Record<string, string | number | undefined>,
  ): Promise<PaginatedResponse<Job>> {
    const qs = buildQueryString((filters || {}) as Record<string, string | undefined>);
    const res = await api.get(`${API.ADMIN.JOBS}${qs}`);
    return res.data;
  },

  async deleteAdminJob(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.ADMIN.DELETE_JOB(id));
    return res.data;
  },

  // ── Jobs waiting for review (companies that aren't verified) ──

  /** The queue, longest-waiting first. */
  async getJobReviewQueue(params: {
    page?: number;
    limit?: number;
    q?: string;
  }): Promise<ApiResponse<JobReviewQueuePage>> {
    const qs = buildQueryString(params as Record<string, string | number | undefined>);
    const res = await api.get(`${API.ADMIN.JOB_REVIEW_QUEUE}${qs}`);
    return res.data;
  },

  /** Approve it: it goes live now, for the days the employer asked. */
  async approveJobReview(
    id: string,
    data: { note?: string } = {},
  ): Promise<ApiResponse<{ job: Job }>> {
    const res = await api.post(API.ADMIN.JOB_REVIEW_APPROVE(id), data);
    return res.data;
  },

  /** Send it back to the employer as a draft, with the reason (they see it). */
  async rejectJobReview(id: string, data: { reason: string }): Promise<ApiResponse<{ job: Job }>> {
    const res = await api.post(API.ADMIN.JOB_REVIEW_REJECT(id), data);
    return res.data;
  },

  // ── Application Monitoring ──

  async getApplications(
    filters?: Record<string, string | number | undefined>,
  ): Promise<PaginatedResponse<AdminApplication>> {
    const qs = buildQueryString((filters || {}) as Record<string, string | undefined>);
    const res = await api.get(`${API.ADMIN.APPLICATIONS}${qs}`);
    return res.data;
  },

  async getApplicationStats(): Promise<ApiResponse<ApplicationStats>> {
    const res = await api.get(API.ADMIN.APPLICATION_STATS);
    return res.data;
  },

  // ── System Health ──

  async getSystemHealth(): Promise<ApiResponse<Record<string, unknown>>> {
    const res = await api.get(API.HEALTH);
    return res.data;
  },

  // ── Analytics Dashboard (advanced) ──

  async getAnalyticsDashboard(params?: { startDate?: string; endDate?: string }): Promise<
    ApiResponse<{
      userGrowth: unknown;
      applicationFunnel: unknown;
      popularSkills: unknown;
      salaryTrends: unknown;
      jobTrends: unknown;
    }>
  > {
    const qs = buildQueryString((params || {}) as Record<string, string | undefined>);
    const [userGrowth, applicationFunnel, popularSkills, salaryTrends, jobTrends] =
      await Promise.all([
        api.get(`${API.ADVANCED_ANALYTICS.USER_GROWTH}${qs}`),
        api.get(`${API.ADVANCED_ANALYTICS.APPLICATION_FUNNEL}${qs}`),
        api.get(`${API.ADVANCED_ANALYTICS.POPULAR_SKILLS}${qs}`),
        api.get(`${API.ADVANCED_ANALYTICS.SALARY_TRENDS}${qs}`),
        api.get(`${API.ADVANCED_ANALYTICS.JOB_TRENDS}${qs}`),
      ]);
    return {
      status: 'success',
      message: 'Analytics dashboard loaded',
      data: {
        userGrowth: userGrowth.data?.data,
        applicationFunnel: applicationFunnel.data?.data,
        popularSkills: popularSkills.data?.data,
        salaryTrends: salaryTrends.data?.data,
        jobTrends: jobTrends.data?.data,
      },
    };
  },

  // ── Unified Report Export ──

  /**
   * Quick export (users / jobs / analytics).
   *
   * `period` is accepted for back-compat with existing callers but is NOT sent —
   * the backend never read it, which is why every export used to return the
   * whole table regardless. Pass `startDate`/`endDate` (ISO) for a real range,
   * `role` to segment the users export and `status` to segment the jobs export;
   * those three params the backend has always understood.
   *
   * Omitting all of them reproduces the previous behaviour exactly.
   */
  async exportReport(params: {
    type: 'users' | 'jobs' | 'analytics';
    /** @deprecated Never reached the server. Use startDate/endDate. */
    period?: 'week' | 'month' | 'year';
    startDate?: string;
    endDate?: string;
    /** Users export only. */
    role?: string;
    /** Jobs export only. */
    status?: string;
  }): Promise<Blob> {
    const endpoints: Record<string, string> = {
      users: API.ADMIN.REPORTS.USERS,
      jobs: API.ADMIN.REPORTS.JOBS,
      analytics: API.ADMIN.REPORTS.ANALYTICS,
    };
    const query: Record<string, string> = {};
    if (params.startDate) query.startDate = params.startDate;
    if (params.endDate) query.endDate = params.endDate;
    if (params.type === 'users' && params.role) query.role = params.role;
    if (params.type === 'jobs' && params.status) query.status = params.status;

    const res = await api.get(endpoints[params.type], {
      params: Object.keys(query).length > 0 ? query : undefined,
      responseType: 'blob',
    });
    return res.data;
  },

  // ── Email Templates ──

  async getEmailTemplates(): Promise<ApiResponse<unknown>> {
    const res = await api.get(API.ADMIN.EMAIL_TEMPLATES);
    return res.data;
  },

  async previewEmailTemplate(
    templateId: string,
    data?: Record<string, unknown>,
  ): Promise<ApiResponse<unknown>> {
    const res = await api.post(`${API.ADMIN.EMAIL_TEMPLATES}/${templateId}/preview`, data);
    return res.data;
  },

  async testEmailTemplate(templateName: string, toEmail: string): Promise<ApiResponse<unknown>> {
    const res = await api.post(API.ADMIN.EMAIL_TEMPLATES_TEST, {
      templateName,
      toEmail,
    });
    return res.data;
  },

  // ── Kafka Events ──

  async getKafkaEvents(limit?: number): Promise<ApiResponse<unknown>> {
    const res = await api.get(API.ADMIN.KAFKA_EVENTS, { params: { limit } });
    return res.data;
  },

  // ── Live Counters ──

  async getLiveCounters(): Promise<ApiResponse<unknown>> {
    const res = await api.get(API.ADMIN.LIVE_COUNTERS);
    return res.data;
  },

  // ── Feature Flags ──

  async getFeatureFlags(): Promise<ApiResponse<FeatureFlags>> {
    const res = await api.get(API.FEATURE_FLAGS.ALL);
    return res.data;
  },

  // ── Admin MFA Management (Super Admin) ──

  async setupAdminMfa(
    adminId: string,
  ): Promise<ApiResponse<{ secret: string; qrCodeUrl: string }>> {
    const res = await api.post(API.SUPER_ADMIN.MFA_SETUP(adminId));
    return res.data;
  },

  async enableAdminMfa(
    adminId: string,
    token: string,
  ): Promise<ApiResponse<{ backupCodes: string[] }>> {
    const res = await api.post(API.SUPER_ADMIN.MFA_ENABLE(adminId), { token });
    return res.data;
  },

  async disableAdminMfa(adminId: string): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.MFA_DISABLE(adminId));
    return res.data;
  },

  async getAdminMfaStatus(
    adminId: string,
  ): Promise<ApiResponse<{ mfaEnabled: boolean; backupCodesRemaining: number }>> {
    const res = await api.get(API.SUPER_ADMIN.MFA_STATUS(adminId));
    return res.data;
  },

  async regenerateAdminBackupCodes(
    adminId: string,
  ): Promise<ApiResponse<{ backupCodes: string[] }>> {
    const res = await api.post(API.SUPER_ADMIN.MFA_REGEN_BACKUP(adminId));
    return res.data;
  },

  async getAdminSessions(adminId: string): Promise<ApiResponse<UserSession[]>> {
    const res = await api.get(API.SUPER_ADMIN.USER_SESSIONS(adminId));
    return res.data;
  },

  async revokeAdminSessions(adminId: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REVOKE_USER_SESSIONS(adminId));
    return res.data;
  },

  async revokeUserSession(userId: string, sessionId: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REVOKE_USER_SESSION(userId, sessionId));
    return res.data;
  },

  // ── Admin Email / Mobile / WhatsApp Managed Verification ──

  async initiateAdminEmailChange(
    id: string,
    data: { newEmail: string; password: string },
  ): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_EMAIL_INITIATE(id), data);
    return res.data;
  },

  async confirmAdminEmailChange(id: string, data: { otp: string }): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_EMAIL_CONFIRM(id), data);
    return res.data;
  },

  async resendAdminEmailOtp(id: string): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_EMAIL_RESEND(id));
    return res.data;
  },

  async initiateAdminMobileChange(
    id: string,
    data: { mobileNumber: string; password?: string },
  ): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_MOBILE_INITIATE(id), data);
    return res.data;
  },

  async confirmAdminMobileChange(id: string, data: { otp: string }): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_MOBILE_CONFIRM(id), data);
    return res.data;
  },

  async resendAdminMobileOtp(id: string): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_MOBILE_RESEND(id));
    return res.data;
  },

  async removeAdminMobile(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REMOVE_ADMIN_MOBILE(id));
    return res.data;
  },

  async initiateAdminWhatsappVerify(
    id: string,
    data: { mobileNumber: string; whatsappNumber?: string },
  ): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_WHATSAPP_VERIFY(id), data);
    return res.data;
  },

  async initiateAdminWhatsappChange(
    id: string,
    data: { newWhatsappNumber: string; password: string },
  ): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_WHATSAPP_CHANGE(id), data);
    return res.data;
  },

  async confirmAdminWhatsappOtp(id: string, data: { otp: string }): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_WHATSAPP_CONFIRM(id), data);
    return res.data;
  },

  async removeAdminWhatsappNumber(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SUPER_ADMIN.REMOVE_ADMIN_WHATSAPP(id));
    return res.data;
  },

  // ── Admin Password Managed Change ──

  async initiateAdminPasswordChange(
    id: string,
    data: { password: string; newPassword: string },
  ): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_PASSWORD_INITIATE(id), data);
    return res.data;
  },

  async confirmAdminPasswordChange(id: string, data: { otp: string }): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_PASSWORD_CONFIRM(id), data);
    return res.data;
  },

  async resendAdminPasswordOtp(id: string): Promise<ApiResponse<null>> {
    const res = await api.post(API.SUPER_ADMIN.ADMIN_PASSWORD_RESEND(id));
    return res.data;
  },

  // ── Export Job Monitoring ──

  async getExportJobs(
    filters?: Record<string, string | number | undefined>,
  ): Promise<
    ApiResponse<{ items: ExportJob[]; counts: Record<string, number>; page: number; limit: number }>
  > {
    const qs = buildQueryString((filters || {}) as Record<string, string | undefined>);
    const res = await api.get(`${API.ADMIN.EXPORT_JOBS}${qs}`);
    return res.data;
  },

  async cancelExportJob(jobId: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.ADMIN.CANCEL_EXPORT_JOB(jobId));
    return res.data;
  },

  // ── User Applications & Jobs ──

  async getUserApplications(
    userId: string,
    page?: number,
    limit?: number,
    sort?: ListSortParams,
  ): Promise<PaginatedResponse<JobApplication>> {
    const qs = buildQueryString({ page, limit, ...sort });
    const res = await api.get(`/super-admin/users/${userId}/applications${qs}`);
    return res.data;
  },

  async getUserJobs(
    userId: string,
    page?: number,
    limit?: number,
    sort?: ListSortParams,
  ): Promise<PaginatedResponse<JobPost>> {
    const qs = buildQueryString({ page, limit, ...sort });
    const res = await api.get(`/super-admin/users/${userId}/jobs${qs}`);
    return res.data;
  },

  async getUserVerifications(
    userId: string,
    page?: number,
    limit?: number,
  ): Promise<
    ApiResponse<
      PaginatedData<VerificationRequest> & {
        /** A candidate's: what employers see from their verifications (null otherwise) */
        candidate: {
          idVerified: boolean;
          verifiedEmployments: VerifiedEmployment[];
          /** On Candidate Premium (the badge's plan) */
          premium: boolean;
          hasVerifiedBadge: boolean;
        } | null;
      }
    >
  > {
    const qs = buildQueryString({ page, limit });
    const res = await api.get(`/super-admin/users/${userId}/verifications${qs}`);
    return res.data;
  },

  async updateVerificationStatus(
    verificationId: string,
    status: 'APPROVED' | 'REJECTED' | 'REQUESTED_CHANGES',
    reason?: string,
  ): Promise<ApiResponse<null>> {
    const res = await api.patch(`/super-admin/verifications/${verificationId}/status`, {
      status,
      reason,
    });
    return res.data;
  },

  async updateCandidateProfile(
    userId: string,
    data: Record<string, unknown>,
  ): Promise<ApiResponse<null>> {
    const res = await api.patch(`/super-admin/users/${userId}/candidate-profile`, data);
    return res.data;
  },

  async updateCompanyProfile(
    userId: string,
    data: Record<string, unknown>,
  ): Promise<ApiResponse<null>> {
    const res = await api.patch(`/super-admin/users/${userId}/company-profile`, data);
    return res.data;
  },

  // ── Full profile editors (12 Nov 2026): everything the candidate edits on
  // their profile page, or the employer on their company profile page, with
  // the same API rules. `meta.contactHidden`: this staff member may not see
  // the private contact fields, so they're left out (and kept on save).

  async getCandidateProfileFull(
    userId: string,
  ): Promise<ApiResponse<CandidateProfile> & { meta?: { contactHidden?: boolean } }> {
    const res = await api.get(`/super-admin/users/${userId}/candidate-profile/full`);
    return res.data;
  },

  async updateCandidateProfileFull(
    userId: string,
    data: UpdateCandidateRequest,
  ): Promise<ApiResponse<CandidateProfile>> {
    const res = await api.put(`/super-admin/users/${userId}/candidate-profile/full`, data);
    return res.data;
  },

  /** A candidate's anonymous profile (EP4), as staff set it: no plan needed */
  async getCandidateAnonymous(userId: string): Promise<AnonymousState> {
    const res = await api.get(`/super-admin/users/${userId}/candidate-anonymous`);
    return res.data.data as AnonymousState;
  },

  async setCandidateAnonymous(userId: string, on: boolean): Promise<AnonymousState> {
    const res = await api.put(`/super-admin/users/${userId}/candidate-anonymous`, { on });
    return res.data.data as AnonymousState;
  },

  async uploadCandidateResume(
    userId: string,
    file: File,
  ): Promise<ApiResponse<{ resume: string; resumeOriginalName?: string | null }>> {
    const formData = new FormData();
    formData.append('resume', file);
    const res = await api.post(`/super-admin/users/${userId}/candidate-profile/resume`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async deleteCandidateResume(
    userId: string,
    type: 'uploaded' | 'generated' | 'both' = 'both',
  ): Promise<ApiResponse<null>> {
    const res = await api.delete(
      `/super-admin/users/${userId}/candidate-profile/resume?type=${type}`,
    );
    return res.data;
  },

  async uploadCandidatePhoto(userId: string, file: File): Promise<ApiResponse<{ url: string }>> {
    const formData = new FormData();
    formData.append('avatar', file);
    const res = await api.post(`/super-admin/users/${userId}/candidate-profile/photo`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async removeCandidatePhoto(userId: string): Promise<ApiResponse<null>> {
    const res = await api.delete(`/super-admin/users/${userId}/candidate-profile/photo`);
    return res.data;
  },

  async getCompanyProfileFull(
    userId: string,
  ): Promise<ApiResponse<CompanyProfile> & { meta?: { contactHidden?: boolean } }> {
    const res = await api.get(`/super-admin/users/${userId}/company-profile/full`);
    return res.data;
  },

  async updateCompanyProfileFull(
    userId: string,
    data: UpdateCompanyRequest,
  ): Promise<ApiResponse<CompanyProfile>> {
    const res = await api.put(`/super-admin/users/${userId}/company-profile/full`, data);
    return res.data;
  },

  async uploadCompanyLogo(userId: string, file: File): Promise<ApiResponse<{ logo: string }>> {
    const formData = new FormData();
    formData.append('logo', file);
    const res = await api.post(`/super-admin/users/${userId}/company-profile/logo`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async removeCompanyLogo(userId: string): Promise<ApiResponse<null>> {
    const res = await api.delete(`/super-admin/users/${userId}/company-profile/logo`);
    return res.data;
  },

  async uploadCompanyCover(
    userId: string,
    file: File,
  ): Promise<ApiResponse<{ coverImage: string }>> {
    const formData = new FormData();
    formData.append('coverImage', file);
    const res = await api.post(
      `/super-admin/users/${userId}/company-profile/cover-image`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return res.data;
  },

  async removeCompanyCover(userId: string): Promise<ApiResponse<null>> {
    const res = await api.delete(`/super-admin/users/${userId}/company-profile/cover-image`);
    return res.data;
  },

  // A company's office photos, as the employer manages them (12 Nov 2026)

  async getCompanyOfficePhotos(userId: string): Promise<ApiResponse<OfficePhotoList>> {
    const res = await api.get(`/super-admin/users/${userId}/company-profile/office-photos`);
    return res.data;
  },

  async uploadCompanyOfficePhoto(
    userId: string,
    file: File,
    meta: OfficePhotoText = {},
  ): Promise<ApiResponse<OfficePhotoList>> {
    const formData = new FormData();
    if (meta.caption) formData.append('caption', meta.caption);
    if (meta.location) formData.append('location', meta.location);
    formData.append('photo', file);
    const res = await api.post(
      `/super-admin/users/${userId}/company-profile/office-photos`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return res.data;
  },

  async updateCompanyOfficePhoto(
    userId: string,
    photoId: string,
    meta: OfficePhotoText,
  ): Promise<ApiResponse<OfficePhotoList>> {
    const res = await api.patch(
      `/super-admin/users/${userId}/company-profile/office-photos/${encodeURIComponent(photoId)}`,
      meta,
    );
    return res.data;
  },

  async reorderCompanyOfficePhotos(
    userId: string,
    ids: string[],
  ): Promise<ApiResponse<OfficePhotoList>> {
    const res = await api.patch(
      `/super-admin/users/${userId}/company-profile/office-photos/order`,
      { ids },
    );
    return res.data;
  },

  async removeCompanyOfficePhoto(
    userId: string,
    photoId: string,
  ): Promise<ApiResponse<OfficePhotoList>> {
    const res = await api.delete(
      `/super-admin/users/${userId}/company-profile/office-photos/${encodeURIComponent(photoId)}`,
    );
    return res.data;
  },

  /**
   * The selected users as a CSV or Excel file, saved as a download (11 Nov
   * 2026: it used to answer "export queued" and send nothing). Resolves with
   * how many accounts are in it.
   */
  async bulkExportUsers(userIds: string[], format: 'csv' | 'xlsx' = 'csv'): Promise<number> {
    const res = await api.post(
      '/super-admin/users/bulk/export',
      { userIds, format },
      { responseType: 'blob', timeout: 90_000 },
    );
    saveFile(res.data as Blob, `hire-adda-users-${fileDateStamp()}.${format}`);
    const count = Number(res.headers?.['x-export-count']);
    return Number.isFinite(count) && count > 0 ? count : userIds.length;
  },

  async bulkNotifyUsers(
    userIds: string[],
    notification: { title: string; message: string; type?: string },
  ): Promise<ApiResponse<{ count: number }>> {
    const res = await api.post('/super-admin/users/bulk/notify', { userIds, notification });
    return res.data;
  },

  async bulkSuspendUsers(
    userIds: string[],
    reason?: string,
  ): Promise<ApiResponse<{ count: number }>> {
    const res = await api.post('/super-admin/users/bulk/suspend', { userIds, reason });
    return res.data;
  },

  /** Lifts suspensions and deactivations, as activating one account does. */
  async bulkActivateUsers(userIds: string[]): Promise<ApiResponse<{ count: number }>> {
    const res = await api.post('/super-admin/users/bulk/activate', { userIds });
    return res.data;
  },

  /** Each account inactive, signed out everywhere and told. */
  async bulkDeactivateUsers(userIds: string[]): Promise<ApiResponse<{ count: number }>> {
    const res = await api.post('/super-admin/users/bulk/deactivate', { userIds });
    return res.data;
  },

  /** Every session of each account ends. */
  async bulkSignOutUsers(userIds: string[]): Promise<ApiResponse<{ count: number }>> {
    const res = await api.post('/super-admin/users/bulk/sign-out', { userIds });
    return res.data;
  },

  /** A one-hour reset link to each active candidate and employer (others skipped). */
  async bulkSendPasswordResetLinks(
    userIds: string[],
  ): Promise<ApiResponse<{ count: number; skipped: number }>> {
    const res = await api.post('/super-admin/users/bulk/password-reset-link', { userIds });
    return res.data;
  },

  /**
   * Deletes up to 25 accounts (the API's limit per request: each takes the full
   * clean-up); refused ones come back with the reason.
   */
  async bulkDeleteUsers(userIds: string[]): Promise<
    ApiResponse<{
      count: number;
      refused: Array<{ id: string; email: string; reason: string }>;
    }>
  > {
    const res = await api.post('/super-admin/users/bulk/delete', { userIds });
    return res.data;
  },

  // ── Online Stats ──

  async getOnlineStats(): Promise<ApiResponse<OnlineStats>> {
    const res = await api.get(API.ADMIN.ONLINE_STATS);
    return res.data;
  },

  // ── Trending ──

  async getTrending(): Promise<ApiResponse<TrendingData>> {
    const res = await api.get(API.ADMIN.TRENDING);
    return res.data;
  },

  // ── Kafka DLQ ──

  async getDlqMessages(
    page?: number,
    limit?: number,
    replayed?: boolean,
  ): Promise<PaginatedResponse<KafkaDlqMessage>> {
    const params: Record<string, string | number> = {};
    if (page) params.page = page;
    if (limit) params.limit = limit;
    if (replayed !== undefined) params.replayed = String(replayed);
    const qs = buildQueryString(params);
    const res = await api.get(`${API.ADMIN.KAFKA_DLQ}${qs}`);
    return res.data;
  },

  async replayDlqMessage(id: string): Promise<ApiResponse<null>> {
    const res = await api.post(API.ADMIN.KAFKA_DLQ_REPLAY(id));
    return res.data;
  },

  // ── Kafka Event Replay ──

  async replayEvents(
    startTime: string,
    endTime: string,
    eventTypes?: string[],
  ): Promise<ApiResponse<{ replayed: number }>> {
    const res = await api.post(API.ADMIN.KAFKA_REPLAY, { startTime, endTime, eventTypes });
    return res.data;
  },

  // ── Health Ready (with Kafka lag) ──

  async getHealthReady(): Promise<HealthReadyResponse> {
    const res = await api.get(`${API.HEALTH}/ready`);
    return res.data;
  },
};
