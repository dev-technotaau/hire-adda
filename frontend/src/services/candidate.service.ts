import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  CandidateProfile,
  CandidateDashboard,
  ProfileCompleteness,
  ResumeReadiness,
  UpdateCandidateRequest,
  CandidateSearchFilters,
  CandidateDashboardAnalytics,
  JobAlert,
  CreateJobAlertRequest,
  UpdateJobAlertRequest,
  ResumeUploadResponse,
  ProfileBoostStatus,
  ActivateProfileBoostResponse,
  CandidateEmployerViewPreview,
} from '@/types/candidate';
import type { Job } from '@/types/job';
import type {
  InterviewPrep,
  PayInsights,
  ProjectBrief,
  StageAlertKind,
  StageAlertsState,
  StageInsights,
} from '@/types/stage-insights';
import type { ParsedResumeData, ResumeParseQuota, ResumeParseStart } from '@/types/resume-parse';
import type { ResumeSheetSource } from '@/types/resume-builder';
import type {
  AnonymousState,
  CandidateConnectRequest,
  ConnectStatus,
} from '@/types/anonymous-profile';
import type { CandidateMenu } from '@/types/candidate-menu';
import { analytics } from '@/lib/analytics/track';
import { blobFromResponse } from '@/lib/open-document';

/**
 * Which of a candidate's resumes an employer asks for: the one sent with an
 * application, or their profile's as it is now. Neither: the newest one they
 * sent this company, else their profile's (backend services/sent-resume.ts).
 */
export interface ResumeChoice {
  applicationId?: string;
  version?: 'current';
}

/**
 * Mirrors `backend/src/config/resume-templates.ts:ResumeTemplateConfig`.
 * Returned by `/candidates/me/resume/templates`.
 */
export interface ResumeTemplate {
  id: string;
  name: string;
  description: string;
  file: string;
  requiresPremium: boolean;
  accentColor: string;
}

export const candidateService = {
  /**
   * My profile as an employer's page shows it (Preview as employer): with
   * the contact locked (the CV database) or visible (unlocked, or a company
   * I applied to). Counts no profile view.
   */
  async getEmployerViewPreview(
    contact: 'locked' | 'visible',
  ): Promise<ApiResponse<CandidateEmployerViewPreview>> {
    const res = await api.get(API.CANDIDATES.EMPLOYER_VIEW, { params: { contact } });
    return res.data;
  },

  async getProfile(): Promise<ApiResponse<CandidateProfile>> {
    const res = await api.get(API.CANDIDATES.ME);
    const body = res.data;
    // Backend wraps in { data: { profile } } — unwrap to match ApiResponse<CandidateProfile>
    return { ...body, data: body.data?.profile ?? body.data };
  },

  async updateProfile(data: UpdateCandidateRequest): Promise<ApiResponse<CandidateProfile>> {
    const res = await api.put(API.CANDIDATES.ME, data);
    const body = res.data;
    return { ...body, data: body.data?.profile ?? body.data };
  },

  async getDashboard(): Promise<ApiResponse<CandidateDashboard>> {
    const res = await api.get(API.CANDIDATES.DASHBOARD);
    const body = res.data;
    const d = body.data;
    // Transform backend shape to frontend CandidateDashboard
    return {
      ...body,
      data: {
        applicationsCount: d?.applications?.total ?? 0,
        savedJobsCount: d?.savedJobsCount ?? 0,
        profileViews: d?.profileViews?.month ?? d?.profileViews ?? 0,
        profileCompleteness: d?.profileCompleteness ?? 0,
        recentApplications: d?.recentApplications ?? [],
      },
    };
  },

  /** First-job interview prep (FP4): their family's and the HR round's questions, an intro draft */
  async getInterviewPrep(family?: string | null): Promise<InterviewPrep> {
    const res = await api.get(API.CANDIDATES.INTERVIEW_PREP, {
      params: family ? { family } : {},
    });
    return res.data.data as InterviewPrep;
  },

  /** An approved project brief for each skill (FP2); null without the fresher toolkit */
  async getProjectBriefs(skills: string[]): Promise<Record<string, ProjectBrief> | null> {
    if (!skills.length) return {};
    const res = await api.get(API.CANDIDATES.PROJECT_BRIEFS, {
      params: { skills: skills.slice(0, 20).join(',') },
    });
    return (res.data.data ?? null) as Record<string, ProjectBrief> | null;
  },

  /** The links their menus show only for some candidates, mostly by career stage */
  async getMenu(): Promise<CandidateMenu> {
    const res = await api.get(API.CANDIDATES.MENU);
    return res.data.data as CandidateMenu;
  },

  /** The anonymous profile's switch (Candidate Premium; EP4) */
  async getAnonymous(): Promise<AnonymousState> {
    const res = await api.get(API.CANDIDATES.ANONYMOUS);
    return res.data.data as AnonymousState;
  },

  async setAnonymous(on: boolean): Promise<AnonymousState> {
    const res = await api.put(API.CANDIDATES.ANONYMOUS, { on });
    return res.data.data as AnonymousState;
  },

  /** Employers' requests to connect, pending first */
  async getConnectRequests(): Promise<CandidateConnectRequest[]> {
    const res = await api.get(API.CANDIDATES.CONNECT_REQUESTS);
    return (res.data.data ?? []) as CandidateConnectRequest[];
  },

  async answerConnectRequest(
    id: string,
    accept: boolean,
  ): Promise<{ status: ConnectStatus; unlocked: boolean }> {
    const res = await api.post(API.CANDIDATES.CONNECT_REQUEST_RESPOND(id), { accept });
    return res.data.data as { status: ConnectStatus; unlocked: boolean };
  },

  /** Pay for their role and level, with its basis; by city, size and their own pay on Premium */
  async getPayInsights(): Promise<PayInsights> {
    const res = await api.get(API.CANDIDATES.PAY_INSIGHTS);
    return res.data.data as PayInsights;
  },

  /** Candidate Premium's stage alerts: walk-ins near them, their notice period, their degree and batch */
  async getStageAlerts(): Promise<StageAlertsState> {
    const res = await api.get(API.CANDIDATES.STAGE_ALERTS);
    return res.data.data as StageAlertsState;
  },

  async setStageAlerts(on: StageAlertKind[]): Promise<StageAlertsState> {
    const res = await api.put(API.CANDIDATES.STAGE_ALERTS, { on });
    return res.data.data as StageAlertsState;
  },

  /** The cards for their career stage (skills jobs ask for, companies hiring freshers, list counts) */
  async getStageInsights(): Promise<StageInsights> {
    const res = await api.get(API.CANDIDATES.STAGE_INSIGHTS);
    return res.data.data as StageInsights;
  },

  async getCompleteness(): Promise<ApiResponse<ProfileCompleteness>> {
    const res = await api.get(API.CANDIDATES.COMPLETENESS);
    const body = res.data;
    const d = body.data;
    // Transform backend { percentage, completed, missing } to { score, sections },
    // with version 2's stage, essentials, extras and next steps (27 Nov 2026)
    return {
      ...body,
      data: {
        score: d?.percentage ?? d?.score ?? 0,
        sections: [
          ...(d?.completed ?? []).map((name: string) => ({ name, completed: true, weight: 1 })),
          ...(d?.missing ?? []).map((name: string) => ({ name, completed: false, weight: 1 })),
          ...(d?.sections ?? []),
        ],
        ...(d?.version === 2
          ? {
              version: 2 as const,
              stage: d.stage,
              level: d.level ?? null,
              essentials: d.essentials ?? [],
              extras: d.extras,
              nextSteps: d.nextSteps ?? [],
            }
          : {}),
      },
    };
  },

  async uploadResume(file: File): Promise<ApiResponse<ResumeUploadResponse>> {
    const formData = new FormData();
    formData.append('resume', file);
    const res = await api.post(API.CANDIDATES.RESUME, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    // Conversion: a resume uploaded (the API records it too)
    analytics.track({ name: 'resume_uploaded', props: { type: file.type || 'unknown' } });
    const body = res.data;
    return {
      ...body,
      data: {
        resume: body.data?.resume ?? '',
        resumeOriginalName: body.data?.resumeOriginalName ?? file.name,
        resumeSize: body.data?.resumeSize ?? file.size,
        resumeMimeType: body.data?.resumeMimeType ?? file.type,
        resumeUploadedAt: body.data?.resumeUploadedAt ?? new Date().toISOString(),
      },
    };
  },

  async uploadAvatar(file: File): Promise<ApiResponse<{ url: string }>> {
    const formData = new FormData();
    formData.append('avatar', file);
    const res = await api.post(API.CANDIDATES.AVATAR, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    const body = res.data;
    // Backend returns { data: { profileImage: "url" } } — normalize to { url }
    return { ...body, data: { url: body.data?.profileImage ?? body.data?.url ?? '' } };
  },

  async removeAvatar(): Promise<ApiResponse<null>> {
    const res = await api.delete(API.CANDIDATES.AVATAR);
    return res.data;
  },

  async deleteResume(type: 'uploaded' | 'generated' | 'both' = 'both'): Promise<ApiResponse<null>> {
    const res = await api.delete(`${API.CANDIDATES.RESUME}?type=${type}`);
    return res.data;
  },

  async getResumeReadiness(): Promise<ApiResponse<ResumeReadiness>> {
    const res = await api.get(API.CANDIDATES.RESUME_READINESS);
    return res.data;
  },

  /**
   * Every template with a made-up candidate (the gallery's cards): HTML, or
   * a picture of a Premium template for a candidate without Premium.
   */
  async getResumeTemplatePreviews(): Promise<ApiResponse<Record<string, ResumeSheetSource>>> {
    const res = await api.get(API.CANDIDATES.RESUME_TEMPLATE_PREVIEWS);
    return res.data;
  },

  /** One template with a made-up candidate, opened to look at before choosing. */
  async getResumeTemplatePreview(
    templateId: string,
  ): Promise<ApiResponse<{ template: ResumeTemplate } & ResumeSheetSource>> {
    const res = await api.get(API.CANDIDATES.RESUME_TEMPLATE_PREVIEW(templateId));
    return res.data;
  },

  async listResumeTemplates(): Promise<ApiResponse<ResumeTemplate[]>> {
    const res = await api.get(API.CANDIDATES.RESUME_TEMPLATES);
    return res.data;
  },

  /** A generated PDF as the profile resume: that version's, or the latest one */
  async useGeneratedResume(designId?: string | null): Promise<ApiResponse<{ resume: string }>> {
    const res = await api.post(
      API.CANDIDATES.RESUME_USE_GENERATED,
      designId ? { designId } : undefined,
    );
    return res.data;
  },

  async getProfileViews(): Promise<
    ApiResponse<{ views: number; recentViews: Array<{ viewerId: string; viewedAt: string }> }>
  > {
    const res = await api.get(API.CANDIDATES.PROFILE_VIEWS);
    return res.data;
  },

  async searchCandidates(
    filters: CandidateSearchFilters,
  ): Promise<PaginatedResponse<CandidateProfile>> {
    const qs = buildQueryString(filters as Record<string, string | undefined>);
    const res = await api.get(`${API.CANDIDATES.SEARCH}${qs}`);
    return res.data;
  },

  async getCandidateProfile(id: string): Promise<ApiResponse<CandidateProfile>> {
    const res = await api.get(API.CANDIDATES.DETAIL(id));
    return res.data;
  },

  async getResumeDownloadUrl(
    candidateUserId: string,
    applicationId?: string,
  ): Promise<ApiResponse<{ url: string }>> {
    const qs = applicationId ? `?applicationId=${applicationId}` : '';
    const res = await api.get(`${API.CANDIDATES.RESUME_DOWNLOAD(candidateUserId)}${qs}`);
    return res.data;
  },

  /**
   * An employer's download of a candidate's CV: the file itself, with
   * "Downloaded via Hire Adda by <company> · <date> · Ref …" at the foot of
   * its pages (backend services/cv-trace.service). Pages use
   * `openCandidateResume` (lib/open-candidate-resume), which says which one
   * comes back.
   */
  async getResumeFile(candidateUserId: string, which: ResumeChoice = {}): Promise<Blob> {
    const res = await api.get(API.CANDIDATES.RESUME_FILE(candidateUserId), {
      params: {
        ...(which.applicationId ? { applicationId: which.applicationId } : {}),
        ...(which.version ? { version: which.version } : {}),
      },
      responseType: 'blob',
      validateStatus: () => true,
    });
    return blobFromResponse(res, 'The resume couldn’t be downloaded');
  },

  /**
   * The candidate's own profile resume, through the API (the file is kept
   * private; it never has a public address).
   */
  async getMyResumeFile(): Promise<Blob> {
    const res = await api.get(API.CANDIDATES.MY_RESUME_FILE, {
      responseType: 'blob',
      validateStatus: () => true,
      // A file, not an answer: more than the client's usual 30 seconds
      timeout: 5 * 60 * 1000,
    });
    return blobFromResponse(res, 'Your resume couldn’t be opened');
  },

  /** Starts an AI parse, taking one from the monthly quota (403 once it's used up). */
  async parseResume(): Promise<ApiResponse<ResumeParseStart>> {
    const res = await api.post(API.CANDIDATES_EXTRA.PARSE_RESUME);
    return res.data;
  },

  async getParsedResumeData(): Promise<ApiResponse<ParsedResumeData | null>> {
    const res = await api.get(API.CANDIDATES_EXTRA.PARSED_RESUME);
    return res.data;
  },

  /** This month's AI resume-parse allowance. */
  async getResumeParseQuota(): Promise<ApiResponse<ResumeParseQuota>> {
    const res = await api.get(API.CANDIDATES_EXTRA.RESUME_PARSE_QUOTA);
    return res.data;
  },

  /** The dashboard's charts, the last 12 weeks (the Analytics page has its own service) */
  async getDashboardAnalytics(): Promise<ApiResponse<CandidateDashboardAnalytics>> {
    const res = await api.get(API.CANDIDATES.ANALYTICS_DASHBOARD);
    return res.data;
  },

  // Job Alerts
  async getJobAlerts(): Promise<ApiResponse<JobAlert[]>> {
    const res = await api.get(API.CANDIDATES_EXTRA.JOB_ALERTS);
    return res.data;
  },

  async createJobAlert(data: CreateJobAlertRequest): Promise<ApiResponse<JobAlert>> {
    const res = await api.post(API.CANDIDATES_EXTRA.JOB_ALERTS, data);
    // Conversion: a job alert set up (every page that makes one comes here)
    analytics.track({
      name: 'job_alert_created',
      props: { frequency: String(data.frequency ?? 'unknown') },
    });
    return res.data;
  },

  async updateJobAlert(id: string, data: UpdateJobAlertRequest): Promise<ApiResponse<JobAlert>> {
    const res = await api.put(API.CANDIDATES_EXTRA.JOB_ALERT_DETAIL(id), data);
    return res.data;
  },

  async deleteJobAlert(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.CANDIDATES_EXTRA.JOB_ALERT_DETAIL(id));
    return res.data;
  },

  async getJobAlertMatches(id: string, page = 1, limit = 20): Promise<PaginatedResponse<Job>> {
    const res = await api.get(
      `${API.CANDIDATES_EXTRA.JOB_ALERT_MATCHES(id)}?page=${page}&limit=${limit}`,
    );
    return res.data;
  },

  // Profile Boost (Candidate Premium — 7-day pool, spent 1 day per activation)
  async getBoostStatus(): Promise<ApiResponse<ProfileBoostStatus>> {
    const res = await api.get(API.CANDIDATES.BOOST);
    return res.data;
  },

  async activateBoost(days?: number): Promise<ApiResponse<ActivateProfileBoostResponse>> {
    const res = await api.post(API.CANDIDATES.BOOST_ACTIVATE, { days });
    return res.data;
  },
};
