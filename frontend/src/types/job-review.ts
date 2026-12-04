/**
 * Jobs from companies that aren't verified wait for staff before going live
 * (backend services/job-review.service.ts, 10 Nov 2026). The staff queue:
 * GET /admin/jobs/review-queue.
 */
import type { ApplyMethod, JobReviewDecision, JobType, SalaryType, WorkMode } from './job';
import type { BenefitItem } from '@/lib/benefits-catalog';

export interface JobReviewQueueItem {
  reviewId: string;
  submittedAt: string;
  /** Days it stays live from the approval; null: as long as its paid time allows */
  liveDays: number | null;
  /** Days after the approval that applications close; null: when it expires */
  deadlineDays: number | null;
  /** The days its job credit pays for (null: no limit) */
  paidDays: number | null;
  /** A job credit was spent sending it (given back if it isn't approved) */
  creditSpent: boolean;
  /** Null: the system sent it (a scheduled job came due) */
  submittedBy: { id: string; name: string; email: string } | null;
  job: {
    id: string;
    title: string;
    slug: string | null;
    createdAt: string;
    location: string;
    additionalLocations: string[];
    type: JobType;
    workMode: WorkMode | null;
    department: string | null;
    industry: string | null;
    experienceMin: number;
    experienceMax: number | null;
    salaryMin: number | null;
    salaryMax: number | null;
    currency: string;
    salaryType: SalaryType | null;
    salaryDisclosed: boolean;
    numberOfOpenings: number | null;
    skillsRequired: string[];
    /** The description as plain text, cut short */
    descriptionPreview: string;
    /** The job fields and offer of 28 Nov 2026 (docs/benefits-and-job-fields) */
    role?: string | null;
    summary?: string | null;
    /** Its own list (an older job's perks and switches folded in) */
    benefitItems?: BenefitItem[];
    applyMethod: ApplyMethod;
    externalApplyUrl: string | null;
    isConfidential: boolean;
    clientCompanyName: string | null;
    publishedAt: string | null;
    /** It was live before (a closed or expired job reopened) */
    wasLive: boolean;
  };
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    logo: string | null;
    isVerified: boolean;
    accountType: 'COMPANY' | 'INDIVIDUAL' | null;
    hiringType: 'DIRECT' | 'CONSULTANCY' | null;
    integrityStatus: 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';
    website: string | null;
    userId: string | null;
    ownerEmail: string | null;
  };
  /** Earlier times it was sent, newest first, with what was decided */
  earlier: Array<{
    id: string;
    decision: JobReviewDecision | null;
    decidedAt: string | null;
    note: string | null;
    autoApproved: boolean;
    decidedBy: string | null;
  }>;
}

export interface JobReviewQueuePage {
  items: JobReviewQueueItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}
