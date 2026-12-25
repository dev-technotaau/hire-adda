import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  Job,
  JobApplication,
  CreateJobRequest,
  UpdateJobPayload,
  JobSearchFilters,
  ScreeningAnswerInput,
  HrContactChannel,
  HrContactReveal,
} from '@/types/job';
import { analytics } from '@/lib/analytics/track';

/** A page of a job's applicants, with how many of all of them stand at each stage */
type JobApplicationsPage = PaginatedResponse<JobApplication> & {
  data: { statusCounts?: Record<string, number> };
};

export const jobService = {
  async searchJobs(filters: JobSearchFilters): Promise<PaginatedResponse<Job>> {
    const qs = buildQueryString(filters as Record<string, string | undefined>);
    const res = await api.get(`${API.JOBS.SEARCH}${qs}`);
    return res.data;
  },

  async getJob(id: string): Promise<ApiResponse<Job>> {
    const res = await api.get(API.JOBS.DETAIL(id));
    const body = res.data;
    // Backend wraps as { data: { job } } — unwrap to { data: Job }
    return { ...body, data: body.data?.job ?? body.data };
  },

  async createJob(data: CreateJobRequest): Promise<ApiResponse<Job>> {
    const res = await api.post(API.JOBS.CREATE, data);
    const body = res.data;
    return { ...body, data: body.data?.job ?? body.data };
  },

  async updateJob(id: string, data: UpdateJobPayload): Promise<ApiResponse<Job>> {
    const res = await api.put(API.JOBS.UPDATE(id), data);
    const body = res.data;
    return { ...body, data: body.data?.job ?? body.data };
  },

  async deactivateJob(id: string): Promise<ApiResponse<Job>> {
    const res = await api.patch(API.JOBS.DEACTIVATE(id));
    const body = res.data;
    return { ...body, data: body.data?.job ?? body.data };
  },

  async cloneJob(id: string): Promise<ApiResponse<Job>> {
    const res = await api.post(API.JOBS.CLONE(id));
    const body = res.data;
    return { ...body, data: body.data?.job ?? body.data };
  },

  /**
   * Take a job back while it waits for review (a company that isn't
   * verified): a draft again, and the job credit sending it spent goes back.
   */
  async withdrawJobReview(id: string): Promise<ApiResponse<{ job: Job; creditReturned: boolean }>> {
    const res = await api.patch(API.JOBS.WITHDRAW_REVIEW(id));
    return res.data;
  },

  async applyToJob(
    id: string,
    data?: { coverLetter?: string; screeningAnswers?: ScreeningAnswerInput[] },
  ): Promise<ApiResponse<JobApplication>> {
    const res = await api.post(API.JOBS.APPLY(id), data);
    const body = res.data;
    return { ...body, data: body.data?.application ?? body.data };
  },

  /** Save a job (`saved` true) or take it off the saved list; asking twice changes nothing. */
  async setJobSaved(id: string, saved: boolean): Promise<ApiResponse<{ saved: boolean }>> {
    const res = await api.post(API.JOBS.SAVE(id), { saved });
    if ((res.data as ApiResponse<{ saved: boolean }>)?.data?.saved) {
      analytics.track({ name: 'job_save', props: { jobId: id } });
    }
    return res.data;
  },

  /** Every job the candidate has saved (the list endpoint pages at 100). */
  async getSavedJobIds(): Promise<string[]> {
    const res = await api.get(API.JOBS.SAVED_IDS);
    return res.data?.data?.saved ?? [];
  },

  /**
   * "Call HR" / "WhatsApp HR": reveal the recruiter's number. Candidates on a
   * paid plan only (402 otherwise); each reveal is logged and rate-limited.
   */
  async revealHrContact(
    id: string,
    channel: HrContactChannel,
  ): Promise<ApiResponse<HrContactReveal>> {
    const res = await api.post(API.JOBS.HR_CONTACT(id), { channel });
    return res.data;
  },

  async getSavedJobs(page?: number, limit?: number): Promise<PaginatedResponse<Job>> {
    const qs = buildQueryString({ page, limit });
    const res = await api.get(`${API.JOBS.SAVED}${qs}`);
    return res.data;
  },

  async getAppliedJobs(
    page?: number,
    limit?: number,
    status?: string,
  ): Promise<PaginatedResponse<JobApplication>> {
    const qs = buildQueryString({ page, limit, status });
    const res = await api.get(`${API.JOBS.APPLIED}${qs}`);
    return res.data;
  },

  /**
   * Every job the candidate applied to here, and every external job they said
   * they applied to on the employer's site (the list endpoint pages at 100).
   */
  async getAppliedJobIds(): Promise<{ applied: string[]; appliedElsewhere: string[] }> {
    const res = await api.get(API.JOBS.APPLIED_IDS);
    return res.data?.data ?? { applied: [], appliedElsewhere: [] };
  },

  async getMyJobs(page?: number, limit?: number, status?: string): Promise<PaginatedResponse<Job>> {
    const qs = buildQueryString({ page, limit, status });
    const res = await api.get(`${API.JOBS.MY_JOBS}${qs}`);
    return res.data;
  },

  async getApplication(id: string): Promise<ApiResponse<JobApplication>> {
    const res = await api.get(API.JOBS.APPLICATION_DETAIL(id));
    return res.data;
  },

  async getJobApplications(
    jobId: string,
    page?: number,
    limit?: number,
    status?: string,
    /** newest (default), oldest, or match: the best match first (20 Nov 2026) */
    sortBy?: 'newest' | 'oldest' | 'match',
  ): Promise<JobApplicationsPage> {
    const qs = buildQueryString({
      page,
      limit,
      status,
      sortBy: sortBy && sortBy !== 'newest' ? sortBy : undefined,
    });
    const res = await api.get(`${API.JOBS.APPLICATIONS(jobId)}${qs}`);
    return res.data;
  },

  /**
   * Record hires made off-platform for a posting (absolute count, not a delta).
   * The server clamps it against on-platform hires and auto-closes the job
   * when this tips it to fully filled.
   */
  async updateOfflineHires(
    jobId: string,
    offlineHiresCount: number,
  ): Promise<
    ApiResponse<{
      job: {
        id: string;
        numberOfOpenings: number | null;
        offlineHiresCount: number;
        status: string;
        onPlatformHires: number;
      };
    }>
  > {
    const res = await api.patch(API.JOBS.OFFLINE_HIRES(jobId), { offlineHiresCount });
    return res.data;
  },

  async updateApplicationStatus(
    applicationId: string,
    data: { status: string; rejectionReason?: string },
  ): Promise<ApiResponse<JobApplication>> {
    const res = await api.patch(API.JOBS.UPDATE_APPLICATION(applicationId), data);
    return res.data;
  },

  async withdrawApplication(applicationId: string): Promise<ApiResponse<JobApplication>> {
    const res = await api.patch(API.JOBS.WITHDRAW_APPLICATION(applicationId));
    return res.data;
  },
};
