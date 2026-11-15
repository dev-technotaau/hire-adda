import type { TicketCategory, TicketPriority } from '@/types/ticket';

/**
 * Help desk categories, as the forms offer them.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Mirrors backend/src/config/support-categories.ts (labels, audiences,
 * default priority): change both together. `hint` is the line under the
 * picker that says what belongs there. Order here is the order shown.
 *
 * The API accepts any category from anyone; the audience only decides what
 * a form offers, so a candidate's form never lists employer topics and
 * vice versa.
 */

export type CategoryAudience = 'candidate' | 'employer' | 'guest';

export interface SupportCategoryOption {
  value: TicketCategory;
  label: string;
  hint: string;
  audiences: CategoryAudience[];
  defaultPriority: TicketPriority;
}

const EVERYONE: CategoryAudience[] = ['candidate', 'employer', 'guest'];

export const SUPPORT_CATEGORIES: SupportCategoryOption[] = [
  {
    value: 'GENERAL',
    label: 'General question',
    hint: 'Anything about how Hire Adda works.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'LOGIN_ACCESS',
    label: 'Sign-in, OTP & password',
    hint: "Can't sign in, OTP not arriving, password reset.",
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
  },
  {
    value: 'ACCOUNT',
    label: 'Account settings',
    hint: 'Email or phone change, account details, deactivation.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'PROFILE_RESUME',
    label: 'Profile & resume',
    hint: 'Resume upload or parsing, profile details, visibility.',
    audiences: ['candidate'],
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'JOB_SEARCH',
    label: 'Job search & alerts',
    hint: 'Search results, saved searches, job alerts.',
    audiences: ['candidate'],
    defaultPriority: 'LOW',
  },
  {
    value: 'APPLICATION',
    label: 'Applications & interviews',
    hint: 'Applying, application status, interview invites.',
    audiences: ['candidate'],
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'JOB_POSTING',
    label: 'Job posting',
    hint: 'Posting, editing, approval or visibility of a job.',
    audiences: ['employer'],
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'CANDIDATE_SEARCH',
    label: 'Resume database & candidate search',
    hint: 'Searching CVs, unlocking contacts, applicants.',
    audiences: ['employer'],
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'COMPANY_PROFILE',
    label: 'Company page & branding',
    hint: 'Your public company page, logo, photos, reviews.',
    audiences: ['employer'],
    defaultPriority: 'LOW',
  },
  {
    value: 'TEAM_ACCESS',
    label: 'Team members & seats',
    hint: 'Inviting recruiters, roles, seats.',
    audiences: ['employer'],
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'VERIFICATION',
    label: 'Verification',
    hint: 'GST, identity or employment verification and badges.',
    audiences: ['candidate', 'employer'],
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'PAYMENT_ISSUE',
    label: 'Payment failed or money deducted',
    hint: "Paid but the plan didn't activate, double charge.",
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
  },
  {
    value: 'BILLING',
    label: 'Billing, invoices & GST',
    hint: 'Invoices, GST details, receipts.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'SUBSCRIPTION',
    label: 'Plans & subscriptions',
    hint: 'Choosing, upgrading, renewing or pausing a plan.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'REFUND',
    label: 'Refunds & cancellations',
    hint: 'Refund requests and cancelling a purchase.',
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
  },
  {
    value: 'TECHNICAL',
    label: 'Technical problem',
    hint: "A page won't load, something is slow or broken.",
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'BUG_REPORT',
    label: 'Report a bug',
    hint: 'Something behaves wrongly. A screenshot helps a lot.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'NOTIFICATIONS',
    label: 'Emails, WhatsApp & notifications',
    hint: 'Too many, too few, or missing messages from us.',
    audiences: EVERYONE,
    defaultPriority: 'LOW',
  },
  {
    value: 'PRIVACY_DATA',
    label: 'Privacy & my data',
    hint: 'A copy of your data, deleting it, consent.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
  {
    value: 'SAFETY_FRAUD',
    label: 'Report fraud, a fake job or abuse',
    hint: 'Someone asked for money, a suspicious job or account.',
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
  },
  {
    value: 'FEATURE_REQUEST',
    label: 'Suggest a feature',
    hint: 'Something you wish Hire Adda did.',
    audiences: EVERYONE,
    defaultPriority: 'LOW',
  },
  {
    value: 'FEEDBACK',
    label: 'Share feedback',
    hint: "Tell us what's working, or what isn't.",
    audiences: EVERYONE,
    defaultPriority: 'LOW',
  },
  {
    value: 'PARTNERSHIP',
    label: 'Partnerships & media',
    hint: 'Partnerships, press and media enquiries.',
    audiences: ['guest'],
    defaultPriority: 'LOW',
  },
  {
    value: 'OTHER',
    label: 'Something else',
    hint: 'If nothing above fits, tell us here.',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
  },
];

export const TICKET_CATEGORY_LABELS = Object.fromEntries(
  SUPPORT_CATEGORIES.map((c) => [c.value, c.label]),
) as Record<TicketCategory, string>;

export function categoryHint(value: TicketCategory | string | null | undefined): string | null {
  return SUPPORT_CATEGORIES.find((c) => c.value === value)?.hint ?? null;
}

/**
 * The categories a form offers.
 *  · `candidate` / `employer`: that audience's topics.
 *  · `all`: a role-neutral page (/contact, /auth/login), every topic.
 * Guest-only topics (partnerships) appear only when signed out.
 */
export function categoryOptionsFor(
  audience: 'candidate' | 'employer' | 'all',
  signedIn: boolean,
): SupportCategoryOption[] {
  return SUPPORT_CATEGORIES.filter((c) => {
    const forGuestsOnly = c.audiences.length === 1 && c.audiences[0] === 'guest';
    if (forGuestsOnly) return !signedIn;
    if (audience === 'all') return true;
    return c.audiences.includes(audience);
  });
}

/** Where a ticket came from, for staff screens (backend SURFACE_LABEL). */
export const SUPPORT_SURFACE_LABELS: Record<string, string> = {
  'contact-page': 'Contact page',
  'contact-modal': 'Contact form (pop-up)',
  'help-center': 'Help centre',
  'public-ticket': 'Guest ticket page',
  'hiring-enquiry-page': 'Hiring enquiry page',
  'hiring-enquiry-modal': 'Hiring enquiry form',
  'whatsapp-flow': 'WhatsApp form',
  email: 'Email',
  staff: 'Opened by an agent',
  api: 'Contact API',
};

/** The page a form sat on (FAQ page contexts and the help centres). */
export const SUPPORT_CONTEXT_LABELS: Record<string, string> = {
  home: 'Home page',
  contact: 'Contact page',
  login: 'Sign-in page',
  register: 'Sign-up page',
  'login-candidate': 'Candidate sign-in',
  'login-employer': 'Employer sign-in',
  'register-candidate': 'Candidate sign-up',
  'register-employer': 'Employer sign-up',
  pricing: 'Pricing',
  'pricing-employer': 'Employer pricing',
  'pricing-candidate': 'Candidate pricing',
  'pricing-detail': 'Plan details',
  'onboarding-candidate': 'Candidate onboarding',
  'onboarding-employer': 'Employer onboarding',
  'dashboard-candidate': 'Candidate dashboard',
  'dashboard-employer': 'Employer dashboard',
  'help-center-candidate': 'Candidate help centre',
  'help-center-employer': 'Employer help centre',
  'auth-header-candidate': 'Candidate sign-in header',
  'auth-header-employer': 'Employer sign-in header',
  'auth-cta-candidate': 'Candidate "Request callback" banner',
  'auth-cta-employer': 'Employer "Request callback" banner',
  'employer-support-card': 'Employer support card',
  'hiring-enquiry': 'Hiring enquiry page',
};

export function surfaceLabel(surface?: string | null, context?: string | null): string {
  const s = (surface && SUPPORT_SURFACE_LABELS[surface]) || surface || 'Website';
  const c = context ? SUPPORT_CONTEXT_LABELS[context] || context : null;
  return c ? `${s} · ${c}` : s;
}

export const CALLBACK_WINDOW_OPTIONS = [
  { value: 'ANYTIME', label: 'Any time' },
  { value: 'MORNING', label: 'Morning (9 am – 12 pm)' },
  { value: 'AFTERNOON', label: 'Afternoon (12 – 4 pm)' },
  { value: 'EVENING', label: 'Evening (4 – 7 pm)' },
];

export const PREFERRED_CONTACT_OPTIONS = [
  { value: 'EMAIL', label: 'Email' },
  { value: 'PHONE', label: 'Phone call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
];
