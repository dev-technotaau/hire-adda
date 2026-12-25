import type { WhatsappTemplate } from '../../types/notification-templates';

/**
 * Meta dynamic URL buttons are configured as `https://hireadda.in/{{1}}` — the
 * button variable is the PATH SUFFIX, not the full URL. Callers pass absolute
 * app URLs, so strip the origin (and leading slash) down to the suffix Meta
 * expects (falls back to a best-effort strip for non-absolute inputs).
 */
/**
 * Make a value safe to pass as a WhatsApp template parameter.
 *
 * Meta rejects the whole send if a parameter contains a newline, a tab, or
 * four or more consecutive spaces — job titles pasted from a JD routinely
 * carry all three, so any variable built from user content must go through
 * this or the message silently fails to deliver.
 */
function oneLine(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function urlPath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname.replace(/^\//, '')}${u.search}${u.hash}`;
  } catch {
    // A relative path ("/settings"): never keep the leading slash, or the
    // button opens https://hireadda.in//settings
    return url.replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+/, '');
  }
}

// ===============================
// Authentication & Onboarding
// ===============================

export const welcomeWhatsapp = (name: string): WhatsappTemplate => ({
  templateName: 'welcome_message',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: name }],
    },
  ],
  text: `Welcome to Hire Adda, ${name}! We're excited to help you find your perfect career match. Complete your profile to get started.`,
});

export const otpWhatsapp = (otp: string): WhatsappTemplate => ({
  templateName: 'auth_otp',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: otp }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: otp }],
    },
  ],
  text: `Your Hire Adda verification code is ${otp}. Valid for 10 minutes. Do not share this code.`,
});

export const profileCompletionWhatsapp = (name: string, progress: number): WhatsappTemplate => ({
  templateName: 'profile_completion',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: name },
        { type: 'text', text: `${progress}%` },
      ],
    },
  ],
  text: `Hi ${name}, your Hire Adda profile is ${progress}% complete. Complete it to get up to 5x more interview invitations!`,
});

// ===============================
// Jobs & Applications
// ===============================

export const jobAlertWhatsapp = (
  jobTitle: string,
  company: string,
  link: string
): WhatsappTemplate => ({
  templateName: 'job_alert',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: jobTitle },
        { type: 'text', text: company },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `New job match: ${jobTitle} at ${company}. Apply now: ${link}`,
});

/**
 * The employer moved the application to "interview". No interview date is
 * stored, so the message names the job and company. Sent as
 * `interview_invitation`: the old `interview_invite` was deleted in Meta on
 * 26 Oct 2026, and Meta won't reuse a deleted template's name.
 */
export const interviewWhatsapp = (
  jobTitle: string,
  company: string,
  link: string
): WhatsappTemplate => ({
  templateName: 'interview_invitation',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(jobTitle) },
        { type: 'text', text: oneLine(company) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `Update on your application for ${jobTitle} at ${company}: the hiring team would like to interview you. Details: ${link}`,
});

export const applicationStatusWhatsapp = (
  status: string,
  company: string,
  jobTitle: string
): WhatsappTemplate => ({
  templateName: 'application_status_update',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: jobTitle },
        { type: 'text', text: company },
        { type: 'text', text: status },
      ],
    },
  ],
  text: `Your application for ${jobTitle} at ${company} has been updated to: ${status}. Open Hire Adda for details.`,
});

export const jobOfferWhatsapp = (
  jobTitle: string,
  company: string,
  link: string
): WhatsappTemplate => ({
  templateName: 'job_offer',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: jobTitle },
        { type: 'text', text: company },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `Congratulations! You've received an offer for ${jobTitle} at ${company}. View details: ${link}`,
});

export const jobMatchWhatsapp = (
  jobTitle: string,
  companyName: string,
  matchPercentage: string
): WhatsappTemplate => ({
  templateName: 'job_match',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: jobTitle },
        { type: 'text', text: companyName },
        { type: 'text', text: matchPercentage },
      ],
    },
  ],
  text: `New job match: ${jobTitle} at ${companyName} — ${matchPercentage} match. View details on Hire Adda.`,
});

/**
 * Batched job-match digest — ONE message covering every new match.
 *
 * Replaces the per-job `job_match` send on the candidate-side matcher. A
 * candidate whose profile matched 100 open roles received 100 separate
 * WhatsApp messages (and 100 emails) in a single burst, which is both a
 * terrible experience and a fast route to being blocked by Meta for
 * unsolicited volume.
 *
 * ── Why the list is one comma-separated variable ──
 * WhatsApp rejects parameter values containing newlines, tabs, or 4+
 * consecutive spaces, so a multi-line bulleted list is impossible inside a
 * template variable. The top picks are therefore flattened onto one line by
 * `oneLine()`, and the full list lives behind the URL button.
 */
export const jobMatchDigestWhatsapp = (
  name: string,
  /** How many, e.g. 12, or "20+" when more may match than were counted */
  totalCount: number | string,
  topJobs: Array<{ title: string; company: string }>,
  link: string
): WhatsappTemplate => {
  const list = oneLine(topJobs.map((j) => `${j.title} at ${j.company}`).join('; '));
  return {
    templateName: 'job_match_digest',
    languageCode: 'en',
    components: [
      {
        type: 'body',
        parameters: [
          { type: 'text', text: oneLine(name) },
          { type: 'text', text: String(totalCount) },
          { type: 'text', text: list },
        ],
      },
      {
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text', text: urlPath(link) }],
      },
    ],
    text: `Hi ${name}, we found ${totalCount} new job(s) matching your profile. Top picks: ${list}. See all: ${link}`,
  };
};

/**
 * Employer: candidates matched one of their open jobs. Worded as a factual
 * update on their own posting (no "Good news!", no "we found for you"), which
 * is what keeps Meta from filing it as MARKETING.
 */
export const candidatesMatchedWhatsapp = (
  matchCount: number,
  jobTitle: string,
  link: string
): WhatsappTemplate => ({
  templateName: 'candidates_matched',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(jobTitle) },
        { type: 'text', text: String(matchCount) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `Update on your job posting "${jobTitle}": ${matchCount} candidate profile(s) now match the requirements you set. View them: ${link}`,
});

// ===============================
// Support
// ===============================

export const ticketReplyWhatsapp = (ticketNumber: string, subject: string): WhatsappTemplate => ({
  templateName: 'ticket_reply',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: ticketNumber },
        { type: 'text', text: subject },
      ],
    },
  ],
  text: `You have a new reply on your support ticket #${ticketNumber}: ${subject}. Open Hire Adda to view.`,
});

/** The team is waiting on the requester; the ticket closes if they stay silent. */
export const ticketAwaitingReplyWhatsapp = (
  ticketNumber: string,
  subject: string,
  closeInDays: number,
  link: string
): WhatsappTemplate => ({
  templateName: 'ticket_awaiting_reply',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: ticketNumber },
        { type: 'text', text: oneLine(subject) },
        { type: 'text', text: String(closeInDays) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `We're waiting for your reply on support ticket ${ticketNumber} (${subject}). If we don't hear back within ${closeInDays} day(s), we'll close it. Reply here: ${link}`,
});

/** The resolution survey: the button opens the rating page (nothing is recorded until Submit). */
export const ticketFeedbackRequestWhatsapp = (
  ticketNumber: string,
  subject: string,
  link: string
): WhatsappTemplate => ({
  templateName: 'ticket_feedback_request',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: ticketNumber },
        { type: 'text', text: oneLine(subject) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `Your support ticket ${ticketNumber} (${subject}) has been resolved. How did we do? Rate it here: ${link}`,
});

/** A signed-in employer's hiring enquiry was received (the hiring team's own pipeline). */
export const hiringEnquiryReceivedWhatsapp = (
  name: string,
  enquiryNumber: string,
  link: string
): WhatsappTemplate => ({
  templateName: 'hiring_enquiry_received',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(name) },
        { type: 'text', text: enquiryNumber },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `Hi ${name}, thanks for your hiring enquiry ${enquiryNumber}. A hiring specialist will contact you shortly. Track it: ${link}`,
});

// ===============================
// Admin
// ===============================

export const adminAlertWhatsapp = (message: string): WhatsappTemplate => ({
  templateName: 'admin_alert',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: message }],
    },
  ],
  text: `${message}. Please review in the admin dashboard.`,
});

// ===============================
// Documents & Verification
// ===============================

export const documentRequestWhatsapp = (docName: string, link: string): WhatsappTemplate => ({
  templateName: 'document_request',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: docName }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(link) }],
    },
  ],
  text: `Action required: Please upload your ${docName} to continue your verification. Upload here: ${link}`,
});

// ===============================
// Applications (Employer & Candidate)
// ===============================

export const newApplicationWhatsapp = (
  candidateName: string,
  jobTitle: string
): WhatsappTemplate => ({
  templateName: 'new_application',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: candidateName },
        { type: 'text', text: jobTitle },
      ],
    },
  ],
  text: `New application: ${candidateName} applied for ${jobTitle}. Review on Hire Adda.`,
});

export const applicationSubmittedWhatsapp = (
  jobTitle: string,
  companyName: string
): WhatsappTemplate => ({
  templateName: 'application_submitted',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: jobTitle },
        { type: 'text', text: companyName },
      ],
    },
  ],
  text: `Your application for ${jobTitle} at ${companyName} has been submitted. Track it on Hire Adda.`,
});

// ===============================
// Security
// ===============================

export const securityAlertWhatsapp = (action: string): WhatsappTemplate => ({
  templateName: 'security_alert',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: action }],
    },
  ],
  text: `Security alert: ${action} was detected on your Hire Adda account. If this wasn't you, secure your account immediately.`,
});

// ===============================
// Billing / Payments
// ===============================

const inrWa = (paise: number): string => `Rs.${(paise / 100).toFixed(2)}`;

/** "23 Mar 2027", India's day, as the emails say it; these went out as raw timestamps before. */
const dateWa = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
};

export const orderPlacedWhatsapp = (
  planName: string,
  amountPaise: number,
  payUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_order_placed',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: planName },
        { type: 'text', text: inrWa(amountPaise) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(payUrl) }],
    },
  ],
  text: `Order created — ${planName} (${inrWa(amountPaise)}). Complete payment: ${payUrl}`,
});

export const paymentSuccessWhatsapp = (
  planName: string,
  amountPaise: number,
  validUntil: string
): WhatsappTemplate => ({
  templateName: 'billing_payment_success',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: planName },
        { type: 'text', text: inrWa(amountPaise) },
        { type: 'text', text: dateWa(validUntil) },
      ],
    },
  ],
  text: `Payment received for ${planName} — ${inrWa(amountPaise)} paid. Your plan is active until ${dateWa(validUntil)}.`,
});

export const paymentFailedWhatsapp = (planName: string, retryUrl: string): WhatsappTemplate => ({
  templateName: 'billing_payment_failed',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: planName }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(retryUrl) }],
    },
  ],
  text: `Payment failed for ${planName}. No money debited. Retry: ${retryUrl}`,
});

export const subscriptionRenewedWhatsapp = (
  planName: string,
  amountPaise: number,
  nextChargeAt: string
): WhatsappTemplate => ({
  templateName: 'billing_subscription_renewed',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: planName },
        { type: 'text', text: inrWa(amountPaise) },
        { type: 'text', text: nextChargeAt },
      ],
    },
  ],
  text: `${planName} renewed for ${inrWa(amountPaise)}. Next charge: ${nextChargeAt}.`,
});

export const subscriptionFailedWhatsapp = (
  planName: string,
  graceUntil: string,
  updateUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_subscription_failed',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: planName },
        { type: 'text', text: graceUntil },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(updateUrl) }],
    },
  ],
  text: `Renewal failed for ${planName}. Update payment method by ${graceUntil}: ${updateUrl}`,
});

export const subscriptionActivatedWhatsapp = (
  planName: string,
  manageUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_subscription_activated',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: planName }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(manageUrl) }],
    },
  ],
  text: `${planName} subscription activated. Manage: ${manageUrl}`,
});

export const subscriptionCancelledWhatsapp = (
  planName: string,
  validUntil: string
): WhatsappTemplate => ({
  templateName: 'billing_subscription_cancelled',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: planName },
        { type: 'text', text: dateWa(validUntil) },
      ],
    },
  ],
  text: `${planName} subscription cancelled. Access until ${dateWa(validUntil)}.`,
});

export const renewalReminderWhatsapp = (
  planName: string,
  daysLeft: number,
  renewUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_renewal_reminder',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: planName },
        { type: 'text', text: String(daysLeft) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(renewUrl) }],
    },
  ],
  text: `${planName} expires in ${daysLeft} day(s). Renew: ${renewUrl}`,
});

export const planExpiredWhatsapp = (planName: string, renewUrl: string): WhatsappTemplate => ({
  templateName: 'billing_plan_expired',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: planName }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(renewUrl) }],
    },
  ],
  text: `Your ${planName} has expired. Renew to restore access: ${renewUrl}`,
});

export const refundProcessedWhatsapp = (
  amountPaise: number,
  refundId: string
): WhatsappTemplate => ({
  templateName: 'billing_refund_processed',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: inrWa(amountPaise) },
        { type: 'text', text: refundId },
      ],
    },
  ],
  text: `Refund of ${inrWa(amountPaise)} processed (ID: ${refundId}). Allow 5-7 business days.`,
});

/** The customer asked for a refund: received, under review. */
export const refundRequestedWhatsapp = (
  planName: string,
  amountPaise: number,
  orderUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_refund_requested',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(planName) },
        { type: 'text', text: inrWa(amountPaise) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(orderUrl) }],
    },
  ],
  text: `We've received your refund request for ${planName} (${inrWa(amountPaise)}). We'll review it and let you know the outcome. Your order: ${orderUrl}`,
});

/** The refund request was declined; the button shows the reason. */
export const refundRejectedWhatsapp = (
  planName: string,
  amountPaise: number,
  detailsUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_refund_rejected',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(planName) },
        { type: 'text', text: inrWa(amountPaise) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(detailsUrl) }],
    },
  ],
  text: `Your refund request for ${planName} (${inrWa(amountPaise)}) was not approved. See the reason and next steps: ${detailsUrl}`,
});

export const customQuoteReadyWhatsapp = (
  companyName: string,
  totalPaise: number,
  acceptUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_custom_quote_ready',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: companyName },
        { type: 'text', text: inrWa(totalPaise) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(acceptUrl) }],
    },
  ],
  text: `Custom quote for ${companyName}: ${inrWa(totalPaise)}. Accept: ${acceptUrl}`,
});

export const fraudAlertWhatsapp = (
  signal: string,
  severity: string,
  reviewUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_fraud_alert',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: signal },
        { type: 'text', text: severity },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(reviewUrl) }],
    },
  ],
  text: `Fraud alert (${severity}): ${signal}. Review: ${reviewUrl}`,
});

export const quoteReceivedWhatsapp = (
  companyName: string,
  contactPerson: string,
  reviewUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_quote_received',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: companyName },
        { type: 'text', text: contactPerson },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(reviewUrl) }],
    },
  ],
  text: `New CV Enterprise quote from ${companyName} (${contactPerson}). Open: ${reviewUrl}`,
});

/**
 * #71 (27 Nov 2026): the customer's quote arrived (both kinds; only to an
 * account's verified number). Before it the customer heard nothing.
 */
export const quoteRequestReceivedWhatsapp = (
  kindLabel: string,
  companyName: string,
  byDate: string,
  quoteUrl: string
): WhatsappTemplate => ({
  templateName: 'quote_request_received',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(kindLabel) },
        { type: 'text', text: oneLine(companyName) },
        { type: 'text', text: oneLine(byDate) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(quoteUrl) }],
    },
  ],
  text: `Your ${kindLabel} quote request for ${companyName} has been received. Our team will send the offer by ${byDate}. View: ${quoteUrl}`,
});

/**
 * #72 (27 Nov 2026): an Assisted Hiring quote request was submitted, for Hire
 * Adda's team (internal). A record of the request, one detail a line, and its
 * status. The first wording ("New Assisted Hiring quote from … Tap below to
 * open", named `assisted_hiring_quote_lead`) was filed as MARKETING in
 * WhatsApp Manager before it was submitted, so it was reworded and renamed
 * on 28 Nov 2026 ("lead" is sales language). Same four variables.
 */
export const assistedHiringQuoteSubmittedWhatsapp = (
  companyName: string,
  contactPerson: string,
  roles: number,
  vacancies: number,
  reviewUrl: string
): WhatsappTemplate => ({
  templateName: 'assisted_hiring_quote_submitted',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(companyName) },
        { type: 'text', text: oneLine(contactPerson) },
        { type: 'text', text: String(roles) },
        { type: 'text', text: String(vacancies) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(reviewUrl) }],
    },
  ],
  text: `An Assisted Hiring quote request was submitted on Hire Adda. Company: ${companyName}. Contact person: ${contactPerson}. Roles: ${roles}. Vacancies: ${vacancies}. Status: waiting for review. View: ${reviewUrl}`,
});

/**
 * #73 (27 Nov 2026): a custom offer (either kind) ends within a day. Worded
 * as the quotation's validity, one detail a line. The first wording ("The
 * custom offer for … ends on … Tap below to view it", named
 * `billing_offer_expiring`) was shown as MARKETING in WhatsApp Manager before
 * it was submitted ("offer … ends on" reads like a sale ending), so it was
 * reworded and renamed on 28 Nov 2026. Same two variables.
 */
export const quoteValidUntilWhatsapp = (
  companyName: string,
  endsOn: string,
  quoteUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_quote_valid_until',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(companyName) },
        { type: 'text', text: oneLine(endsOn) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(quoteUrl) }],
    },
  ],
  text: `Your Hire Adda quotation is valid until the date below. Company: ${companyName}. Valid until: ${endsOn}. After this date it can no longer be accepted or paid. View: ${quoteUrl}`,
});

export const planUpgradedWhatsapp = (
  fromPlanName: string,
  toPlanName: string,
  manageUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_plan_upgraded',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: fromPlanName },
        { type: 'text', text: toPlanName },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(manageUrl) }],
    },
  ],
  text: `Upgraded from ${fromPlanName} to ${toPlanName}. Manage: ${manageUrl}`,
});

export const planDowngradedWhatsapp = (
  fromPlanName: string,
  toPlanName: string,
  manageUrl: string
): WhatsappTemplate => ({
  templateName: 'billing_plan_downgraded',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: fromPlanName },
        { type: 'text', text: toPlanName },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(manageUrl) }],
    },
  ],
  text: `Switched from ${fromPlanName} to ${toPlanName} as scheduled. Manage: ${manageUrl}`,
});

// ===============================
// Security / Auth (additional)
// ===============================

export const passwordResetWhatsapp = (otp: string): WhatsappTemplate => ({
  templateName: 'password_reset',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: otp }] },
    { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: otp }] },
  ],
  text: `Your Hire Adda password reset code is ${otp}. Valid for 1 hour. If you didn't request this, ignore this message.`,
});

export const mfaRecoveryOtpWhatsapp = (otp: string): WhatsappTemplate => ({
  templateName: 'mfa_recovery_otp',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: otp }] },
    { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: otp }] },
  ],
  text: `Your Hire Adda MFA recovery code is ${otp}. Valid for 10 minutes. Do not share this code.`,
});

export const twoFactorChangedWhatsapp = (state: string, method: string): WhatsappTemplate => ({
  templateName: 'two_factor_changed',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: state },
        { type: 'text', text: method },
      ],
    },
  ],
  text: `Two-factor authentication was ${state} on your Hire Adda account (${method}). If this wasn't you, secure your account immediately.`,
});

export const emailChangedWhatsapp = (newEmail: string): WhatsappTemplate => ({
  templateName: 'email_changed',
  languageCode: 'en',
  components: [{ type: 'body', parameters: [{ type: 'text', text: newEmail }] }],
  text: `The email on your Hire Adda account was changed to ${newEmail}. If this wasn't you, contact support immediately.`,
});

export const sessionsRevokedWhatsapp = (): WhatsappTemplate => ({
  templateName: 'sessions_revoked',
  languageCode: 'en',
  components: [],
  text: `All active sessions on your Hire Adda account have been signed out. If this wasn't you, reset your password immediately.`,
});

// ===============================
// Engagement / Workflow (additional)
// ===============================

export const ticketStatusUpdateWhatsapp = (
  ticketNumber: string,
  status: string
): WhatsappTemplate => ({
  templateName: 'ticket_status_update',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: ticketNumber },
        { type: 'text', text: status },
      ],
    },
  ],
  text: `Your support ticket #${ticketNumber} status is now: ${status}. Open Hire Adda to view.`,
});

export const teamInviteWhatsapp = (
  company: string,
  role: string,
  acceptUrl: string
): WhatsappTemplate => ({
  templateName: 'team_invite',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: company },
        { type: 'text', text: role },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(acceptUrl) }],
    },
  ],
  text: `You've been invited to join ${company} on Hire Adda as ${role}. Accept: ${acceptUrl}`,
});

export const teamOwnershipTransferredWhatsapp = (
  company: string,
  dashboardUrl: string
): WhatsappTemplate => ({
  templateName: 'team_ownership_transferred',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: company }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(dashboardUrl) }],
    },
  ],
  text: `You are now the owner of the ${company} team on Hire Adda. Manage: ${dashboardUrl}`,
});

export const vendorNewLeadWhatsapp = (
  company: string,
  jobTitle: string,
  inboxUrl: string
): WhatsappTemplate => ({
  templateName: 'vendor_new_lead',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: company },
        { type: 'text', text: jobTitle },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(inboxUrl) }],
    },
  ],
  text: `New hiring lead from ${company} for ${jobTitle}. Open your lead inbox: ${inboxUrl}`,
});

/** Employer: a vendor accepted, declined or answered their hiring requirement. */
export const vendorLeadResponseWhatsapp = (
  roleTitle: string,
  vendorName: string,
  verb: string,
  requestsUrl: string
): WhatsappTemplate => ({
  templateName: 'vendor_lead_response',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(roleTitle) },
        { type: 'text', text: oneLine(vendorName) },
        { type: 'text', text: verb },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(requestsUrl) }],
    },
  ],
  text: `Update on your hiring requirement for ${roleTitle}: ${vendorName} has ${verb} it. See their response: ${requestsUrl}`,
});

export const assistedHiringDeliveredWhatsapp = (
  count: string,
  roleTitle: string,
  reviewUrl: string
): WhatsappTemplate => ({
  templateName: 'assisted_hiring_delivered',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: count },
        { type: 'text', text: roleTitle },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(reviewUrl) }],
    },
  ],
  text: `${count} matched candidate(s) delivered for your ${roleTitle} role. Review: ${reviewUrl}`,
});

/** The Assisted Hiring requirement call was booked (or moved). */
export const assistedHiringCallScheduledWhatsapp = (
  roleTitle: string,
  when: string,
  requestUrl: string
): WhatsappTemplate => ({
  templateName: 'assisted_hiring_call_scheduled',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(roleTitle) },
        { type: 'text', text: oneLine(when) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(requestUrl) }],
    },
  ],
  text: `Your requirement call for the ${roleTitle} role is booked for ${when}. Details: ${requestUrl}`,
});

/** A reminder shortly before the Assisted Hiring requirement call. */
export const assistedHiringCallReminderWhatsapp = (
  roleTitle: string,
  when: string,
  requestUrl: string
): WhatsappTemplate => ({
  templateName: 'assisted_hiring_call_reminder',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(roleTitle) },
        { type: 'text', text: oneLine(when) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(requestUrl) }],
    },
  ],
  text: `Reminder: your requirement call for the ${roleTitle} role is at ${when}. Details: ${requestUrl}`,
});

export const dataExportReadyWhatsapp = (
  exportType: string,
  downloadUrl: string
): WhatsappTemplate => ({
  templateName: 'data_export_ready',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: exportType }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(downloadUrl) }],
    },
  ],
  // Every export is delivered by email, so the message says so; the button opens the app
  text: `Your ${exportType} export is ready and has been sent to your email. Open Hire Adda: ${downloadUrl}`,
});

// ===============================
// Dedicated replacements for generic stand-ins
// ===============================

export const jobPostedWhatsapp = (jobTitle: string, jobUrl: string): WhatsappTemplate => ({
  templateName: 'job_posted',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: jobTitle }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(jobUrl) }],
    },
  ],
  text: `Your job posting "${jobTitle}" is now live on Hire Adda. View: ${jobUrl}`,
});

export const accountStatusChangedWhatsapp = (action: string): WhatsappTemplate => ({
  templateName: 'account_status_changed',
  languageCode: 'en',
  components: [{ type: 'body', parameters: [{ type: 'text', text: action }] }],
  text: `Account update: ${action}. Contact support if you did not request this.`,
});

export const applicationWithdrawnWhatsapp = (
  candidateName: string,
  jobTitle: string
): WhatsappTemplate => ({
  templateName: 'application_withdrawn',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: candidateName },
        { type: 'text', text: jobTitle },
      ],
    },
  ],
  text: `${candidateName} has withdrawn their application for ${jobTitle}. Review on Hire Adda.`,
});

export const verificationResultWhatsapp = (
  verificationType: string,
  result: string
): WhatsappTemplate => ({
  templateName: 'verification_result',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: verificationType },
        { type: 'text', text: result },
      ],
    },
  ],
  text: `Your ${verificationType} verification has been ${result}. Open Hire Adda for details.`,
});

// ===============================
// Added 11 Nov 2026: events that went by email only. One template per
// event, the event in the fixed wording: Meta filed job_posting_update, whose
// variable carried the event, as MARKETING, so it and company_status_update
// (built the same way) were withdrawn the same day.
// ===============================

/** The employer's job wasn't approved in review: a draft again, with the reason (UTILITY). */
export const jobPostingNotApprovedWhatsapp = (
  jobTitle: string,
  jobUrl: string
): WhatsappTemplate => ({
  templateName: 'job_posting_not_approved',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(jobTitle) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(jobUrl) }],
    },
  ],
  text: `Your job posting "${jobTitle}" on Hire Adda was not approved in review. See the reason and edit it: ${jobUrl}`,
});

/** Our team closed the employer's live job (UTILITY): the reason is on the job's page. */
export const jobPostingTakenDownWhatsapp = (
  jobTitle: string,
  jobUrl: string
): WhatsappTemplate => ({
  templateName: 'job_posting_taken_down',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(jobTitle) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(jobUrl) }],
    },
  ],
  text: `Your job posting "${jobTitle}" on Hire Adda has been closed by our review team. See the reason: ${jobUrl}`,
});

/** The employer's job stops taking applications on a date soon (UTILITY). */
export const jobPostingExpiringWhatsapp = (
  jobTitle: string,
  endsOn: string,
  jobUrl: string
): WhatsappTemplate => ({
  templateName: 'job_posting_expiring',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(jobTitle) },
        { type: 'text', text: oneLine(endsOn) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(jobUrl) }],
    },
  ],
  text: `Your job posting "${jobTitle}" on Hire Adda will stop accepting applications on ${endsOn}. View it: ${jobUrl}`,
});

/** The employer's job reached its end date (UTILITY). */
export const jobPostingExpiredWhatsapp = (jobTitle: string, jobUrl: string): WhatsappTemplate => ({
  templateName: 'job_posting_expired',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(jobTitle) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(jobUrl) }],
    },
  ],
  text: `Your job posting "${jobTitle}" on Hire Adda has expired and is no longer accepting applications. View it: ${jobUrl}`,
});

/** What happened to an employer's job posting, for `jobPostingWhatsapp`. */
export type JobPostingUpdate =
  | { kind: 'notApproved' }
  | { kind: 'takenDown' }
  | { kind: 'expiring'; endsOn: string }
  | { kind: 'expired' };

/** The template that tells an employer this about their job posting. */
export function jobPostingWhatsapp(
  update: JobPostingUpdate,
  jobTitle: string,
  jobUrl: string
): WhatsappTemplate {
  switch (update.kind) {
    case 'notApproved':
      return jobPostingNotApprovedWhatsapp(jobTitle, jobUrl);
    case 'takenDown':
      return jobPostingTakenDownWhatsapp(jobTitle, jobUrl);
    case 'expiring':
      return jobPostingExpiringWhatsapp(jobTitle, update.endsOn, jobUrl);
    case 'expired':
      return jobPostingExpiredWhatsapp(jobTitle, jobUrl);
  }
}

/**
 * An auto-renewing plan charges again soon (UTILITY): the date, and where to
 * manage it or turn auto-renew off. Subscribers used to get the "expires…
 * Renew now" reminder, which invites buying the plan a second time.
 */
export const subscriptionRenewalUpcomingWhatsapp = (
  planName: string,
  renewsOn: string,
  manageUrl: string
): WhatsappTemplate => ({
  templateName: 'subscription_renewal_upcoming',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(planName) },
        { type: 'text', text: oneLine(renewsOn) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(manageUrl) }],
    },
  ],
  text: `Your ${planName} subscription renews automatically on ${renewsOn}. Manage it: ${manageUrl}`,
});

/** The company is held for an identity check before its jobs go live (UTILITY). */
export const companyUnderReviewWhatsapp = (
  companyName: string,
  pageUrl: string
): WhatsappTemplate => ({
  templateName: 'company_under_review',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(companyName) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(pageUrl) }],
    },
  ],
  text: `Your company ${companyName} is being reviewed by Hire Adda before its jobs can go live. Verify your company: ${pageUrl}`,
});

/** The company is restricted: hidden, its jobs paused (UTILITY). */
export const companyRestrictedWhatsapp = (
  companyName: string,
  pageUrl: string
): WhatsappTemplate => ({
  templateName: 'company_restricted',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(companyName) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(pageUrl) }],
    },
  ],
  text: `Your company ${companyName} has been restricted on Hire Adda: it is hidden from search and its jobs are paused. See the reason: ${pageUrl}`,
});

/** The review ended in the company's favour: its check passed or its restriction lifted (UTILITY). */
export const companyClearedWhatsapp = (companyName: string, pageUrl: string): WhatsappTemplate => ({
  templateName: 'company_cleared',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(companyName) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(pageUrl) }],
    },
  ],
  text: `The Hire Adda review of your company ${companyName} is complete and its jobs can go live. View your jobs: ${pageUrl}`,
});

/** A new account looks like the verified company (UTILITY, to its owner). */
export const companyLookalikeAlertWhatsapp = (
  companyName: string,
  pageUrl: string
): WhatsappTemplate => ({
  templateName: 'company_lookalike_alert',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(companyName) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(pageUrl) }],
    },
  ],
  text: `A new account on Hire Adda is using a name similar to your company ${companyName}. Tell us whether you know it: ${pageUrl}`,
});

/** The company's Verified badge runs out on a date: verify again (UTILITY). */
export const companyVerificationRenewalWhatsapp = (
  companyName: string,
  expiresOn: string,
  pageUrl: string
): WhatsappTemplate => ({
  templateName: 'company_verification_renewal',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(companyName) },
        { type: 'text', text: oneLine(expiresOn) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(pageUrl) }],
    },
  ],
  text: `The Verified badge of your company ${companyName} on Hire Adda expires on ${expiresOn}. Send a new verification request: ${pageUrl}`,
});

/** What changed for an employer's company, for `companyStatusWhatsapp`. */
export type CompanyStatusUpdate =
  | { kind: 'underReview' }
  | { kind: 'checkPassed' }
  | { kind: 'restricted' }
  | { kind: 'restrictionLifted' }
  | { kind: 'similarNameAccount' }
  | { kind: 'verificationRenewalDue'; expiresOn: string };

/** The template that tells an employer this about their company. */
export function companyStatusWhatsapp(
  update: CompanyStatusUpdate,
  companyName: string,
  pageUrl: string
): WhatsappTemplate {
  switch (update.kind) {
    case 'underReview':
      return companyUnderReviewWhatsapp(companyName, pageUrl);
    case 'restricted':
      return companyRestrictedWhatsapp(companyName, pageUrl);
    case 'checkPassed':
    case 'restrictionLifted':
      return companyClearedWhatsapp(companyName, pageUrl);
    case 'similarNameAccount':
      return companyLookalikeAlertWhatsapp(companyName, pageUrl);
    case 'verificationRenewalDue':
      return companyVerificationRenewalWhatsapp(companyName, update.expiresOn, pageUrl);
  }
}

/**
 * The Assisted Hiring request has no brief yet (UTILITY): the specialist
 * can't start sourcing until the employer describes the role.
 */
export const assistedHiringBriefReminderWhatsapp = (
  reference: string,
  requestUrl: string
): WhatsappTemplate => ({
  templateName: 'assisted_hiring_brief_reminder',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(reference) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(requestUrl) }],
    },
  ],
  text: `Your Assisted Hiring request ${reference} is waiting for the role details. Share them: ${requestUrl}`,
});

/**
 * Someone asked to join the employer's team (UTILITY), to the owner and the
 * members who may invite: approve or decline it.
 */
export const teamJoinRequestWhatsapp = (
  companyName: string,
  requesterName: string,
  requestsUrl: string
): WhatsappTemplate => ({
  templateName: 'team_join_request',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(companyName) },
        { type: 'text', text: oneLine(requesterName) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(requestsUrl) }],
    },
  ],
  text: `New request to join ${companyName} on Hire Adda from ${requesterName}. Answer it: ${requestsUrl}`,
});

/**
 * A candidate's profile has not been updated for months (UTILITY): the date it
 * was last saved, and a link to it. Sent with the profile reminders: the
 * stale-profile one at most every 90 days, the untouched-profile one once a year.
 *
 * A notice about the person's own account and nothing more. Meta filed the
 * first wording (`profile_update_reminder`: "Employers see it as it was saved
 * then. Tap below to review…", button "Update Profile") as MARKETING: a nudge
 * to come back and act is re-engagement. So no benefit, no request, and a
 * "View" button.
 */
export const profileLastUpdatedWhatsapp = (
  lastUpdated: string,
  profileUrl: string
): WhatsappTemplate => ({
  templateName: 'profile_last_updated',
  languageCode: 'en',
  components: [
    { type: 'body', parameters: [{ type: 'text', text: oneLine(lastUpdated) }] },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(profileUrl) }],
    },
  ],
  text: `Your Hire Adda candidate profile was last updated on ${lastUpdated}. It shows the job, skills and resume saved on that date. View it: ${profileUrl}`,
});

/**
 * #70: an employer's company registration is incomplete (UTILITY): the company
 * (or "not added yet"), the details still missing ("industry and PAN"), and a
 * link to it. With the first and the last of the employer set-up reminders.
 *
 * An account status record, the way a KYC-pending notice is: one detail a
 * line and the status, nothing asked of them. Meta filed the first wording
 * (`employer_setup_unfinished`: "is not finished yet. Tap below to add…",
 * button "Finish Set-up") as MARKETING, and WhatsApp Manager showed the
 * second (`company_registration_incomplete`: "… is incomplete. Details still
 * missing: … They can be added from the registration page below.") as
 * MARKETING before it was submitted, so it was reworded and renamed on 28 Nov
 * 2026. Same two variables.
 */
export const companyRegistrationStatusWhatsapp = (
  companyName: string,
  missing: string,
  registrationUrl: string
): WhatsappTemplate => ({
  templateName: 'company_registration_status',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: oneLine(companyName) },
        { type: 'text', text: oneLine(missing) },
      ],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(registrationUrl) }],
    },
  ],
  text: `Company registration status of your Hire Adda employer account: Company: ${companyName}. Missing details: ${missing}. Status: incomplete. View: ${registrationUrl}`,
});

// ===============================
// The anonymous profile's requests to connect (28 Nov 2026)
// ===============================

/**
 * #74: an employer asked to connect with an anonymous candidate (UTILITY), to
 * the candidate beside the email and push. The company's name only; the
 * button opens their requests, where they accept or decline. Worded as a
 * request on their account and its status, one detail a line: the first
 * wording ("An employer, …, has asked to connect with you…", named
 * `connect_request_received`) was shown as MARKETING in WhatsApp Manager
 * before it was submitted, so it was reworded and renamed on 28 Nov 2026.
 */
export const profileAccessRequestWhatsapp = (
  companyName: string,
  requestsUrl: string
): WhatsappTemplate => ({
  templateName: 'profile_access_request',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(companyName) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(requestsUrl) }],
    },
  ],
  text: `A request to see your name and contact details was made on your Hire Adda account. Requested by: ${companyName}. Status: waiting for your answer. Until you accept, your profile stays anonymous to employers. View: ${requestsUrl}`,
});

/**
 * #75: the candidate accepted the employer's request to connect (UTILITY), to
 * the employer who asked (or the company's owner when they have left). Only
 * on an accept, when the name is theirs to see; a decline names nobody and
 * goes by email, in the app and by push.
 */
export const connectRequestAcceptedWhatsapp = (
  candidateName: string,
  profileUrl: string
): WhatsappTemplate => ({
  templateName: 'connect_request_accepted',
  languageCode: 'en',
  components: [
    {
      type: 'body',
      parameters: [{ type: 'text', text: oneLine(candidateName) }],
    },
    {
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: urlPath(profileUrl) }],
    },
  ],
  text: `Your request to connect on Hire Adda was accepted by ${candidateName}. Their profile is open to you now. View: ${profileUrl}`,
});
