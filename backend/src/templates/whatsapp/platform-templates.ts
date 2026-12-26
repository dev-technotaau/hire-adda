/**
 * The WhatsApp templates Hire Adda sends by itself (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════
 *
 * Codes, alerts, account and billing notices. They live in the same WhatsApp
 * account as the templates staff make for campaigns, so the console listed all
 * of them together, each with Edit and Delete. One wrong click there stopped a
 * notice for everyone: an edit goes back to Meta for review and can stop
 * matching what the app sends, and a deleted name can't be used again for 30
 * days.
 *
 * The console now keeps them in a tab of their own, and the server refuses to
 * edit, delete or re-price them (whatsapp-template.service and
 * whatsapp-marketing-messages.service). To change one, edit it in WhatsApp
 * Manager together with its function in ./index.ts.
 *
 * A new notice can't be forgotten: `WhatsappTemplate.templateName` takes only a
 * name from this list, so its function doesn't compile until the name is here.
 */
import { AppError } from '../../middleware/error';

export const PLATFORM_WHATSAPP_TEMPLATES = [
  // Sign-in, codes and security
  'welcome_message',
  'auth_otp',
  'password_reset',
  'mfa_recovery_otp',
  'two_factor_changed',
  'email_changed',
  'sessions_revoked',
  'security_alert',
  'account_status_changed',
  'data_export_ready',
  'admin_alert',
  // Candidates: profile, matches and applications
  'profile_completion',
  'profile_last_updated',
  'job_alert',
  'job_match',
  'job_match_digest',
  'application_submitted',
  'application_status_update',
  'application_withdrawn',
  'interview_invitation',
  'job_offer',
  'document_request',
  'verification_result',
  'profile_access_request',
  'connect_request_accepted',
  // Employers: applicants, jobs, company and team
  'new_application',
  'candidates_matched',
  'job_posted',
  'job_posting_not_approved',
  'job_posting_taken_down',
  'job_posting_expiring',
  'job_posting_expired',
  'company_registration_status',
  'company_under_review',
  'company_restricted',
  'company_cleared',
  'company_lookalike_alert',
  'company_verification_renewal',
  'team_invite',
  'team_join_request',
  'team_ownership_transferred',
  // Agencies and Assisted Hiring
  'vendor_new_lead',
  'vendor_lead_response',
  'hiring_enquiry_received',
  'assisted_hiring_quote_submitted',
  'assisted_hiring_call_scheduled',
  'assisted_hiring_call_reminder',
  'assisted_hiring_brief_reminder',
  'assisted_hiring_delivered',
  // Help desk
  'ticket_reply',
  'ticket_awaiting_reply',
  'ticket_status_update',
  'ticket_feedback_request',
  // Billing and quotes
  'billing_order_placed',
  'billing_payment_success',
  'billing_payment_failed',
  'billing_subscription_activated',
  'billing_subscription_renewed',
  'billing_subscription_failed',
  'billing_subscription_cancelled',
  'subscription_renewal_upcoming',
  'billing_renewal_reminder',
  'billing_plan_expired',
  'billing_plan_upgraded',
  'billing_plan_downgraded',
  'billing_refund_requested',
  'billing_refund_processed',
  'billing_refund_rejected',
  'billing_custom_quote_ready',
  'billing_quote_received',
  'billing_quote_valid_until',
  'quote_request_received',
  'billing_fraud_alert',
] as const;

export type PlatformWhatsappTemplate = (typeof PLATFORM_WHATSAPP_TEMPLATES)[number];

/**
 * The one language they are sent in. At Meta a template is its name AND its
 * language, so a Hindi copy of `job_alert` made for a campaign is not the
 * platform's and stays editable.
 */
export const PLATFORM_WHATSAPP_LANGUAGE = 'en';

const NAMES: ReadonlySet<string> = new Set(PLATFORM_WHATSAPP_TEMPLATES);

/** Whether Hire Adda sends this template itself */
export const isPlatformTemplate = (tpl: { name: string; language: string }): boolean =>
  tpl.language === PLATFORM_WHATSAPP_LANGUAGE && NAMES.has(tpl.name);

/**
 * Refuse a change that would reach Meta for a template the app sends itself.
 * The console hides these buttons; this is what actually protects the template.
 * A draft under one of these names has never reached Meta, so nothing sends it
 * yet and it can still be finished or thrown away.
 */
export function assertNotPlatformTemplate(
  tpl: { name: string; language: string; metaId: string | null },
  change: 'edited' | 'deleted'
): void {
  if (!tpl.metaId || !isPlatformTemplate(tpl)) return;
  throw new AppError(
    `Hire Adda sends "${tpl.name}" itself, so it can't be ${change} here.`,
    409,
    'WA_TEMPLATE_PLATFORM'
  );
}
