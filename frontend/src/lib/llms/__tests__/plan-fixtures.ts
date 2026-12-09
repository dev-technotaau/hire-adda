/**
 * Plans for the llms tests, shaped as GET /plans answers (9 Dec 2026): one
 * of each kind the catalogue sells.
 */
import type { Plan, PlanFeature } from '@/types/billing';

let featureOrder = 0;

export function feature(
  key: string,
  label: string,
  description: string | null = null,
  included = true,
): PlanFeature {
  featureOrder += 10;
  return { key, label, kind: 'BOOLEAN', included, displayOrder: featureOrder, description };
}

export function plan(
  over: Partial<Plan> & Pick<Plan, 'code' | 'name' | 'slug' | 'category'>,
): Plan {
  return {
    id: over.code,
    billingCycle: 'ONE_TIME',
    status: 'ACTIVE',
    basePricePaise: 0,
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 30,
    trialDays: 0,
    displayOrder: 10,
    highlight: false,
    badgeText: null,
    shortDescription: null,
    descriptionHtml: null,
    isCustom: false,
    requiresQuote: false,
    razorpayPlanId: null,
    features: [],
    resources: [],
    ...over,
  };
}

export const CANDIDATE_PREMIUM = plan({
  code: 'CAND_PREMIUM',
  name: 'Candidate Premium',
  slug: 'candidate-premium',
  category: 'CANDIDATE_PREMIUM',
  basePricePaise: 19_900,
  shortDescription: 'Match Coach, Instant Strong-Match Alerts, Verified Badge',
  features: [
    feature(
      'feature.candidate_match_coach',
      'Match Coach on every job',
      'On every job: each requirement checked.',
    ),
    feature(
      'feature.candidate_verified_badge',
      'Verified Badge',
      'Once your ID is verified (a free, one-time check).',
    ),
    feature('feature.retired', 'A retired perk', null, false),
  ],
});

export const EMPLOYER_FREE = plan({
  code: 'EMP_FREE',
  name: 'Free Job Post',
  slug: 'employer-free',
  category: 'EMPLOYER_JOB_POST',
  gstRatePercent: 0,
  validityDays: 7,
  shortDescription: 'Try Hire Adda — 1 free job post for 7 days',
  features: [feature('feature.job_post', '1 Job Post')],
});

export const EMPLOYER_STANDARD = plan({
  code: 'EMP_STANDARD',
  name: 'Standard',
  slug: 'employer-standard',
  category: 'EMPLOYER_JOB_POST',
  basePricePaise: 49_900,
  validityDays: 15,
  displayOrder: 20,
  shortDescription: 'Applicant breakdown, job coach, top listing boost + 10 CV unlocks',
  features: [
    feature('feature.job_post', '1 Job Post'),
    feature('feature.webhooks_api', 'Webhooks & API', 'Send hiring events to your own systems.'),
  ],
});

export const CV_ENTERPRISE = plan({
  code: 'CVDB_ENTERPRISE',
  name: 'CV Enterprise',
  slug: 'cvdb-enterprise',
  category: 'EMPLOYER_CV_ENTERPRISE_CUSTOM',
  billingCycle: 'CUSTOM',
  validityDays: null,
  isCustom: true,
  requiresQuote: true,
  shortDescription: '1000+ CV access, multi-user, bulk download — talk to sales',
  features: [
    feature('feature.multi_seat', 'Team accounts with roles & permissions'),
    feature('feature.webhooks_api', 'Webhooks & API'),
  ],
});

export const ASSISTED_HIRING = plan({
  code: 'ASSIST_HIRING',
  name: 'Assisted Hiring',
  slug: 'assisted-hiring',
  category: 'EMPLOYER_ASSISTED_HIRING',
  basePricePaise: 1_49_900,
  validityDays: 5,
  requiresQuote: true,
  shortDescription: 'Tell us the roles you are hiring for',
});

export const VENDOR_CONNECT = plan({
  code: 'VENDOR_CONNECT',
  name: 'Hire Adda Vendor Connect',
  slug: 'vendor-connect',
  category: 'VENDOR_CONNECT',
  billingCycle: 'CUSTOM',
  basePricePaise: 49_900,
  validityDays: 15,
  shortDescription: '30 employer connects, hiring requirements and a vendor listing',
  features: [
    feature(
      'feature.vendor_connects',
      '30 Employer Connects',
      "Unlock an employer's contact person.",
    ),
  ],
});

/** The catalogue, out of order, as an API might send it */
export const PLANS: Plan[] = [
  VENDOR_CONNECT,
  CV_ENTERPRISE,
  EMPLOYER_STANDARD,
  CANDIDATE_PREMIUM,
  ASSISTED_HIRING,
  EMPLOYER_FREE,
];
