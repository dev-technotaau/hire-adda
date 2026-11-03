/**
 * Frontend client for /api/v1/public/jobs.
 * Anonymous-allowed; the axios client passes auth cookies when present
 * so authenticated users get the same surface without the guest cap.
 */
import api from '@/lib/api';
import type { PublicJobCardData } from '@/components/job-search/PublicJobCard';
import type { ExternalJobInfo, HiringTeamMember } from '@/types/job';

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

export interface PublicJobSearchResult {
  items: PublicJobCardData[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    cap?: number;
    loginRequired?: boolean;
    /** What a signed-in visitor would find; `total` stops at the guest cap. */
    totalMatching?: number;
    /** Last page reachable by number (the search engine's result window). */
    maxPage?: number;
    /** Where the next page starts past that window (signed-in callers only). */
    nextCursor?: string | null;
    /** Set when a page beyond `maxPage` was asked for by number. */
    cursorRequired?: boolean;
  };
}

export interface PublicJobDetailResult {
  job: PublicJobCardData & {
    keyResponsibilities?: string;
    requirements?: string;
    benefits?: string;
    /** "Hiring team" (name + designation); null when hidden or confidential. */
    hiringTeam?: HiringTeamMember | null;
    /** Whether "Call HR / WhatsApp HR" is offered; the number needs a reveal. */
    directHrContact?: boolean;
    /** OPEN, or PAUSED for an external job that is out of search for now */
    status?: string;
    /** The state the job's city is in (for the JobPosting address) */
    region?: string | null;
    /** Every city the job names, a JobPosting address apiece (absent from older APIs) */
    places?: Array<{ city: string | null; state: string | null }>;
    industry?: string | null;
    numberOfOpenings?: number | null;
    educationRequired?: string | null;
    experienceLevel?: string | null;
    isRemote?: boolean;
    expiresAt?: string | null;
    applicationDeadline?: string | null;
    /** A job from another source: its attribution and the /go/job apply route */
    external?: ExternalJobInfo | null;
    company?: PublicJobCardData['company'] & {
      tagline?: string | null;
      industry?: string | null;
      companySize?: string | null;
      city?: string | null;
      headquarters?: string | null;
      website?: string | null;
    };
    screeningQuestions?: Array<{
      id: string;
      question: string;
      questionType: string;
      isRequired: boolean;
      options?: unknown;
      displayOrder: number;
    }>;
  };
  related: PublicJobCardData[];
}

/** One choice of an Industry filter: `value` is what is searched for, `count` how many hold it. */
export interface IndustryOption {
  value: string;
  label: string;
  count: number;
}

export const publicJobsService = {
  /** What the Industry filter offers: the values open jobs really hold. */
  async industries(): Promise<IndustryOption[]> {
    const { data } =
      await api.get<BackendEnvelope<{ items: IndustryOption[] }>>('/public/jobs/industries');
    return data?.data?.items ?? [];
  },

  async search(
    params: Record<string, string | number | boolean | undefined>,
  ): Promise<PublicJobSearchResult> {
    const cleaned: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '') cleaned[k] = v;
    }
    const { data } = await api.get<BackendEnvelope<PublicJobSearchResult>>('/public/jobs', {
      params: cleaned,
    });
    return data?.data ?? { items: [], pagination: { page: 1, limit: 20, total: 0 } };
  },

  /** A job page that has ended: its title and city (404 when it never had a page). */
  async ended(
    slug: string,
  ): Promise<{ title: string; location: string; companyName: string | null }> {
    const { data } = await api.get<
      BackendEnvelope<{ title: string; location: string; companyName: string | null }>
    >(`/public/jobs/${encodeURIComponent(slug)}/ended`);
    return data.data;
  },

  async detail(slug: string): Promise<PublicJobDetailResult> {
    const { data } = await api.get<BackendEnvelope<PublicJobDetailResult>>(
      `/public/jobs/${encodeURIComponent(slug)}`,
    );
    return data.data;
  },
};
