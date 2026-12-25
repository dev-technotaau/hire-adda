/**
 * Billing types — mirror of `backend/src/types/billing.types.ts` and the
 * Prisma enums. Kept in sync by hand. When backend types change, update
 * here and run `npm run type-check` on both sides.
 */
import { formattableCurrency } from '@/lib/currency';

export type PlanCategory =
  | 'CANDIDATE_PREMIUM'
  | 'EMPLOYER_JOB_POST'
  | 'EMPLOYER_CV_DATABASE'
  | 'EMPLOYER_ASSISTED_HIRING'
  | 'VENDOR_CONNECT'
  | 'EMPLOYER_CV_ENTERPRISE_CUSTOM';

export type PlanBillingCycle =
  | 'ONE_TIME'
  | 'MONTHLY'
  | 'QUARTERLY'
  | 'HALF_YEARLY'
  | 'YEARLY'
  | 'CUSTOM';

export type PlanStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED' | 'HIDDEN';

export type PlanFeatureKind = 'COUNTABLE' | 'BOOLEAN' | 'ENUM' | 'TEXT';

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

export interface PlanFeature {
  key: string;
  label: string;
  kind: PlanFeatureKind;
  countableLimit?: number | null;
  enumValue?: string | null;
  textValue?: string | null;
  included: boolean;
  displayOrder: number;
  description?: string | null;
}

export interface PlanResource {
  unit: ResourceUnit;
  quantity: number;
  perPeriodReset?: boolean;
  carryForwardCap?: number | null;
  notes?: string | null;
}

/**
 * A longer option of a plan (23 Dec 2026): the same plan for more months at
 * its own price, with its credits that many times over (lib/plan-terms.ts).
 */
export interface PlanTerm {
  months: number;
  validityDays: number;
  pricePaise: number;
  /** Staff only: false while it isn't on sale */
  isActive?: boolean;
}

export interface Plan {
  id: string;
  code: string;
  name: string;
  slug: string;
  category: PlanCategory;
  billingCycle: PlanBillingCycle;
  status: PlanStatus;
  basePricePaise: number;
  currency: string;
  gstRatePercent: number;
  gstInclusive: boolean;
  hsnCode: string | null;
  validityDays: number | null;
  trialDays: number;
  displayOrder: number;
  highlight: boolean;
  badgeText: string | null;
  shortDescription: string | null;
  descriptionHtml: string | null;
  isCustom: boolean;
  requiresQuote: boolean;
  /** Razorpay subscription plan id — only set on subscription-cycle plans (e.g. VENDOR_CONNECT). */
  razorpayPlanId: string | null;
  features: PlanFeature[];
  resources: PlanResource[];
  /** Its longer options, the shortest first; the plan itself is the one-month one */
  terms?: PlanTerm[];
}

export interface AdminPlan extends Plan {
  isPublic: boolean;
  razorpayPlanId: string | null;
  metadata: unknown;
  createdAt: string;
  updatedAt: string;
}

export type PlanCategoryGroupKey =
  | 'EMPLOYER_JOB_POST'
  | 'EMPLOYER_CV_DATABASE'
  | 'EMPLOYER_ASSISTED_HIRING'
  | 'VENDOR_CONNECT'
  | 'CANDIDATE_PREMIUM';

export const PLAN_CATEGORY_LABELS: Record<PlanCategory, string> = {
  CANDIDATE_PREMIUM: 'For Candidates',
  EMPLOYER_JOB_POST: 'Job Posting',
  EMPLOYER_CV_DATABASE: 'CV Database',
  EMPLOYER_ASSISTED_HIRING: 'Assisted Hiring',
  VENDOR_CONNECT: 'Vendor Connect',
  EMPLOYER_CV_ENTERPRISE_CUSTOM: 'Enterprise',
};

export const PLAN_BILLING_LABELS: Record<PlanBillingCycle, string> = {
  ONE_TIME: 'one-time',
  MONTHLY: '/ month',
  QUARTERLY: '/ quarter',
  HALF_YEARLY: '/ half-year',
  YEARLY: '/ year',
  CUSTOM: 'custom',
};

type CyclePlan = Pick<Plan, 'billingCycle' | 'validityDays' | 'requiresQuote'>;

/**
 * A subscription's custom cycle in days (22 Nov 2026: Vendor Connect renews
 * every 15 days): a CUSTOM plan with a cycle of a week or more and no quote,
 * as backend subscription.service isRecurringPlan. Null otherwise (CV
 * Enterprise is CUSTOM but sold by quote).
 */
export function customCycleDays(plan: CyclePlan): number | null {
  return plan.billingCycle === 'CUSTOM' && !plan.requiresQuote && (plan.validityDays ?? 0) >= 7
    ? plan.validityDays
    : null;
}

/** Razorpay charges it on a schedule (a subscription), not once */
export function isRecurringPlan(plan: CyclePlan): boolean {
  return (
    ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'].includes(plan.billingCycle) ||
    customCycleDays(plan) !== null
  );
}

/** The price's cycle: "/ month", "/ 15 days", "one-time", or "custom" (by quote) */
export function billingCycleLabel(plan: CyclePlan): string {
  const days = customCycleDays(plan);
  return days ? `/ ${days} days` : PLAN_BILLING_LABELS[plan.billingCycle];
}

/** "Auto-renews monthly", "Auto-renews every 15 days"; null for a one-time plan */
export function renewalLabel(plan: CyclePlan): string | null {
  const days = customCycleDays(plan);
  if (days) return `Auto-renews every ${days} days`;
  switch (plan.billingCycle) {
    case 'MONTHLY':
      return 'Auto-renews monthly';
    case 'QUARTERLY':
      return 'Auto-renews every quarter';
    case 'HALF_YEARLY':
      return 'Auto-renews every 6 months';
    case 'YEARLY':
      return 'Auto-renews yearly';
    default:
      return null;
  }
}

/** Format paise as Indian currency (₹X,YYY). */
export function formatPaise(paise: number, currency = 'INR'): string {
  if (currency !== 'INR') {
    // The billing API checks only that a code has 3 characters
    const code = formattableCurrency(currency);
    if (!code) {
      return `${currency} ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    }
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
    }).format(paise / 100);
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(paise / 100);
}
