/**
 * Frontend client for /api/v1/public/jobs.
 * Anonymous-allowed; the axios client passes auth cookies when present
 * so authenticated users get the same surface without the guest cap.
 */
import api from '@/lib/api';
import type { PublicJobCardData } from '@/components/job-search/PublicJobCard';
import type { ExternalJobInfo, HiringTeamMember } from '@/types/job';
import type { NamedCompany, PlaceSearchSummary, SearchCorrection } from '@/types/search';
import type { BenefitItem } from '@/lib/benefits-catalog';
import type { JobPageLandings } from '@/lib/job-landings';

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
  /** The words found nothing as typed: what was searched instead */
  search?: SearchCorrection;
  /** Titles that stand out among the results ("related searches") */
  related?: string[];
  /** The company the Company filter (`employer`) names; null when there's no such company */
  employer?: JobSearchCompanyRef | null;
  /** The listed company the words name, with its open jobs ("… has no open jobs right now") */
  namedCompany?: NamedCompany;
  /** Found nothing: how many jobs the words find alone, with no filter (search insights) */
  wordsAlone?: number;
  /** What the location box was read as, and its chips' counts (backend services/places) */
  places?: PlaceSearchSummary;
}

/** A company as the job search's Company filter names it */
export interface JobSearchCompanyRef {
  id: string;
  name: string;
  logo: string | null;
}

/** A company hiring on the job search: the Company filter's suggestions */
export interface JobSearchCompany extends JobSearchCompanyRef {
  /** Its open jobs */
  jobs: number;
}

export interface PublicJobDetailResult {
  job: PublicJobCardData & {
    keyResponsibilities?: string;
    requirements?: string;
    benefits?: string;
    // The job fields of 28 Nov 2026 (docs/benefits-and-job-fields)
    role?: string | null;
    summary?: string | null;
    keyTechnicalSkills?: string | null;
    preferredSkillsText?: string | null;
    /** What the job offers (lib/benefits-catalog.ts); null until it has a list */
    benefitItems?: BenefitItem[] | null;
    /** Its company's items it shows after its own (none: confidential or client job) */
    companyBenefitItems?: BenefitItem[];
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
    /** How many have applied, as a band's lower bound (0: fewer than 10); none for an external job */
    applicantsBand?: number | null;
    educationRequired?: string | null;
    experienceLevel?: string | null;
    isRemote?: boolean;
    expiresAt?: string | null;
    applicationDeadline?: string | null;
    // What the posting form asks, shown on the public page (12 Nov 2026)
    department?: string | null;
    roleCategory?: string | null;
    shiftType?: string | null;
    niceToHaveSkills?: string[];
    certificationsRequired?: string[];
    /** Bare names, or `{ language, proficiency }` from older postings */
    languagesRequired?: Array<string | { language: string; proficiency?: string | null }>;
    ugRequired?: string | null;
    pgRequired?: string | null;
    specificDegrees?: string[];
    degreeSpecializations?: string[];
    /** Years of passing it's open to (STAGE-FEATURES H3) */
    eligibleBatches?: number[];
    preferredEducationField?: string | null;
    jobPerks?: string[];
    interviewProcess?: string | null;
    noticePeriodPreference?: string[];
    diversityTags?: string[];
    tags?: string[];
    backgroundCheckRequired?: boolean | null;
    passportRequired?: boolean | null;
    drivingLicenseRequired?: string | null;
    bondDetails?: string | null;
    travelRequired?: boolean | null;
    relocationAssistance?: boolean | null;
    accommodationProvided?: boolean | null;
    ageMin?: number | null;
    ageMax?: number | null;
    genderPreference?: string | null;
    /** A walk-in: when and where (the contact stays off the public page) */
    isWalkIn?: boolean | null;
    walkInStartDate?: string | null;
    walkInEndDate?: string | null;
    walkInTime?: string | null;
    walkInVenue?: string | null;
    walkInInstructions?: string | null;
    /** A job from another source: its attribution and the /go/job apply route */
    external?: ExternalJobInfo | null;
    company?: PublicJobCardData['company'] & {
      tagline?: string | null;
      industry?: string | null;
      companySize?: string | null;
      city?: string | null;
      headquarters?: string | null;
      website?: string | null;
      /**
       * false: the company's page is hidden (its owner's choice in Settings →
       * Privacy, or a review): named, not linked
       */
      publicSearchable?: boolean;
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
  /**
   * The landing pages the job is on (5 Dec 2026; absent from older APIs): its
   * places', its title's roles there and across India, its company's job
   * pages. Only pages that list jobs and index themselves.
   */
  landings?: JobPageLandings;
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

  /**
   * Companies hiring on the job search, for its Company filter: by the words
   * of their name (two letters or more), else the most hiring.
   */
  async companies(q: string, limit = 8): Promise<JobSearchCompany[]> {
    const { data } = await api.get<BackendEnvelope<{ companies: JobSearchCompany[] }>>(
      '/public/jobs/companies',
      { params: { ...(q.trim() ? { q: q.trim() } : {}), limit } },
    );
    return data?.data?.companies ?? [];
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
