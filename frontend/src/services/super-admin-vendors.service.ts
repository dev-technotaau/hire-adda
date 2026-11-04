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
  /** Hires employers recorded through this vendor */
  placements: number;
  avgRating: number | null;
  reviewCount: number;
  hasActiveSub: boolean;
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
  leads: SaVendorLead[];
  reviews: SaVendorReview[];
  leadCounts: Record<VendorLeadStatus, number>;
  ratingStats: { avg: number | null; count: number };
  activeSubscription: {
    id: string;
    validUntil: string;
    plan: { name: string; code: string };
  } | null;
  /** Job-board employer contacts this vendor revealed (each spent 1 lead). */
  contactReveals: SaVendorContactReveal[];
  revealCount: number;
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

export interface SaVendorContactReveal {
  jobPostId: string | null;
  jobTitle: string | null;
  jobSlug: string | null;
  companyName: string | null;
  revealedAt: string;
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
    totalLeadReveals: number;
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
};

export default superAdminVendorsService;
