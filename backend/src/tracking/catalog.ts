/**
 * The tracking plan (conversion tracking, 12 Nov 2026): every event Hire Adda
 * records first-party, which of them are conversions and where their totals
 * come from, and the funnels the reports draw.
 *
 * The browser's copy is frontend/src/lib/analytics/catalog.ts (it also maps
 * each event to every ad and analytics tag); keep the names in step.
 *
 * - A conversion's total comes from its `source`: SERVER where the API knows
 *   for certain (a sign-up, a payment, a job posted), WEB where only the
 *   browser sees it (a call link tapped). The browser also sends its own copy
 *   of a SERVER conversion (with the visit's attribution) for the ad tags.
 * - A funnel step is a `funnel_step` event (subject = funnel, step = key),
 *   or, for a step with `event`, that event itself.
 */

export type TrackingCategory = 'conversion' | 'funnel' | 'form' | 'engagement';

export interface TrackingEventDef {
  category: TrackingCategory;
  label: string;
  /** A conversion the reports count; `source` says which copy is the total */
  conversion?: { source: 'SERVER' | 'WEB'; primary?: boolean };
  /** The browser may send it (false: the API alone records it) */
  web?: boolean;
}

export const TRACKING_EVENTS: Record<string, TrackingEventDef> = {
  // ── Conversions ────────────────────────────────────────────────────
  sign_up: {
    category: 'conversion',
    label: 'Sign-up',
    conversion: { source: 'SERVER', primary: true },
  },
  login: { category: 'conversion', label: 'Sign-in', conversion: { source: 'SERVER' } },
  email_verified: {
    category: 'conversion',
    label: 'Email verified',
    conversion: { source: 'SERVER' },
  },
  onboarding_complete: {
    category: 'conversion',
    label: 'Onboarding completed',
    conversion: { source: 'WEB', primary: true },
  },
  profile_completed: {
    category: 'conversion',
    label: 'Profile 100% complete',
    conversion: { source: 'SERVER' },
    web: false,
  },
  job_posted: {
    category: 'conversion',
    label: 'Job posted',
    conversion: { source: 'SERVER', primary: true },
  },
  application_submitted: {
    category: 'conversion',
    label: 'Job application',
    conversion: { source: 'SERVER', primary: true },
  },
  job_apply_external: {
    category: 'conversion',
    label: 'Apply on the employer’s site',
    conversion: { source: 'WEB' },
  },
  generate_lead: {
    category: 'conversion',
    label: 'Lead (form sent)',
    conversion: { source: 'SERVER', primary: true },
  },
  begin_checkout: {
    category: 'conversion',
    label: 'Checkout started',
    conversion: { source: 'WEB' },
  },
  purchase: {
    category: 'conversion',
    label: 'Purchase',
    conversion: { source: 'SERVER', primary: true },
  },
  call_click: {
    category: 'conversion',
    label: 'Call link tapped',
    conversion: { source: 'WEB', primary: true },
  },
  whatsapp_click: {
    category: 'conversion',
    label: 'WhatsApp link tapped',
    conversion: { source: 'WEB', primary: true },
  },
  email_click: {
    category: 'conversion',
    label: 'Email link tapped',
    conversion: { source: 'WEB' },
  },
  vendor_lead: {
    category: 'conversion',
    label: 'Lead sent to a vendor',
    conversion: { source: 'SERVER' },
  },
  whatsapp_channel_click: {
    category: 'conversion',
    label: 'WhatsApp channel opened',
    conversion: { source: 'WEB' },
  },
  job_alert_created: {
    category: 'conversion',
    label: 'Job alert created',
    conversion: { source: 'WEB' },
  },
  resume_uploaded: {
    category: 'conversion',
    label: 'Resume uploaded',
    conversion: { source: 'SERVER' },
  },

  // ── Funnels and forms ──────────────────────────────────────────────
  funnel_step: { category: 'funnel', label: 'Funnel step' },
  form_start: { category: 'form', label: 'Form started' },
  form_submit: { category: 'form', label: 'Form sent' },
  form_success: { category: 'form', label: 'Form accepted' },
  form_error: { category: 'form', label: 'Form refused' },
  form_abandon: { category: 'form', label: 'Form left unfinished' },

  // ── Engagement ─────────────────────────────────────────────────────
  /** Once per visit: where it came from, the device, the consent given */
  session_start: { category: 'engagement', label: 'Visit started' },
  /** Once per visit, a few seconds in: which tags loaded (ad blockers show here) */
  tag_check: { category: 'engagement', label: 'Tags loaded' },
  consent_update: { category: 'engagement', label: 'Cookie choice saved' },
  cta_click: { category: 'engagement', label: 'Button or link clicked' },
  // Visitor analytics (16 Nov 2026): a page's script error (its message's first
  // words, the file and line, never what was on the page), and a window opened
  // (a contact or enquiry form) with what opened it
  js_error: { category: 'engagement', label: 'Script error on a page' },
  modal_open: { category: 'engagement', label: 'Window opened (contact, enquiry…)' },
  outbound_click: { category: 'engagement', label: 'Link to another site' },
  job_save: { category: 'engagement', label: 'Job saved' },
  company_follow: { category: 'engagement', label: 'Company followed' },
  /** A phone, WhatsApp or email link to someone in the product (an employer contacting a candidate, a vendor): not a conversion */
  contact_click: { category: 'engagement', label: 'Contact link used in the product' },
  /** A share link (WhatsApp, email…) without anyone's number or address */
  share_click: { category: 'engagement', label: 'Share link used' },
  job_view: { category: 'engagement', label: 'Job viewed' },
  job_apply_click: { category: 'engagement', label: 'Apply clicked' },
  search: { category: 'engagement', label: 'Search' },
  social_auth_start: { category: 'engagement', label: 'Social sign-in started' },
  password_reset: { category: 'engagement', label: 'Password reset', web: false },
  resume_deleted: { category: 'engagement', label: 'Resume deleted', web: false },
  /** Fresher ↔ experienced (27 Nov 2026; params from, to, via) */
  career_stage_changed: {
    category: 'engagement',
    label: 'Career stage changed',
    web: false,
  },
  job_closed: { category: 'engagement', label: 'Job closed', web: false },
  support_ticket: {
    category: 'engagement',
    label: 'Support ticket opened (signed in)',
    web: false,
  },
  candidate_profile_boost_activated: {
    category: 'engagement',
    label: 'Profile boost turned on',
    web: false,
  },
};

export function trackingCategoryOf(name: string): TrackingCategory {
  return TRACKING_EVENTS[name]?.category ?? 'engagement';
}

/** The events counted as conversions, in report order */
export const CONVERSIONS = Object.entries(TRACKING_EVENTS)
  .filter(([, def]) => def.conversion)
  .map(([name, def]) => ({
    name,
    label: def.label,
    source: def.conversion!.source,
    primary: Boolean(def.conversion!.primary),
  }));

// ═══════════════════════════════════════════════════════════════════════
// Funnels
// ═══════════════════════════════════════════════════════════════════════

export interface FunnelStepDef {
  key: string;
  label: string;
  /** Not everyone passes it (a conditional or skippable step) */
  optional?: boolean;
  /** Counted from this event (any subject) instead of a funnel_step */
  event?: string;
  /** Another event that gets as far */
  or?: string;
}

export interface FunnelDef {
  id: string;
  label: string;
  /** What it is, in words for the staff page */
  description: string;
  /** Done once: a person counts once over all their visits (otherwise each visit counts) */
  byPerson?: boolean;
  steps: FunnelStepDef[];
}

export const FUNNELS: FunnelDef[] = [
  {
    id: 'register',
    label: 'Sign-up: choosing a role',
    description:
      'The sign-up page that asks “candidate or employer?”. The candidate and employer sign-ups carry on from there.',
    steps: [
      { key: 'choose', label: 'Role chooser' },
      { key: 'chosen', label: 'Role picked' },
    ],
  },
  {
    id: 'register_candidate',
    label: 'Candidate registration',
    description: 'The candidate sign-up form.',
    steps: [
      { key: 'info', label: 'Details' },
      { key: 'password', label: 'Password' },
      { key: 'verify', label: 'Email code' },
      { key: 'success', label: 'Account created' },
    ],
  },
  {
    id: 'register_employer',
    label: 'Employer registration',
    description:
      'The employer sign-up form. The company step shows only when the company may already be on Hire Adda.',
    steps: [
      { key: 'info', label: 'Details' },
      { key: 'company', label: 'Company match', optional: true },
      { key: 'password', label: 'Password' },
      { key: 'verify', label: 'Email code' },
      { key: 'success', label: 'Account created' },
    ],
  },
  {
    id: 'login',
    label: 'Sign-in',
    description: 'The sign-in form. The two code steps show only to those who need them.',
    steps: [
      { key: 'form', label: 'Sign-in form' },
      { key: 'submitted', label: 'Sent' },
      { key: 'code', label: 'Verification code', optional: true },
      { key: 'mfa', label: 'Two-factor code', optional: true },
      { key: 'success', label: 'Signed in' },
    ],
  },
  {
    id: 'onboarding_candidate',
    label: 'Candidate onboarding',
    description: 'The steps that set up a new candidate’s profile.',
    byPerson: true,
    steps: [
      { key: 'welcome', label: 'Welcome' },
      { key: 'candidateType', label: 'Fresher or experienced' },
      { key: 'avatar', label: 'Photo', optional: true },
      { key: 'resume', label: 'Resume', optional: true },
      { key: 'personal', label: 'Personal details', optional: true },
      { key: 'professional', label: 'Professional summary' },
      { key: 'employment', label: 'Current employment', optional: true },
      { key: 'experience', label: 'Work experience', optional: true },
      { key: 'education', label: 'Education' },
      { key: 'skills', label: 'Skills' },
      { key: 'preferences', label: 'Job preferences' },
      { key: 'social', label: 'Social links', optional: true },
      { key: 'review', label: 'Review' },
      { key: 'complete', label: 'Finished' },
    ],
  },
  {
    id: 'onboarding_employer',
    label: 'Employer onboarding',
    description: 'The steps that set up a new employer’s company.',
    byPerson: true,
    steps: [
      { key: 'welcome', label: 'Welcome' },
      { key: 'accountType', label: 'Account type' },
      { key: 'basics', label: 'Company basics' },
      { key: 'legal', label: 'Legal & financial' },
      { key: 'contact', label: 'Contact' },
      { key: 'address', label: 'Address' },
      { key: 'social', label: 'Social profiles', optional: true },
      { key: 'review', label: 'Review' },
      { key: 'complete', label: 'Finished' },
    ],
  },
  {
    id: 'job_post',
    label: 'Job posting',
    description: 'Posting a new job.',
    steps: [
      { key: 'basics', label: 'Basics' },
      { key: 'description', label: 'Description' },
      { key: 'compensation', label: 'Compensation & location' },
      { key: 'skills', label: 'Skills & tags' },
      { key: 'screening', label: 'Requirements & screening' },
      { key: 'preview', label: 'Preview' },
      { key: 'submitted', label: 'Sent' },
    ],
  },
  {
    id: 'checkout',
    label: 'Checkout',
    description:
      'From a pricing page to a payment that went through. Some come straight to the checkout page.',
    steps: [
      { key: 'plans', label: 'Plans viewed', optional: true },
      { key: 'checkout', label: 'Checkout page' },
      { key: 'payment', label: 'Payment window opened' },
      { key: 'success', label: 'Paid' },
    ],
  },
  {
    id: 'company_claim',
    label: 'Company claim',
    description:
      'An employer claiming its company page. The account is set up later, from a link in an email.',
    steps: [
      { key: 'you', label: 'About you' },
      { key: 'company', label: 'Company' },
      { key: 'documents', label: 'Documents' },
      { key: 'review', label: 'Review' },
      { key: 'submitted', label: 'Sent' },
    ],
  },
  {
    id: 'apply',
    label: 'Job application',
    description:
      'From a job’s page to applying: here, or on the employer’s own site, where opening it is the last thing seen from here.',
    steps: [
      { key: 'job_view', label: 'Job viewed', event: 'job_view' },
      { key: 'job_apply_click', label: 'Apply clicked', event: 'job_apply_click' },
      {
        key: 'application_submitted',
        label: 'Applied, here or on the employer’s site',
        event: 'application_submitted',
        // Without it, everyone who applied to an outside job "left at Apply clicked" (until 24 Dec 2026)
        or: 'job_apply_external',
      },
    ],
  },
];

export function funnelById(id: string): FunnelDef | undefined {
  return FUNNELS.find((f) => f.id === id);
}

/** The forms the pages name (`subject` of the form events); others show by their own id */
export const FORM_LABELS: Record<string, string> = {
  register_candidate: 'Candidate sign-up',
  register_employer: 'Employer sign-up',
  login: 'Sign-in',
  forgot_password: 'Forgot password',
  reset_password: 'Reset password',
  verify_email: 'Email code',
  onboarding_candidate: 'Candidate onboarding',
  onboarding_employer: 'Employer onboarding',
  job_post: 'Post a job',
  job_apply: 'Job application',
  contact: 'Contact us',
  hiring_enquiry: 'Hiring enquiry',
  support_ticket: 'Support ticket',
  quote: 'Custom quote',
  checkout: 'Checkout',
  company_claim: 'Company claim',
  job_alert: 'Job alert',
  newsletter: 'Newsletter',
  vendor_enquiry: 'Vendor enquiry',
  report: 'Report',
  community_report: 'Community post report',
  review: 'Company review',
  callback_request: 'Call-back request',
  vendor_lead: 'Lead to a vendor',
  vendor_request: 'Requirement to matching vendors',
  external_apply_lead: 'Details before applying on an employer’s site',
  claim_info: 'Company claim: more information',
  claim_onboarding: 'Company claim: account set-up',
  assisted_hiring_quote: 'Assisted Hiring quote',
  employer_connect_request: 'Request to connect with a candidate',
};
