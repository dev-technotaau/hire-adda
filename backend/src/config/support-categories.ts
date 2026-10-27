import type { TicketCategory, TicketPriority } from '@prisma/client';

/**
 * Help desk categories
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One entry per `TicketCategory`. `audiences` decides which forms offer it
 * (the API accepts any category from anyone, so an agent can recategorise
 * freely); `defaultPriority` is the floor a new ticket starts at; the survey
 * group picks the wording of the "how did we do?" email.
 *
 * Mirrored for the forms in frontend/src/constants/support-categories.ts —
 * change both together.
 */

export type CategoryAudience = 'candidate' | 'employer' | 'guest';
export type SurveyGroup = 'fix' | 'billing' | 'access' | 'idea' | 'safety' | 'general';

export interface SupportCategoryDef {
  label: string;
  audiences: CategoryAudience[];
  defaultPriority: TicketPriority;
  surveyGroup: SurveyGroup;
}

const EVERYONE: CategoryAudience[] = ['candidate', 'employer', 'guest'];

export const SUPPORT_CATEGORIES: Record<TicketCategory, SupportCategoryDef> = {
  GENERAL: {
    label: 'General question',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'general',
  },
  ACCOUNT: {
    label: 'Account settings',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'access',
  },
  LOGIN_ACCESS: {
    label: 'Sign-in, OTP & password',
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
    surveyGroup: 'access',
  },
  PROFILE_RESUME: {
    label: 'Profile & resume',
    audiences: ['candidate'],
    defaultPriority: 'MEDIUM',
    surveyGroup: 'fix',
  },
  JOB_SEARCH: {
    label: 'Job search & alerts',
    audiences: ['candidate'],
    defaultPriority: 'LOW',
    surveyGroup: 'general',
  },
  APPLICATION: {
    label: 'Applications & interviews',
    audiences: ['candidate'],
    defaultPriority: 'MEDIUM',
    surveyGroup: 'general',
  },
  JOB_POSTING: {
    label: 'Job posting',
    audiences: ['employer'],
    defaultPriority: 'MEDIUM',
    surveyGroup: 'fix',
  },
  CANDIDATE_SEARCH: {
    label: 'Resume database & candidate search',
    audiences: ['employer'],
    defaultPriority: 'MEDIUM',
    surveyGroup: 'fix',
  },
  COMPANY_PROFILE: {
    label: 'Company page & branding',
    audiences: ['employer'],
    defaultPriority: 'LOW',
    surveyGroup: 'fix',
  },
  TEAM_ACCESS: {
    label: 'Team members & seats',
    audiences: ['employer'],
    defaultPriority: 'MEDIUM',
    surveyGroup: 'access',
  },
  VERIFICATION: {
    label: 'Verification',
    audiences: ['candidate', 'employer'],
    defaultPriority: 'MEDIUM',
    surveyGroup: 'general',
  },
  PAYMENT_ISSUE: {
    label: 'Payment failed or money deducted',
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
    surveyGroup: 'billing',
  },
  BILLING: {
    label: 'Billing, invoices & GST',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'billing',
  },
  SUBSCRIPTION: {
    label: 'Plans & subscriptions',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'billing',
  },
  REFUND: {
    label: 'Refunds & cancellations',
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
    surveyGroup: 'billing',
  },
  TECHNICAL: {
    label: 'Technical problem',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'fix',
  },
  BUG_REPORT: {
    label: 'Report a bug',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'fix',
  },
  NOTIFICATIONS: {
    label: 'Emails, WhatsApp & notifications',
    audiences: EVERYONE,
    defaultPriority: 'LOW',
    surveyGroup: 'fix',
  },
  PRIVACY_DATA: {
    label: 'Privacy & my data',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'general',
  },
  SAFETY_FRAUD: {
    label: 'Report fraud, a fake job or abuse',
    audiences: EVERYONE,
    defaultPriority: 'HIGH',
    surveyGroup: 'safety',
  },
  FEATURE_REQUEST: {
    label: 'Suggest a feature',
    audiences: EVERYONE,
    defaultPriority: 'LOW',
    surveyGroup: 'idea',
  },
  FEEDBACK: {
    label: 'Share feedback',
    audiences: EVERYONE,
    defaultPriority: 'LOW',
    surveyGroup: 'idea',
  },
  PARTNERSHIP: {
    label: 'Partnerships & media',
    audiences: ['guest'],
    defaultPriority: 'LOW',
    surveyGroup: 'general',
  },
  OTHER: {
    label: 'Something else',
    audiences: EVERYONE,
    defaultPriority: 'MEDIUM',
    surveyGroup: 'general',
  },
};

export function categoryLabel(category: TicketCategory | string | null | undefined): string {
  return (category && SUPPORT_CATEGORIES[category as TicketCategory]?.label) || 'General question';
}

const PRIORITY_RANK: Record<TicketPriority, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 };

export function higherPriority(a: TicketPriority, b: TicketPriority): TicketPriority {
  return PRIORITY_RANK[a] >= PRIORITY_RANK[b] ? a : b;
}

export function priorityRank(p: TicketPriority): number {
  return PRIORITY_RANK[p];
}

// ── Where a form sat ────────────────────────────────────────────────────

/** Places a ticket can come from. Unknown values from a newer frontend are kept as sent. */
export const SUPPORT_SURFACES = [
  'contact-page',
  'contact-modal',
  'help-center',
  'public-ticket',
  'hiring-enquiry-page',
  'hiring-enquiry-modal',
  'email',
  'staff',
  'api',
] as const;

export const SUPPORT_FORMS = ['contact', 'callback', 'help-center', 'hiring-enquiry'] as const;

/** A short slug (surface, page context, form name) as the frontend sends it. */
export const SUPPORT_SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;

export const SUPPORT_AUDIENCES = ['CANDIDATE', 'EMPLOYER', 'GUEST', 'ADMIN'] as const;
export type SupportAudience = (typeof SUPPORT_AUDIENCES)[number];

export const PREFERRED_CONTACT = ['EMAIL', 'PHONE', 'WHATSAPP'] as const;
export const CALLBACK_WINDOWS = ['MORNING', 'AFTERNOON', 'EVENING', 'ANYTIME'] as const;
