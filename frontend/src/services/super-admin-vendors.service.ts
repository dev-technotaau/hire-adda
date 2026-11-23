import api from '@/lib/api';
import type { VendorLeadStatus } from '@/services/vendor.service';

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

export interface SaVendorRow {
  id: string;
  slug: string;
  userId: string;
  businessName: string;
  contactEmail: string;
  contactPhone: string;
  logo: string | null;
  isVerified: boolean;
  /** The vendor's own visibility switch */
  isPublic: boolean;
  /** Hidden by Hire Adda staff (the vendor's switch can't undo it) */
  hiddenByAdminAt: string | null;
  hiddenByAdminReason: string | null;
  createdAt: string;
  services: string[];
  locations: string[];
  user: { email: string };
  leadCount: number;
  /** Employers this vendor company connected with (22 Nov 2026) */
  connectCount: number;
  /** Hires employers recorded through this vendor */
  placements: number;
  avgRating: number | null;
  reviewCount: number;
  hasActiveSub: boolean;
  /** Its company is verified: only then is it listed (22 Nov 2026) */
  companyVerified: boolean;
}

export interface SaVendorListResponse {
  items: SaVendorRow[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

export interface SaVendorLead {
  id: string;
  status: VendorLeadStatus;
  requirementText: string;
  contactEmail: string;
  contactPhone: string | null;
  responseText: string | null;
  respondedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  /** The employer's answer to "Did you hire through them?" */
  hireOutcome?: 'HIRED' | 'NOT_HIRED' | null;
  hireOutcomeAt?: string | null;
  /** The follow-up: when it is due, when it was last sent, how many times */
  followUpAt?: string | null;
  followUpSentAt?: string | null;
  followUpCount?: number;
  /** Staff removed the recorded hire */
  hireVoidedAt?: string | null;
  jobPost?: { id: string; title: string } | null;
  employer?: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
  } | null;
}

export interface SaVendorReview {
  id: string;
  rating: number;
  text: string | null;
  verified: boolean;
  createdAt: string;
  reviewer?: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
  } | null;
}

export interface SaVendorDetail {
  vendor: {
    id: string;
    userId: string;
    slug: string;
    businessName: string;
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
    isVerified: boolean;
    /** The vendor's own visibility switch */
    isPublic: boolean;
    /** Hidden by Hire Adda staff: when, by whom, and what the vendor is told */
    hiddenByAdminAt: string | null;
    hiddenByAdminBy: string | null;
    hiddenByAdminReason: string | null;
    createdAt: string;
    updatedAt: string;
    user: {
      id: string;
      email: string;
      firstName: string | null;
      lastName: string | null;
      avatar: string | null;
    };
  };
  /** Its company is verified: only then is it listed, matched or sent requests (22 Nov 2026) */
  companyVerified: boolean;
  leads: SaVendorLead[];
  reviews: SaVendorReview[];
  leadCounts: Record<VendorLeadStatus, number>;
  ratingStats: { avg: number | null; count: number };
  activeSubscription: {
    id: string;
    validUntil: string;
    plan: { name: string; code: string };
  } | null;
  /**
   * The employers this vendor company connected with, newest first (22 Nov
   * 2026: one employer connect each, from the marketplace or the job board).
   * Empty without `vendors.leads`.
   */
  connections: SaVendorConnection[];
  connectCount: number;
  /** Connections exist but are withheld (no `vendors.leads`): the count still shows */
  connectionsRedacted?: boolean;
  /** Its employer connects this cycle; null without the plan */
  connectUsage: SaConnectUsage | null;
  /** Where its accepted requests stand in the hire follow-up */
  followUps: SaFollowUpFunnel;
  savedCount: number;
  /** Hires employers recorded through this vendor (the follow-up's "yes"), not removed */
  placements: number;
  /** Every recorded hire, removed ones included (empty without `vendors.leads`) */
  hires: SaVendorHire[];
  /**
   * Set when leads/reviews EXIST but were withheld because the caller lacks
   * `vendors.leads` / `vendors.reviews.view`. Both arrays arrive empty in
   * that case, so without these an over-scoped page would read "No leads
   * received" — a factual claim about the business that happens to be false.
   */
  leadsRedacted?: boolean;
  reviewsRedacted?: boolean;
}

/** A hire an employer recorded through the vendor (its request answered "Yes, we hired"). */
export interface SaVendorHire {
  /** The request (VendorLead) id */
  id: string;
  /** When the vendor accepted */
  respondedAt: string | null;
  /** When the employer said it hired */
  hireOutcomeAt: string | null;
  /** How many times we asked before the answer */
  followUpCount: number;
  /** Removed by staff: when, by whom, why */
  hireVoidedAt: string | null;
  hireVoidedBy: string | null;
  hireVoidedByName: string | null;
  hireVoidReason: string | null;
  jobPost: { id: string; title: string; slug: string } | null;
  employer: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    companyProfile: { id: string; companyName: string } | null;
  };
}

export interface SaVendorConnection {
  companyId: string;
  companyName: string;
  companySlug: string | null;
  /** MARKETPLACE, JOB_BOARD, or BACKFILL (a job reveal before 22 Nov 2026) */
  source: string;
  connectedAt: string;
}

export interface SaTeamVendorAnalytics {
  teams: {
    totalCompanies: number;
    companiesWithMultiSeat: number;
    activeSeats: number;
    pendingInvites: number;
    topByConsumption: Array<{
      userId: string;
      email: string;
      name: string;
      consumed: number;
    }>;
  };
  vendors: {
    totalVendors: number;
    verifiedVendors: number;
    publicVendors: number;
    activeSubscriptions: number;
    avgRating: number | null;
    reviewCount: number;
    /** Employer connects platform-wide (22 Nov 2026) */
    totalEmployerConnects: number;
    /** Employer connects by where they came from (MARKETPLACE, JOB_BOARD, BACKFILL) */
    connectsBySource: Record<string, number>;
    /** The hire follow-up across every accepted request */
    followUps: SaFollowUpFunnel;
    /** Vendors Hire Adda staff hid from the directory */
    hiddenByAdmin: number;
    /** Hires employers recorded through vendors */
    totalPlacements: number;
    leadsByStatus: Record<string, number>;
    topByLeads: Array<{
      vendorProfileId: string;
      slug: string;
      businessName: string;
      isVerified: boolean;
      leadCount: number;
    }>;
    topByHires: Array<{
      vendorProfileId: string;
      slug: string;
      businessName: string;
      isVerified: boolean;
      hires: number;
    }>;
  };
}

// ── Vendor activity (22 Nov 2026) ─────────────────────────────────────

/**
 * Where an accepted request stands in the hire follow-up ("Did you hire
 * through them?"): backend services/vendor-follow-up.ts.
 */
export type SaFollowUpState =
  | 'NOT_ASKED'
  | 'WAITING'
  | 'NOT_YET'
  | 'NO_FINAL_ANSWER'
  | 'HIRED'
  | 'HIRE_REMOVED'
  | 'NOT_HIRED';

export interface SaFollowUpFunnel {
  /** Accepted requests: the ones the follow-up covers */
  accepted: number;
  /** How many are in each state (they add up to `accepted`) */
  counts: Record<SaFollowUpState, number>;
  /** Asked at least once, or answered before being asked */
  asked: number;
  /** A hired or not-hired answer (removed hires included) */
  answered: number;
  /** Counted hires out of hired-or-not answers; null before any */
  hireRate: number | null;
}

/** A vendor company's employer connects this cycle */
export interface SaConnectUsage {
  total: number;
  used: number;
  remaining: number;
}

/** Where a connection came from */
export type SaConnectSource = 'MARKETPLACE' | 'JOB_BOARD' | 'BACKFILL';

/** A hiring request an employer sent a vendor, as the activity page lists it */
export interface SaActivityRequest {
  id: string;
  status: VendorLeadStatus;
  requirementText: string;
  responseText: string | null;
  /** The reply-to details the employer typed into the request */
  contactEmail: string;
  contactPhone: string | null;
  createdAt: string;
  respondedAt: string | null;
  expiresAt: string | null;
  hireOutcome: 'HIRED' | 'NOT_HIRED' | null;
  hireOutcomeAt: string | null;
  hireVoidedAt: string | null;
  followUpAt: string | null;
  followUpSentAt: string | null;
  followUpCount: number;
  /** Null unless the request was accepted */
  followUp: SaFollowUpState | null;
  jobPost: { id: string; title: string; slug: string } | null;
  vendorProfile: { id: string; slug: string; businessName: string; isVerified: boolean };
  employer: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    companyProfile: { id: string; companyName: string; slug: string | null } | null;
  };
}

/** An employer a vendor connected with, as the activity page lists it */
export interface SaActivityConnect {
  id: string;
  source: SaConnectSource | string;
  createdAt: string;
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    isVerified: boolean;
    openToVendors: boolean;
    /** The employer's account (its page in Users) */
    userId: string | null;
  };
  vendorUser: {
    id: string;
    email: string;
    vendorProfile: { id: string; slug: string; businessName: string; isVerified: boolean } | null;
  };
  /** The team member who connected; null for a backfilled job-board reveal */
  actor: { id: string; email: string; name: string | null } | null;
}

export interface SaActivityPage<T> {
  items: T[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

export interface SaActivityRequestList extends SaActivityPage<SaActivityRequest> {
  /** Each status under the other filters */
  statusCounts: Record<string, number>;
}

export interface SaActivityConnectList extends SaActivityPage<SaActivityConnect> {
  /** Each source under the other filters */
  sourceCounts: Record<string, number>;
}

export interface SaActivityRequestFilters {
  q?: string;
  status?: VendorLeadStatus;
  followUp?: SaFollowUpState;
  vendorProfileId?: string;
  employerUserId?: string;
  companyId?: string;
  /** ISO timestamps */
  from?: string;
  to?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface SaActivityConnectFilters {
  q?: string;
  source?: SaConnectSource;
  vendorProfileId?: string;
  companyId?: string;
  from?: string;
  to?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

/** An employer's vendor activity (the Vendors tab of its page in Users) */
export interface SaEmployerVendorActivity {
  /** Null when the account has no company (yet) */
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    isVerified: boolean;
    openToVendors: boolean;
    userId: string | null;
    /** The account is a team member; this is their company's activity */
    viaTeam: boolean;
  } | null;
  requestsSent: {
    total: number;
    byStatus: Record<string, number>;
    /** The latest 20 */
    recent: SaActivityRequest[];
  } | null;
  /** Where the requests it sent stand in the hire follow-up */
  followUps: SaFollowUpFunnel | null;
  /** Vendors that connected with the company */
  connectedBy: { total: number; recent: SaActivityConnect[] } | null;
  /** The company runs a vendor profile too */
  asVendor: {
    id: string;
    slug: string;
    businessName: string;
    connectsMade: number;
    requestsReceived: number;
  } | null;
}

export const superAdminVendorsService = {
  async list(
    args: {
      query?: string;
      isVerified?: boolean;
      /** The vendor's own switch */
      isPublic?: boolean;
      /** Hidden by Hire Adda staff */
      hiddenByAdmin?: boolean;
      hasActiveSub?: boolean;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
      page?: number;
      limit?: number;
    } = {},
  ): Promise<SaVendorListResponse> {
    const { data } = await api.get<BackendEnvelope<SaVendorListResponse>>('/super-admin/vendors', {
      params: args,
    });
    return data.data;
  },

  async detail(id: string): Promise<SaVendorDetail> {
    const { data } = await api.get<BackendEnvelope<SaVendorDetail>>(
      `/super-admin/vendors/${encodeURIComponent(id)}`,
    );
    return data.data;
  },

  async setVerified(id: string, isVerified: boolean): Promise<SaVendorDetail['vendor']> {
    const { data } = await api.patch<BackendEnvelope<SaVendorDetail['vendor']>>(
      `/super-admin/vendors/${encodeURIComponent(id)}/verify`,
      { isVerified },
    );
    return data.data;
  },

  /**
   * Staff hide (isPublic false) or lift the staff hide (true). The vendor's own
   * switch is separate and stays as the vendor set it.
   */
  async setVisibility(
    id: string,
    isPublic: boolean,
    reason?: string,
  ): Promise<SaVendorDetail['vendor']> {
    const { data } = await api.patch<BackendEnvelope<SaVendorDetail['vendor']>>(
      `/super-admin/vendors/${encodeURIComponent(id)}/visibility`,
      { isPublic, reason },
    );
    return data.data;
  },

  /** Remove a fake or mistaken recorded hire; the vendor is told the reason. */
  async voidHire(leadId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/vendors/leads/${encodeURIComponent(leadId)}/void-hire`, {
      reason,
    });
  },

  /** Put back a recorded hire removed by mistake. */
  async restoreHire(leadId: string): Promise<void> {
    await api.post(`/super-admin/vendors/leads/${encodeURIComponent(leadId)}/restore-hire`);
  },

  async deleteReview(reviewId: string, reason?: string): Promise<void> {
    await api.delete(`/super-admin/vendors/reviews/${encodeURIComponent(reviewId)}`, {
      data: { reason },
    });
  },

  async analytics(): Promise<SaTeamVendorAnalytics> {
    const { data } = await api.get<BackendEnvelope<SaTeamVendorAnalytics>>(
      '/super-admin/vendors/analytics',
    );
    return data.data;
  },

  /** Every hiring request employers sent to vendors (needs `vendors.leads`) */
  async activityRequests(filters: SaActivityRequestFilters = {}): Promise<SaActivityRequestList> {
    const { data } = await api.get<BackendEnvelope<SaActivityRequestList>>(
      '/super-admin/vendors/activity/requests',
      { params: filters },
    );
    return data.data;
  },

  /** Every employer a vendor connected with (needs `vendors.leads`) */
  async activityConnects(filters: SaActivityConnectFilters = {}): Promise<SaActivityConnectList> {
    const { data } = await api.get<BackendEnvelope<SaActivityConnectList>>(
      '/super-admin/vendors/activity/connects',
      { params: filters },
    );
    return data.data;
  },

  /** An employer's requests to vendors and the vendors that connected with it */
  async employerActivity(userId: string): Promise<SaEmployerVendorActivity> {
    const { data } = await api.get<BackendEnvelope<SaEmployerVendorActivity>>(
      `/super-admin/vendors/employers/${encodeURIComponent(userId)}/activity`,
    );
    return data.data;
  },
};

export default superAdminVendorsService;
