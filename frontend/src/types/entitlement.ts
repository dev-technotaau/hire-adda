export type EntitlementStatus = 'ACTIVE' | 'EXHAUSTED' | 'EXPIRED' | 'CANCELLED' | 'ON_HOLD';

export type EntitlementSource =
  | 'PLAN'
  | 'BONUS'
  | 'MANUAL'
  | 'REFUND_CREDIT'
  | 'COUPON'
  | 'MIGRATION';

export type ResourceUnit =
  | 'JOB_POST'
  | 'JOB_DAYS_LIVE'
  | 'APPLICATIONS'
  | 'CV_UNLOCK'
  | 'SEARCH_RESULT'
  | 'MATCHED_PROFILE_EMAIL'
  | 'FEATURE_FLAG'
  | 'SEAT'
  | 'BOOST_DAYS'
  | 'VENDOR_LEAD'
  | 'CUSTOM';

export type PlanFeatureKind = 'COUNTABLE' | 'BOOLEAN' | 'ENUM' | 'TEXT';

export interface ResolvedFeature {
  key: string;
  label: string;
  kind: PlanFeatureKind;
  included: boolean;
  countableLimit: number | null;
  enumValue: string | null;
  textValue: string | null;
}

export interface ResolvedResource {
  unit: ResourceUnit;
  allocated: number;
  consumed: number;
  carriedForward: number;
  remaining: number;
  totalAllocated: number;
  totalConsumed: number;
  totalRemaining: number;
  /** ISO timestamp of the last consume/release on this resource. */
  lastConsumedAt: string | null;
}

export interface ResolvedEntitlement {
  id: string;
  planId: string;
  planCode: string;
  planName: string;
  /** Plan family (JOB_POST / CV_DATABASE / ...). Optional: snapshots
   *  cached before this field shipped lack it for up to 60s. */
  planCategory?: string;
  /** Base price of the granting plan — 0 = free tier. Same caveat. */
  planPricePaise?: number;
  /** What its order cost; null when no order bought it. Same caveat. */
  paidPaise?: number | null;
  /** The longer option it was bought for; null for the plan's own length. Same caveat. */
  termMonths?: number | null;
  source: EntitlementSource;
  validFrom: string;
  validUntil: string;
  autoRenew: boolean;
  gracePeriodUntil: string | null;
  cancelledAt: string | null;
  status: EntitlementStatus;
  features: ResolvedFeature[];
  resources: ResolvedResource[];
  /** Free-form metadata persisted on the Entitlement row. */
  metadata: Record<string, unknown> | null;
}

export interface EntitlementSnapshot {
  entitlements: ResolvedEntitlement[];
  features: Record<string, boolean>;
  resources: Partial<Record<ResourceUnit, ResolvedResource>>;
  nextExpiryAt: string | null;
  hasAnyActive: boolean;
}

/** Common feature keys — typed for autocomplete in PlanGate `require={...}`. */
export const FEATURE_KEYS = {
  // Employer
  JOB_POST: 'feature.job_post',
  CV_DB_ACCESS: 'feature.cv_db_access',
  CV_UNLOCK: 'feature.cv_unlock',
  ADVANCED_FILTERS: 'feature.advanced_filters',
  CONTACT_DETAILS: 'feature.contact_details',
  BULK_DOWNLOAD: 'feature.bulk_download',
  MULTI_SEAT: 'feature.multi_seat',
  /** Webhooks & API keys (backend services/webhooks/plan.ts) */
  WEBHOOKS_API: 'feature.webhooks_api',
  TOP_LISTING_BOOST: 'feature.top_listing_boost',
  TOP_SEARCH_VISIBILITY: 'feature.top_search_visibility',
  UNLIMITED_APPLICATIONS: 'feature.unlimited_applications',
  URGENT_HIRING_BADGE: 'feature.urgent_hiring_badge',
  // Vendor
  VENDOR_LEADS: 'feature.vendor_leads',
  VENDOR_LISTING: 'feature.vendor_listing',
  VENDOR_PRIORITY_LEADS: 'feature.vendor_priority_leads',
  // Assisted hiring
  ASSISTED_HIRING: 'feature.assisted_hiring',
  // Candidate
  CANDIDATE_AI_RESUME_PREMIUM: 'feature.candidate_ai_resume_premium',
  CANDIDATE_VERIFIED_BADGE: 'feature.candidate_verified_badge',
  CANDIDATE_PROFILE_BOOST: 'feature.candidate_profile_boost',
  CANDIDATE_TOP_VISIBILITY: 'feature.candidate_top_visibility',
  RECRUITER_CONTACT: 'feature.recruiter_contact',
  DIRECT_HR_CONTACT: 'feature.direct_hr_contact',
  /** The match coach on a job's page */
  CANDIDATE_MATCH_COACH: 'feature.candidate_match_coach',
  /** Jobs one profile step from a good match */
  CANDIDATE_ONE_STEP_JOBS: 'feature.candidate_one_step_jobs',
  /** Skill gaps for the target role */
  CANDIDATE_SKILL_GAPS: 'feature.candidate_skill_gaps',
  /** Strong matches sent at once */
  CANDIDATE_PRIORITY_ALERTS: 'feature.candidate_priority_alerts',
  /** Their priorities in every list */
  CANDIDATE_SMART_RANKING: 'feature.candidate_smart_ranking',
  /** The job search's match filters */
  CANDIDATE_SEARCH_FILTERS: 'feature.candidate_search_filters',
  /** Where they stand among a job's applicants */
  CANDIDATE_APPLICANT_STANDING: 'feature.candidate_applicant_standing',
  // The career-stage groups (27 Nov 2026; backend config/stage-features.ts)
  CANDIDATE_FRESHER_TOOLKIT: 'feature.candidate_fresher_toolkit',
  CANDIDATE_CAREER_TOOLKIT: 'feature.candidate_career_toolkit',
  CANDIDATE_STAGE_ALERTS: 'feature.candidate_stage_alerts',
  CANDIDATE_PAY_INSIGHTS: 'feature.candidate_pay_insights',
  CANDIDATE_ANONYMOUS_PROFILE: 'feature.candidate_anonymous_profile',
  // The employer plans' matching (20 Nov 2026; backend matching/engine.ts EMPLOYER_MATCHING)
  /** Each applicant checked against the job, with a verdict */
  APPLICANT_BREAKDOWN: 'feature.applicant_breakdown',
  /** What limits a job and the changes that reach more people */
  JOB_COACH: 'feature.job_coach',
  /** A job's hiring priorities in its lists */
  HIRING_PRIORITIES: 'feature.hiring_priorities',
  /** People one change to the job from a good match */
  CLOSE_FITS: 'feature.close_fits',
  /** Strong matches told at once */
  STRONG_MATCH_ALERTS: 'feature.strong_match_alerts',
  /** How a job compares with similar ones */
  JOB_BENCHMARK: 'feature.job_benchmark',
  /** Saved CV searches' alerts with strong fits */
  FIT_SEARCH_ALERTS: 'feature.fit_search_alerts',
  /** The CV search ranked by fit to the company's jobs */
  CV_FIT_RANKING: 'feature.cv_fit_ranking',
  // Cross-cutting
  WHATSAPP_PRIORITY: 'feature.whatsapp_priority',
  PRIORITY_SUPPORT: 'feature.priority_support',
} as const;
