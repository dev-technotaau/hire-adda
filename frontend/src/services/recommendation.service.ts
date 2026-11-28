import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import type { ApiResponse, PaginatedData, PaginatedResponse } from '@/types/api';
import type { Job } from '@/types/job';
import type { AnonymousRowFields } from '@/types/anonymous-profile';
import type {
  ApplicantStanding,
  StageCoach,
  BreakdownData,
  BreakdownMeta,
  CloseFitsData,
  CompanyFit,
  DismissReason,
  EmployerCoachData,
  EmployerCoachMeta,
  HiringPrioritiesData,
  HiringPriority,
  JobBenchmark,
  JobCoachData,
  JobDraftCoachFields,
  MatchDetail,
  MatchPrioritiesData,
  MatchPriority,
  MatchSummary,
  ProfileGap,
  RecommendationMeta,
  SkillGapReport,
  SuggestedSearch,
} from '@/types/match';
import type {
  PublicCompanyCardData,
  PublicCompanySearchResult,
} from '@/services/public-companies.service';

export interface RecommendedCandidate extends AnonymousRowFields {
  id: string;
  userId: string;
  headline: string | null;
  currentRole: string | null;
  currentCompany: string | null;
  experienceYears: number;
  skills: string[];
  currentLocation: string | null;
  /** 0–100: how well they fit the job (the match engine) */
  matchScore?: number;
  /** Why: reasons, gaps and the job's skills they have or don't list */
  match?: MatchSummary;
  /** Find Candidates' "Recommended for you": the employer's job they fit best */
  matchedJob?: { id: string; title: string };
  /**
   * The company may see their contact (unlocked, applied to one of its jobs,
   * delivered by Assisted Hiring, or an unlimited-unlock plan). A job's
   * matches carry only this flag; the employer-wide recommendations (Find
   * Candidates, read as CandidateProfile cards) also carry the contact then,
   * and nulls otherwise, like search results.
   */
  contactUnlocked?: boolean;
  user?: {
    firstName: string | null;
    lastName: string | null;
  };
}

/** The recommendations page's filters (all optional; the address keeps them). */
export interface RecommendationFeedFilters {
  workMode?: string;
  type?: string;
  experienceLevel?: string;
  location?: string;
  /** Posted in the last N days (1, 3, 7, 14, 30) */
  postedWithin?: string;
  /** The lowest match to show */
  minMatch?: string;
  sort?: 'match' | 'newest' | 'salary';
  page?: string;
  limit?: string;
}

export type RecommendationFeed = ApiResponse<PaginatedData<Job> & { meta?: RecommendationMeta }>;

export const recommendationService = {
  async getRecommendedJobs(): Promise<PaginatedResponse<Job>> {
    const res = await api.get(API.RECOMMENDATIONS.JOBS);
    return res.data;
  },

  async getRecommendationFeed(filters?: RecommendationFeedFilters): Promise<RecommendationFeed> {
    const qs = filters ? buildQueryString(filters as Record<string, string | undefined>) : '';
    const res = await api.get(`${API.RECOMMENDATIONS.JOBS}${qs}`);
    return res.data;
  },

  /** How the signed-in candidate fits one job (null without a profile). */
  async getJobMatch(
    jobId: string,
  ): Promise<ApiResponse<MatchDetail | null> & { meta?: { profileGaps: ProfileGap[] } }> {
    const res = await api.get(API.RECOMMENDATIONS.JOB_MATCH(jobId));
    return res.data;
  },

  /** Turn a recommended job down, saying why when they choose to. */
  async dismissRecommendation(jobId: string, reason?: DismissReason): Promise<ApiResponse<null>> {
    const res = await api.post(API.RECOMMENDATIONS.DISMISS_JOB(jobId), reason ? { reason } : {});
    return res.data;
  },

  async getRecommendedCandidates(jobId: string): Promise<ApiResponse<RecommendedCandidate[]>> {
    const res = await api.get(API.RECOMMENDATIONS.CANDIDATES(jobId));
    return res.data;
  },

  async getRecommendedCandidatesForEmployer(
    limit = 10,
  ): Promise<ApiResponse<RecommendedCandidate[]>> {
    const res = await api.get(`${API.RECOMMENDATIONS.CANDIDATES_FOR_EMPLOYER}?limit=${limit}`);
    return res.data;
  },

  /**
   * The signed-in candidate's match on jobs a page lists, by job id (up to
   * 60; null without a profile): the public listings are one page for
   * everyone, so the badges come after them.
   */
  async matchJobs(ids: string[]): Promise<Record<string, MatchSummary> | null> {
    const res = await api.get(API.RECOMMENDATIONS.JOBS_MATCH, {
      params: { ids: ids.slice(0, 60).join(',') },
    });
    return res.data?.data ?? null;
  },

  /** Searches to offer the candidate on the job search ("Searches for you"). */
  async suggestedSearches(): Promise<SuggestedSearch[]> {
    const res = await api.get(API.RECOMMENDATIONS.SEARCHES);
    return res.data?.data?.items ?? [];
  },

  /** How listed companies' open jobs fit the candidate, by company id (those that fit well). */
  async companyFits(ids: string[]): Promise<Record<string, CompanyFit> | null> {
    const res = await api.get(API.RECOMMENDATIONS.COMPANIES_FIT, {
      params: { ids: ids.slice(0, 60).join(',') },
    });
    return res.data?.data ?? null;
  },

  /** "Companies hiring for you": company cards, best fit first, each with its fit. */
  async companiesForYou(limit = 8): Promise<Array<PublicCompanyCardData & { fit: CompanyFit }>> {
    const res = await api.get(API.RECOMMENDATIONS.COMPANIES, { params: { limit } });
    return res.data?.data?.items ?? [];
  },

  // ── Candidate Premium (20 Nov 2026) ──

  /**
   * The match coach for one job: the match for everyone, the whole coach
   * (and standing among applicants) for Candidate Premium, else a preview.
   */
  async getJobCoach(jobId: string): Promise<
    ApiResponse<JobCoachData | null> & {
      meta?: { premium: boolean; profileGaps: ProfileGap[] };
    }
  > {
    const res = await api.get(API.RECOMMENDATIONS.JOB_COACH(jobId));
    return res.data;
  },

  /** Jobs one profile step away (Candidate Premium; `locked` otherwise). */
  async getOneStepJobs(
    page = 1,
    limit = 20,
  ): Promise<ApiResponse<PaginatedData<Job> & { locked?: boolean }>> {
    const res = await api.get(API.RECOMMENDATIONS.ONE_STEP, { params: { page, limit } });
    return res.data;
  },

  /** Skill gaps for the target role (Candidate Premium; null data otherwise). */
  async getSkillGaps(): Promise<
    ApiResponse<SkillGapReport | null> & { meta?: { locked?: boolean } }
  > {
    const res = await api.get(API.RECOMMENDATIONS.SKILL_GAPS);
    return res.data;
  },

  /** What matters most to the candidate, the choices, and whether they're in use. */
  async getPriorities(): Promise<MatchPrioritiesData | null> {
    const res = await api.get(API.RECOMMENDATIONS.PRIORITIES);
    return res.data?.data ?? null;
  },

  /** Save what matters most, in order (Candidate Premium). */
  async setPriorities(priorities: MatchPriority[]): Promise<MatchPriority[]> {
    const res = await api.put(API.RECOMMENDATIONS.PRIORITIES, { priorities });
    return res.data?.data?.priorities ?? priorities;
  },

  /** Where they stand among applicants, by job id (Candidate Premium; null otherwise). */
  /** Candidate Premium's matching for their career stage (FP1, EP2) */
  async getStageCoach(): Promise<StageCoach> {
    const res = await api.get(API.RECOMMENDATIONS.STAGE_COACH);
    return res.data.data as StageCoach;
  },

  async getStandings(jobIds: string[]): Promise<Record<string, ApplicantStanding> | null> {
    const res = await api.get(API.RECOMMENDATIONS.STANDING, {
      params: { jobIds: jobIds.slice(0, 60).join(',') },
    });
    return res.data?.data ?? null;
  },

  /**
   * The companies search in the candidate's best-fit order ("Best fit for
   * you"): the /public/companies answer, each company with its fit.
   */
  async searchCompaniesForYou(
    params: Record<string, string | number | boolean | undefined>,
  ): Promise<PublicCompanySearchResult> {
    const cleaned: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '' && k !== 'sortBy') cleaned[k] = v;
    }
    const res = await api.get(API.RECOMMENDATIONS.COMPANIES_SEARCH, { params: cleaned });
    return res.data?.data ?? { items: [], pagination: { page: 1, limit: 20, total: 0 } };
  },

  // ── The employer plans' matching (20 Nov 2026) ──

  /** The job coach for one of the company's jobs (the whole coach, or its preview). */
  async getEmployerJobCoach(
    jobId: string,
  ): Promise<ApiResponse<EmployerCoachData | null> & { meta?: EmployerCoachMeta }> {
    const res = await api.get(API.RECOMMENDATIONS.EMPLOYER_JOB_COACH(jobId));
    return res.data;
  },

  /** The job coach for a job being written (null data before it has a title). */
  async getDraftJobCoach(
    fields: JobDraftCoachFields,
  ): Promise<ApiResponse<EmployerCoachData | null> & { meta?: EmployerCoachMeta }> {
    const res = await api.post(API.RECOMMENDATIONS.EMPLOYER_DRAFT_COACH, fields);
    return res.data;
  },

  /** Close fits for a live job (`locked` with only their number without the plan). */
  async getCloseFits(jobId: string): Promise<CloseFitsData> {
    const res = await api.get(API.RECOMMENDATIONS.EMPLOYER_CLOSE_FITS(jobId));
    return res.data?.data ?? { items: [], total: 0 };
  },

  /** A job's hiring priorities, the choices, and whether they're in use. */
  async getHiringPriorities(jobId: string): Promise<HiringPrioritiesData | null> {
    const res = await api.get(API.RECOMMENDATIONS.EMPLOYER_PRIORITIES(jobId));
    return res.data?.data ?? null;
  },

  /** Save a job's hiring priorities, in order (the job's or the account's plan). */
  async setHiringPriorities(
    jobId: string,
    priorities: HiringPriority[],
  ): Promise<HiringPriority[]> {
    const res = await api.put(API.RECOMMENDATIONS.EMPLOYER_PRIORITIES(jobId), { priorities });
    return res.data?.data?.priorities ?? priorities;
  },

  /** How a job compares with similar jobs (null data and `locked` without the plan). */
  async getJobBenchmark(
    jobId: string,
  ): Promise<ApiResponse<JobBenchmark | null> & { meta?: { locked?: boolean } }> {
    const res = await api.get(API.RECOMMENDATIONS.EMPLOYER_BENCHMARK(jobId));
    return res.data;
  },

  /** An applicant against the job they applied to (the breakdown, or its preview). */
  async getApplicationBreakdown(
    applicationId: string,
  ): Promise<ApiResponse<BreakdownData | null> & { meta?: BreakdownMeta }> {
    const res = await api.get(API.RECOMMENDATIONS.EMPLOYER_APPLICATION_BREAKDOWN(applicationId));
    return res.data;
  },

  /** A candidate against one of the company's jobs (the breakdown, or its preview). */
  async getCandidateBreakdown(
    candidateId: string,
    jobId: string,
  ): Promise<ApiResponse<BreakdownData | null> & { meta?: BreakdownMeta }> {
    const res = await api.get(API.RECOMMENDATIONS.EMPLOYER_CANDIDATE_BREAKDOWN(candidateId), {
      params: { jobId },
    });
    return res.data;
  },
};
