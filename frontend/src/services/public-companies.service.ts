/**
 * Frontend client for /api/v1/public/companies.
 */
import api from '@/lib/api';
import type { PlaceSearchSummary, SearchCorrection } from '@/types/search';
import type { CompanyFit } from '@/types/match';
import type { TopJobProfile } from '@/types/review';
import type { IndustryOption } from './public-jobs.service';

export interface PublicCompanyCardData {
  id: string;
  slug: string | null;
  companyName: string;
  tagline?: string | null;
  logo?: string | null;
  industry?: string | null;
  companySize?: string | null;
  city?: string | null;
  state?: string | null;
  headquarters?: string | null;
  isVerified?: boolean | null;
  companyType?: string | null;
  openJobsCount?: number;
  /** Optional — backend attaches when an aggregate row exists. */
  averageRating?: number;
  /** Optional — backend attaches when an aggregate row exists. */
  totalReviews?: number;
  /** A search result's matches (name, tagline, industry, a passage of the description) */
  _highlight?: Record<string, string[] | undefined>;
  /** A signed-in candidate's "Best fit for you": how its open jobs fit them */
  fit?: CompanyFit;
}

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

export interface PublicCompanySearchResult {
  items: PublicCompanyCardData[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    cap?: number;
    loginRequired?: boolean;
    /** What a signed-in visitor would find; `total` stops at the guest cap. */
    totalMatching?: number;
  };
  /** The words found nothing as typed: what was searched instead */
  search?: SearchCorrection;
  /** Found nothing: how many companies the words find alone, with no filter (search insights) */
  wordsAlone?: number;
  /** What the location box was read as (backend services/places) */
  places?: PlaceSearchSummary;
}

export interface PublicCompanyDetailResult {
  /** A company merged into another: its page moved there for good. */
  redirectTo?: { slug: string };
  /** A profile the external jobs engine created; its employer hasn't joined. */
  unclaimed?: boolean;
  /** Kept out of search engines (an unclaimed profile not yet indexed). */
  noindex?: boolean;
  /** False on an unclaimed profile while its reviews are switched off. */
  reviewsOpen?: boolean;
  /** The company can be claimed: unclaimed, or registered but not verified. */
  claimable?: boolean;
  /**
   * Its Vimeo video's picture, which search engines need to list the video
   * (4 Dec 2026). Null without one, until Vimeo answers, and from an API from before.
   */
  videoPicture?: string | null;
  company: PublicCompanyCardData & {
    description?: string | null;
    website?: string | null;
    foundedYear?: number | null;
    locations?: string[];
    benefits?: string[];
    coreValues?: string[];
    techStack?: string[];
    productsServices?: string[];
    specialties?: string[];
    /** [{ title, issuingOrg (older rows: issuer), year, description }] */
    awardsRecognitions?: unknown;
    leadershipTeam?: unknown;
    employeeTestimonials?: unknown;
    officePhotos?: unknown;
    socialLinks?: unknown;
    coverImage?: string | null;
    /** The cover is a pattern drawn for a company without one: decoration, so alt="" (4 Dec 2026) */
    coverDrawn?: boolean;
    /** When its page was made: its video's upload date for search engines */
    createdAt?: string;
    companyVideoUrl?: string | null;
    missionStatement?: string | null;
    visionStatement?: string | null;
    /** "Why work with us" editorial pitch — drives a dedicated tab. */
    whyWorkForUs?: string | null;
    companyCulture?: string | null;
    diversityStatement?: string | null;
    csrInitiatives?: string | null;
    interviewProcess?: string | null;
    workplacePolicies?: unknown;
    structuredPerks?: unknown;
    /** What the company offers, from the catalogue (28 Nov 2026, lib/benefits-catalog.ts) */
    benefitItems?: unknown;
    fundingStage?: string | null;
    /** A display string, e.g. "₹200 Cr" */
    totalFundingRaised?: string | null;
    investors?: string[];
    annualRevenueRange?: string | null;
    /** An individual recruiter's account has no funding or revenue to show */
    accountType?: 'COMPANY' | 'INDIVIDUAL' | null;
    // Shown on the page since 12 Nov 2026 (it received them all along)
    /** CONSULTANCY: a staffing agency hiring for its clients */
    hiringType?: 'DIRECT' | 'CONSULTANCY' | null;
    subIndustry?: string | null;
    /** An approximate head count, beside the size band */
    employeeCount?: number | null;
    numberOfOffices?: number | null;
    careersPageUrl?: string | null;
    blogUrl?: string | null;
    parentCompany?: string | null;
    stockTicker?: string | null;
    employeeResourceGroups?: string[];
  };
  jobs: Array<{
    id: string;
    slug: string | null;
    title: string;
    location: string;
    workMode?: string | null;
    experienceMin?: number;
    experienceMax?: number | null;
    type?: string | null;
    salaryMin?: number | string | null;
    salaryMax?: number | string | null;
    salaryDisclosed?: boolean;
    salaryNotDisclosed?: boolean;
    currency?: string | null;
    createdAt: string;
    isFeatured?: boolean | null;
    isPremium?: boolean | null;
    urgencyLevel?: string | null;
    applyMethod?: string | null;
    publishedAt?: string | null;
    /** EXTERNAL: a job from another source, applied to on the employer's site */
    origin?: 'NATIVE' | 'EXTERNAL' | null;
    sourceLabel?: string | null;
    postedAt?: string | null;
    experienceKnown?: boolean;
    jobTypeKnown?: boolean;
  }>;
  openJobsCount: number;
  /** Shared by every viewer; who follows comes from /follow-status */
  followersCount?: number;
  /** The review aggregate (0 while reviews are closed) */
  averageRating?: number;
  totalReviews?: number;
  topJobProfiles?: TopJobProfile[];
}

/**
 * The employer's own company page as candidates see it (Company profile →
 * Preview as candidate; backend public-companies.service getCompanyPreview):
 * the public page's data, plus whether candidates can open the page now.
 */
export type CompanyPreviewResult = PublicCompanyDetailResult & {
  preview: {
    slug: string | null;
    /** Candidates can open the page */
    visible: boolean;
    /** Why they can't: the "Show company profile" setting, or a review holds the company */
    hiddenReason: 'SETTING' | 'REVIEW' | null;
  };
};

export const publicCompaniesService = {
  /** What the Industry filter offers: the values listed companies really hold. */
  async industries(): Promise<IndustryOption[]> {
    const { data } = await api.get<BackendEnvelope<{ items: IndustryOption[] }>>(
      '/public/companies/industries',
    );
    return data?.data?.items ?? [];
  },

  async search(
    params: Record<string, string | number | boolean | undefined>,
  ): Promise<PublicCompanySearchResult> {
    const cleaned: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '') cleaned[k] = v;
    }
    const { data } = await api.get<BackendEnvelope<PublicCompanySearchResult>>(
      '/public/companies',
      { params: cleaned },
    );
    return data?.data ?? { items: [], pagination: { page: 1, limit: 20, total: 0 } };
  },

  async detail(slug: string): Promise<PublicCompanyDetailResult> {
    const { data } = await api.get<BackendEnvelope<PublicCompanyDetailResult>>(
      `/public/companies/${encodeURIComponent(slug)}`,
    );
    return data.data;
  },

  async companyJobs(slug: string, params: CompanyJobsParams = {}): Promise<CompanyJobsResult> {
    const cleaned: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '') cleaned[k] = v;
    }
    const { data } = await api.get<BackendEnvelope<CompanyJobsResult>>(
      `/public/companies/${encodeURIComponent(slug)}/jobs`,
      { params: cleaned },
    );
    return (
      data?.data ?? {
        items: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
        facets: {
          jobType: [],
          workMode: [],
          location: [],
          experienceLevel: [],
          department: [],
        },
      }
    );
  },
};

export interface CompanyJobsParams {
  jobType?: string;
  workMode?: string;
  location?: string;
  experienceLevel?: string;
  department?: string;
  page?: number;
  limit?: number;
}

export interface CompanyJobsFacetBucket {
  /** What the pill sends: a code, a place's id (Location), or a name */
  value: string;
  count: number;
  /** What the pill says, when not the value: a place's name ("Bengaluru") */
  label?: string;
}

export interface CompanyJobsResult {
  items: PublicCompanyDetailResult['jobs'];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  facets: {
    jobType: CompanyJobsFacetBucket[];
    workMode: CompanyJobsFacetBucket[];
    location: CompanyJobsFacetBucket[];
    experienceLevel: CompanyJobsFacetBucket[];
    department: CompanyJobsFacetBucket[];
  };
}
