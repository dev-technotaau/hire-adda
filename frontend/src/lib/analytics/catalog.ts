/**
 * The tracking plan, browser side (conversion tracking, 12 Nov 2026): which
 * events are conversions, which the API records itself, and what each ad
 * and analytics tag receives for each event.
 *
 * The backend's copy is backend/src/tracking/catalog.ts (it also holds the
 * funnels the reports draw); keep the names in step. The super-admin page
 * (/super-admin/conversions → Tags & settings) shows this mapping as the
 * reference for whoever sets up the ad accounts.
 */

/** Conversions the API records itself (a sign-up, a payment): its count is the total */
export const SERVER_CONVERSIONS = new Set([
  'sign_up',
  'login',
  'email_verified',
  'profile_completed',
  'job_posted',
  'application_submitted',
  'generate_lead',
  'purchase',
  'resume_uploaded',
  'vendor_lead',
]);

/** Every conversion (the ad platforms' conversion goals are built from these) */
export const CONVERSION_EVENTS = new Set([
  ...SERVER_CONVERSIONS,
  'onboarding_complete',
  'job_apply_external',
  'begin_checkout',
  'call_click',
  'whatsapp_click',
  'email_click',
  'whatsapp_channel_click',
  'job_alert_created',
]);

/**
 * Hire Adda's own measurement events: they go to Hire Adda, GA4, GTM, Clarity
 * and the other analytics tools, never to an ad platform.
 */
export const INTERNAL_EVENTS = new Set([
  'funnel_step',
  'form_start',
  'form_submit',
  'form_success',
  'form_error',
  'form_abandon',
  'cta_click',
  'outbound_click',
  'session_start',
  'tag_check',
  'consent_update',
  'social_auth_start',
  'job_save',
  'company_follow',
  'contact_click',
  'share_click',
  // Visitor analytics (16 Nov 2026): a page's script error, a window opened
  'js_error',
  'modal_open',
]);

/**
 * Analytics tools only, never an ad platform: `job_apply` (the apply form's
 * own event, kept for GA4 and the others as before) would otherwise count
 * each application twice on the ad platforms, next to `application_submitted`.
 */
export const ANALYTICS_ONLY = new Set(['job_apply']);

/** Events that are only Hire Adda's own record (no tag gets them) */
export const FIRST_PARTY_ONLY = new Set([
  'session_start',
  'tag_check',
  'consent_update',
  'js_error',
  'modal_open',
]);

/** Events Hire Adda keeps (the backend's catalog; others go to the tags only) */
export const FIRST_PARTY_EVENTS = new Set([
  ...CONVERSION_EVENTS,
  ...INTERNAL_EVENTS,
  'job_view',
  'job_apply_click',
  'search',
]);

// ═══════════════════════════════════════════════════════════════════════
// What each ad platform receives (standard events where one fits)
// ═══════════════════════════════════════════════════════════════════════

/** Meta: standard events tracked with fbq('track'); the rest with fbq('trackCustom') */
export const META_EVENTS: Record<string, string> = {
  sign_up: 'CompleteRegistration',
  email_verified: 'EmailVerified',
  onboarding_complete: 'OnboardingComplete',
  profile_completed: 'ProfileCompleted',
  resume_uploaded: 'ResumeUploaded',
  vendor_lead: 'VendorLead',
  job_posted: 'JobPosted',
  application_submitted: 'SubmitApplication',
  job_apply_external: 'SubmitApplication',
  generate_lead: 'Lead',
  begin_checkout: 'InitiateCheckout',
  purchase: 'Purchase',
  call_click: 'Contact',
  whatsapp_click: 'Contact',
  email_click: 'Contact',
  job_alert_created: 'Subscribe',
  job_view: 'ViewContent',
  search: 'Search',
  // Older names, as before
  lead: 'Lead',
  contact: 'Contact',
  add_to_cart: 'AddToCart',
};
export const META_STANDARD = new Set([
  'AddPaymentInfo',
  'AddToCart',
  'AddToWishlist',
  'CompleteRegistration',
  'Contact',
  'CustomizeProduct',
  'Donate',
  'FindLocation',
  'InitiateCheckout',
  'Lead',
  'Purchase',
  'Schedule',
  'Search',
  'StartTrial',
  'SubmitApplication',
  'Subscribe',
  'ViewContent',
]);

export const TIKTOK_EVENTS: Record<string, string> = {
  sign_up: 'CompleteRegistration',
  application_submitted: 'SubmitForm',
  job_posted: 'SubmitForm',
  generate_lead: 'SubmitForm',
  job_apply_external: 'ClickButton',
  begin_checkout: 'InitiateCheckout',
  purchase: 'CompletePayment',
  call_click: 'Contact',
  whatsapp_click: 'Contact',
  email_click: 'Contact',
  job_alert_created: 'Subscribe',
  job_view: 'ViewContent',
  search: 'Search',
  lead: 'SubmitForm',
  contact: 'Contact',
  add_to_cart: 'AddToCart',
};

export const REDDIT_EVENTS: Record<string, string> = {
  sign_up: 'SignUp',
  application_submitted: 'Lead',
  generate_lead: 'Lead',
  call_click: 'Lead',
  whatsapp_click: 'Lead',
  purchase: 'Purchase',
  begin_checkout: 'AddToCart',
  job_view: 'ViewContent',
  search: 'Search',
  lead: 'Lead',
  contact: 'Lead',
  add_to_cart: 'AddToCart',
};

export const PINTEREST_EVENTS: Record<string, string> = {
  sign_up: 'signup',
  application_submitted: 'lead',
  generate_lead: 'lead',
  purchase: 'checkout',
  begin_checkout: 'addtocart',
  job_view: 'pagevisit',
  search: 'search',
  lead: 'lead',
  add_to_cart: 'addtocart',
};

export const QUORA_EVENTS: Record<string, string> = {
  sign_up: 'CompleteRegistration',
  application_submitted: 'GenerateLead',
  generate_lead: 'GenerateLead',
  purchase: 'Purchase',
  begin_checkout: 'InitiateCheckout',
  job_view: 'ViewContent',
  search: 'Search',
  lead: 'GenerateLead',
  add_to_cart: 'AddToCart',
};

export const SNAP_EVENTS: Record<string, string> = {
  sign_up: 'SIGN_UP',
  login: 'LOGIN',
  purchase: 'PURCHASE',
  begin_checkout: 'START_CHECKOUT',
  job_alert_created: 'SUBSCRIBE',
  job_view: 'VIEW_CONTENT',
  search: 'SEARCH',
  application_submitted: 'CUSTOM_EVENT_1',
  generate_lead: 'CUSTOM_EVENT_2',
  job_posted: 'CUSTOM_EVENT_3',
  call_click: 'CUSTOM_EVENT_4',
  whatsapp_click: 'CUSTOM_EVENT_4',
  onboarding_complete: 'CUSTOM_EVENT_5',
  lead: 'SIGN_UP',
  contact: 'SIGN_UP',
  add_to_cart: 'ADD_CART',
};

/** Lowercase hex SHA-256 (the event ids the API also makes; hashed contact details) */
export async function sha256Hex(value: string): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/**
 * The event id the API gives a conversion with this dedupe key
 * (backend tracking/meta-capi.ts `conversionEventId`), so the pixel's copy
 * and the API's are counted once.
 */
export async function conversionEventId(dedupeKey: string): Promise<string | null> {
  const hex = await sha256Hex(dedupeKey);
  return hex ? hex.slice(0, 40) : null;
}
