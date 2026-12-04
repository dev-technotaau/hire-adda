import api from '@/lib/api';
import type { PlaceSearchSummary } from '@/types/search';

export type VendorLeadStatus = 'PENDING' | 'RESPONDED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';

export interface VendorProfile {
  id: string;
  userId: string;
  businessName: string;
  slug: string;
  description: string | null;
  logo: string | null;
  website: string | null;
  contactEmail: string;
  contactPhone: string;
  services: string[];
  industries: string[];
  locations: string[];
  yearsInBusiness: number | null;
  teamSize: number | null;
  /** The vendor's own choice to be listed */
  isPublic: boolean;
  isVerified: boolean;
  /** Hidden from the directory by Hire Adda staff (the vendor's switch can't undo it) */
  hiddenByAdminAt?: string | null;
  hiddenByAdminReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The employer's answer to "Did you hire through them?"; HIRED is a placement. */
export type VendorHireOutcome = 'HIRED' | 'NOT_HIRED';

/** What the employer can answer; "not yet" asks again a month later. */
export type VendorHireAnswer = VendorHireOutcome | 'NOT_YET';

export interface VendorPublicCard extends Pick<
  VendorProfile,
  | 'id'
  | 'slug'
  | 'businessName'
  | 'description'
  | 'logo'
  | 'website'
  | 'services'
  | 'industries'
  | 'locations'
  | 'yearsInBusiness'
  | 'teamSize'
  | 'isVerified'
> {
  avgRating: number | null;
  reviewCount: number;
  /** Hires employers recorded through this vendor */
  placements: number;
}

export interface VendorReview {
  id: string;
  vendorProfileId: string;
  reviewerId: string;
  rating: number;
  text: string | null;
  verified: boolean;
  /** The reviewer recorded a hire through this vendor */
  hired?: boolean;
  createdAt: string;
  updatedAt: string;
  reviewer?: {
    firstName: string | null;
    lastName: string | null;
    avatar: string | null;
  } | null;
}

export interface VendorLead {
  id: string;
  vendorProfileId: string;
  jobPostId: string | null;
  employerId: string;
  requirementText: string;
  contactEmail: string;
  contactPhone: string | null;
  status: VendorLeadStatus;
  responseText: string | null;
  respondedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  /** The employer said whether it hired through the vendor (HIRED: a placement) */
  hireOutcome?: VendorHireOutcome | null;
  hireOutcomeAt?: string | null;
  /** Hire Adda removed the recorded hire: it doesn't count */
  hireVoidedAt?: string | null;
  jobPost?: { id: string; title: string; location: string | null } | null;
  employer?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
  } | null;
}

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

/** A hiring request THIS employer sent to a vendor, with the vendor's reply. */
export interface SentVendorLead {
  id: string;
  status: VendorLeadStatus;
  requirementText: string;
  contactEmail: string;
  contactPhone: string | null;
  responseText: string | null;
  respondedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  /** Answer to "Did you hire through them?" (asked a month after they accept) */
  hireOutcome: VendorHireOutcome | null;
  hireOutcomeAt: string | null;
  /** When we asked, and when we will ask again after a "not yet" */
  followUpSentAt: string | null;
  followUpAt: string | null;
  /** Hire Adda removed the recorded hire (fake or mistaken), and why; the answer is locked */
  hireVoidedAt: string | null;
  hireVoidReason: string | null;
  /** The employer has reviewed this vendor */
  reviewed: boolean;
  jobPost?: { id: string; title: string; slug: string } | null;
  vendorProfile?: {
    id: string;
    slug: string;
    businessName: string;
    logo: string | null;
    isVerified: boolean;
  } | null;
}

/** After an answer: the request, and (after a hire) the vendor to review. */
export interface HireOutcomeResult {
  lead: { id: string; hireOutcome: VendorHireOutcome | null; followUpAt: string | null };
  review: { slug: string; businessName: string; reviewed: boolean } | null;
}

/** The poster's contact panel — only present on REVEALED job-board rows. */
export interface VendorJobContact {
  contactEmail: string | null;
  contactPhone: string | null;
  contactPersonName: string | null;
  contactPersonDesignation: string | null;
}

/**
 * A job posting on the vendor job board — another employer's OPEN job.
 * The poster's contact panel is hidden until revealed (`contactRevealed`
 * + `contact`); `saved` marks a bookmark. Only served to employers with
 * `feature.vendor_leads` (VENDOR_CONNECT plan).
 */
export interface VendorBoardJob {
  id: string;
  slug: string;
  title: string;
  description: string;
  type: string;
  workMode: string | null;
  shiftType: string | null;
  industry: string | null;
  department: string | null;
  location: string;
  additionalLocations: string[];
  isRemote: boolean;
  salaryMin: string | number | null;
  salaryMax: string | number | null;
  currency: string;
  salaryType: string | null;
  salaryDisclosed: boolean;
  experienceMin: number;
  experienceMax: number | null;
  experienceLevel: string | null;
  skillsRequired: string[];
  numberOfOpenings: number | null;
  urgencyLevel: string | null;
  isFeatured: boolean;
  isWalkIn: boolean;
  applicationDeadline: string | null;
  expiresAt: string | null;
  /** When the job went live; shown as its "Posted" date. */
  publishedAt?: string | null;
  createdAt: string;
  /**
   * True once this vendor company has connected with the posting's employer
   * (an employer connect, from any of its postings or the marketplace)
   */
  contactRevealed: boolean;
  /** True if this vendor has bookmarked the posting. */
  saved: boolean;
  /**
   * The employer has an email or phone to unlock (22 Nov 2026). Missing from
   * an older API: treated as yes (connecting then says so, without charging).
   */
  hasContact?: boolean;
  /** Poster contact details — non-null only when `contactRevealed`. */
  contact: VendorJobContact | null;
  company: {
    id: string;
    slug: string | null;
    companyName: string;
    logo: string | null;
    industry: string | null;
    companyType: string | null;
    companySize: string | null;
    isVerified: boolean;
    city: string | null;
    state: string | null;
  };
}

export interface VendorJobBoardFilters {
  keyword?: string;
  location?: string;
  industry?: string;
  type?: string;
  workMode?: string;
  experienceLevel?: string;
  salaryMin?: number;
  urgentOnly?: boolean;
  walkInOnly?: boolean;
  engagement?: 'all' | 'new' | 'contacted' | 'saved';
  sortBy?: 'relevance' | 'newest' | 'salary';
  page?: number;
  limit?: number;
}

/**
 * Connecting with an employer (22 Nov 2026): its contact, unlocked for good
 * for one employer connect. The job board's reveal connects with the posting's
 * employer and returns the same.
 */
export interface VendorRevealResult extends VendorJobContact {
  companyId: string;
  companyName: string;
  /** Connected before: no connect used */
  cached: boolean;
  /** Employer connects left after this (null for Hire Adda staff) */
  remaining: number | null;
}

/** An employer in the Vendor Connect employer marketplace (22 Nov 2026) */
export interface MarketplaceEmployer {
  id: string;
  slug: string | null;
  companyName: string;
  logo: string | null;
  tagline: string | null;
  /** A one-line "about": the tagline, else the description's start */
  about: string | null;
  industry: string | null;
  companyType: string | null;
  companySize: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  foundedYear: number | null;
  isVerified: boolean;
  /** Its public company page can be opened */
  publicPage: boolean;
  /** Open postings on the job board now */
  openJobs: number;
  /** It has an email or phone to unlock */
  hasContact: boolean;
  /** This vendor company has unlocked it */
  connected: boolean;
  connectedAt: string | null;
  /** Its contact: only once connected */
  contact: VendorJobContact | null;
  createdAt: string;
}

export type MarketplaceEngagement = 'all' | 'new' | 'connected';
export type MarketplaceSort = 'relevance' | 'newest' | 'name';

export interface EmployerMarketplaceFilters {
  q?: string;
  industry?: string;
  location?: string;
  companySize?: string;
  verifiedOnly?: boolean;
  hiringOnly?: boolean;
  engagement?: MarketplaceEngagement;
  sortBy?: MarketplaceSort;
  page?: number;
  limit?: number;
}

export interface UpsertVendorInput {
  businessName: string;
  description?: string;
  logo?: string;
  website?: string;
  contactEmail: string;
  contactPhone: string;
  services?: string[];
  industries?: string[];
  locations?: string[];
  yearsInBusiness?: number;
  teamSize?: number;
}

/**
 * Whether the company may have a vendor profile (22 Nov 2026): only a
 * verified one, as the profile is listed publicly. Creating one, or switching
 * it on, is refused otherwise (403 COMPANY_NOT_VERIFIED).
 */
export interface VendorEligibility {
  /** The company profile exists (it has to be set up before it can be verified) */
  hasCompany: boolean;
  companyVerified: boolean;
  /** The vendor pages show "verify your company first" (false for Hire Adda staff) */
  verificationRequired: boolean;
}

export const vendorService = {
  // Owner
  async getMyProfile(): Promise<VendorProfile | null> {
    const { data } = await api.get<BackendEnvelope<VendorProfile | null>>('/vendor/me');
    return data.data;
  },
  async getEligibility(): Promise<VendorEligibility> {
    const { data } = await api.get<BackendEnvelope<VendorEligibility>>('/vendor/me/eligibility');
    return data.data;
  },
  async upsertMyProfile(input: UpsertVendorInput): Promise<VendorProfile> {
    const { data } = await api.put<BackendEnvelope<VendorProfile>>('/vendor/me', input);
    return data.data;
  },
  async setVisibility(isPublic: boolean): Promise<VendorProfile> {
    const { data } = await api.patch<BackendEnvelope<VendorProfile>>('/vendor/me/visibility', {
      isPublic,
    });
    return data.data;
  },

  async uploadLogo(file: File): Promise<{ logo: string }> {
    const form = new FormData();
    form.append('logo', file);
    const { data } = await api.post<BackendEnvelope<{ logo: string }>>('/vendor/me/logo', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data.data;
  },

  // Leads (vendor inbox)
  async listMyLeads(
    args: {
      status?: VendorLeadStatus;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<{
    items: VendorLead[];
    /** Hires employers recorded through this vendor, all time */
    placements: number;
    pagination: { total: number; page: number; limit: number; pages: number };
  }> {
    const { data } = await api.get<
      BackendEnvelope<{
        items: VendorLead[];
        placements: number;
        pagination: { total: number; page: number; limit: number; pages: number };
      }>
    >('/vendor/me/leads', { params: args });
    return data.data;
  },
  async respondToLead(input: {
    leadId: string;
    status: 'RESPONDED' | 'ACCEPTED' | 'DECLINED';
    responseText?: string;
  }): Promise<VendorLead> {
    const { data } = await api.patch<BackendEnvelope<VendorLead>>(
      `/vendor/me/leads/${encodeURIComponent(input.leadId)}`,
      { status: input.status, responseText: input.responseText },
    );
    return data.data;
  },

  // Employer-side: requests this employer sent to vendors + their responses
  async listSentLeads(
    args: { status?: VendorLeadStatus; page?: number; limit?: number } = {},
  ): Promise<{
    items: SentVendorLead[];
    counts: Record<string, number>;
    pagination: { total: number; page: number; limit: number; pages: number };
  }> {
    const { data } = await api.get<
      BackendEnvelope<{
        items: SentVendorLead[];
        counts: Record<string, number>;
        pagination: { total: number; page: number; limit: number; pages: number };
      }>
    >('/vendors/me/sent-leads', { params: args });
    return data.data;
  },

  /** "Did you hire through them?" for an accepted request. */
  async recordHireOutcome(leadId: string, answer: VendorHireAnswer): Promise<HireOutcomeResult> {
    const { data } = await api.post<BackendEnvelope<HireOutcomeResult>>(
      `/vendors/me/sent-leads/${encodeURIComponent(leadId)}/outcome`,
      { answer },
    );
    return data.data;
  },

  // Vendor job board — other employers' postings (contacts revealed on demand)
  async listJobBoard(args: VendorJobBoardFilters = {}): Promise<{
    items: VendorBoardJob[];
    pagination: { total: number; page: number; limit: number; pages: number };
    /** What the location box was read as (with a location) */
    places?: PlaceSearchSummary;
  }> {
    const { data } = await api.get<
      BackendEnvelope<{
        items: VendorBoardJob[];
        pagination: { total: number; page: number; limit: number; pages: number };
        places?: PlaceSearchSummary;
      }>
    >('/vendor/jobs', { params: args });
    return data.data;
  },

  /** Reveal a posting employer's contact details — consumes 1 lead. */
  async revealJobContact(jobId: string): Promise<VendorRevealResult> {
    const { data } = await api.post<BackendEnvelope<VendorRevealResult>>(
      `/vendor/jobs/${encodeURIComponent(jobId)}/reveal`,
    );
    return data.data;
  },

  // Employer marketplace (22 Nov 2026)
  async listEmployers(filters: EmployerMarketplaceFilters = {}): Promise<{
    items: MarketplaceEmployer[];
    pagination: { total: number; page: number; limit: number; pages: number };
    /** What the location box was read as (with a location) */
    places?: PlaceSearchSummary;
  }> {
    const params: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '' && value !== false) params[key] = value;
    }
    const { data } = await api.get<
      BackendEnvelope<{
        items: MarketplaceEmployer[];
        pagination: { total: number; page: number; limit: number; pages: number };
        places?: PlaceSearchSummary;
      }>
    >('/vendor/employers', { params });
    return data.data;
  },
  /** Unlock an employer's contact for one employer connect (free when already connected) */
  async connectEmployer(companyId: string): Promise<VendorRevealResult> {
    const { data } = await api.post<BackendEnvelope<VendorRevealResult>>(
      `/vendor/employers/${encodeURIComponent(companyId)}/connect`,
    );
    return data.data;
  },

  /** Bookmark a posting to pitch later (free). */
  async saveBoardJob(jobId: string): Promise<{ saved: true }> {
    const { data } = await api.post<BackendEnvelope<{ saved: true }>>(
      `/vendor/jobs/${encodeURIComponent(jobId)}/save`,
    );
    return data.data;
  },

  /** Remove a job-board bookmark. */
  async unsaveBoardJob(jobId: string): Promise<{ saved: false }> {
    const { data } = await api.delete<BackendEnvelope<{ saved: false }>>(
      `/vendor/jobs/${encodeURIComponent(jobId)}/save`,
    );
    return data.data;
  },

  // Public directory
  async listPublic(
    args: {
      service?: string;
      location?: string;
      industry?: string;
      q?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<{
    items: VendorPublicCard[];
    pagination: { total: number; page: number; limit: number; pages: number };
    /** What the location box was read as (with a location) */
    places?: PlaceSearchSummary;
  }> {
    const { data } = await api.get<
      BackendEnvelope<{
        items: VendorPublicCard[];
        pagination: { total: number; page: number; limit: number; pages: number };
        places?: PlaceSearchSummary;
      }>
    >('/vendors', { params: args });
    return data.data;
  },
  async getPublicBySlug(
    slug: string,
  ): Promise<VendorPublicCard & { contactEmail: string; contactPhone: string }> {
    const { data } = await api.get<
      BackendEnvelope<VendorPublicCard & { contactEmail: string; contactPhone: string }>
    >(`/vendors/${encodeURIComponent(slug)}`);
    return data.data;
  },
  async listReviews(
    slug: string,
    page = 1,
    limit = 20,
  ): Promise<{
    items: VendorReview[];
    pagination: { total: number; page: number; limit: number; pages: number };
    avgRating: number | null;
    reviewCount: number;
  }> {
    const { data } = await api.get<
      BackendEnvelope<{
        items: VendorReview[];
        pagination: { total: number; page: number; limit: number; pages: number };
        avgRating: number | null;
        reviewCount: number;
      }>
    >(`/vendors/${encodeURIComponent(slug)}/reviews`, { params: { page, limit } });
    return data.data;
  },

  async upsertReview(input: {
    slug: string;
    rating: number;
    text?: string;
  }): Promise<VendorReview> {
    const { data } = await api.post<BackendEnvelope<VendorReview>>(
      `/vendors/${encodeURIComponent(input.slug)}/reviews`,
      { rating: input.rating, text: input.text },
    );
    return data.data;
  },

  async sendLead(input: {
    slug: string;
    requirementText: string;
    contactEmail: string;
    contactPhone?: string;
    jobPostId?: string;
  }): Promise<VendorLead> {
    const { data } = await api.post<BackendEnvelope<VendorLead>>(
      `/vendors/${encodeURIComponent(input.slug)}/leads`,
      input,
    );
    return data.data;
  },

  async matchAndSendLead(input: {
    requirementText: string;
    contactEmail: string;
    contactPhone?: string;
    jobPostId?: string;
    services?: string[];
    industries?: string[];
    locations?: string[];
    limit?: number;
    vendorIds?: string[];
  }): Promise<{
    matched: number;
    vendors: Array<{ id: string; slug: string; businessName: string; score: number }>;
  }> {
    const { data } = await api.post<
      BackendEnvelope<{
        matched: number;
        vendors: Array<{ id: string; slug: string; businessName: string; score: number }>;
      }>
    >('/vendors/match-and-send', input);
    return data.data;
  },

  async previewMatches(input: {
    services?: string[];
    industries?: string[];
    locations?: string[];
    limit?: number;
  }): Promise<{ matches: VendorMatchPreview[] }> {
    const { data } = await api.post<BackendEnvelope<{ matches: VendorMatchPreview[] }>>(
      '/vendors/match-preview',
      input,
    );
    return data.data;
  },
};

export interface VendorMatchPreview {
  id: string;
  slug: string;
  businessName: string;
  logo: string | null;
  description: string | null;
  services: string[];
  locations: string[];
  industries: string[];
  isVerified: boolean;
  yearsInBusiness: number | null;
  teamSize: number | null;
  /** How well it fits: services × 3, places × 2 (all-India × 1), industries × 1 */
  score: number;
  /** The requested services, places and industries it covers */
  matched: { services: string[]; locations: string[]; industries: string[] };
  /** Hires employers recorded through it */
  placements: number;
}

export default vendorService;
