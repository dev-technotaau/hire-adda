import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  infoBox,
  successBox,
  warningBox,
  dangerBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * To the requester: their verification request was received, and each
 * decision on it (approved, not approved, changes requested, revoked).
 * `link` is their own verification page (candidate or employer).
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "48 hours" → "2 days"; under a day stays in hours. */
function reviewTime(hours: number): string {
  if (hours < 24) return `${hours} hours`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
}

export function verificationSubmittedEmail(args: {
  name: string | null;
  /** "GST", "identity", "employment" */
  typeLabel: string;
  link: string;
  reviewHours: number;
}): EmailTemplate {
  const name = esc(args.name || 'there');
  const label = esc(args.typeLabel);
  return {
    subject: `We received your ${args.typeLabel} verification request`,
    html: emailLayout(
      `
      ${iconCircle('&#128196;', '#eef2ff')}
      ${heading('Verification request received')}
      ${subtitle('Our team is reviewing it.')}
      ${greeting(name)}
      ${paragraph(`Your <strong>${label}</strong> verification request is with our review team.`)}
      ${infoBox([
        { label: 'Verification', value: label },
        { label: 'Status', value: 'Under review' },
        { label: 'Expected decision', value: `Within ${reviewTime(args.reviewHours)}` },
      ])}
      ${paragraph("We'll email you as soon as it's decided. If we need anything else, we'll tell you exactly what to send.")}
      ${button('Check status', args.link)}
      ${signature()}
    `,
      `Your ${label} verification request is under review.`
    ),
    text: `Hi ${args.name || 'there'}, your ${args.typeLabel} verification request is with our review team. Expected decision: within ${reviewTime(args.reviewHours)}. Check status: ${args.link}`,
  };
}

export type VerificationOutcome = 'approved' | 'rejected' | 'changes_requested' | 'revoked';

export function verificationDecisionEmail(args: {
  name: string | null;
  /** "GST", "identity", "employment", "company" */
  typeLabel: string;
  outcome: VerificationOutcome;
  comments?: string | null;
  link: string;
  /** The decision is about a company's verified badge */
  companyBadge: boolean;
  /** A candidate's: what employers now see (or no longer see) on their profile */
  candidateNote?: string | null;
}): EmailTemplate {
  const name = esc(args.name || 'there');
  const label = esc(args.typeLabel);
  const note = args.comments ? esc(args.comments) : null;
  const seen = args.candidateNote ? paragraph(esc(args.candidateNote)) : '';
  const seenText = args.candidateNote ? ` ${args.candidateNote}` : '';

  switch (args.outcome) {
    case 'approved':
      return {
        subject: `Your ${args.typeLabel} verification is approved`,
        html: emailLayout(
          `
          ${iconCircle('&#9989;', BRAND.successLight)}
          ${heading('Verification approved')}
          ${subtitle(`Your ${label} verification is complete.`)}
          ${greeting(name)}
          ${successBox(
            args.companyBadge
              ? 'Your company now shows the <strong>Verified</strong> badge on its company page and on every job you post.'
              : `Your <strong>${label}</strong> verification has been approved.`
          )}
          ${seen}
          ${note ? paragraph(`<strong>Note from our team:</strong> ${note}`) : ''}
          ${button('View verification', args.link)}
          ${signature()}
        `,
          `Your ${label} verification is approved.`
        ),
        text: `Hi ${args.name || 'there'}, your ${args.typeLabel} verification is approved.${args.companyBadge ? ' Your company now shows the Verified badge.' : ''}${seenText}${args.comments ? ` Note: ${args.comments}` : ''} ${args.link}`,
      };
    case 'changes_requested':
      return {
        subject: `Action needed: update your ${args.typeLabel} verification`,
        html: emailLayout(
          `
          ${iconCircle('&#9999;&#65039;', BRAND.warningLight)}
          ${heading('A few changes, please')}
          ${subtitle(`Our team reviewed your ${label} verification.`)}
          ${greeting(name)}
          ${warningBox(note ? `<strong>What to change:</strong> ${note}` : 'Our team needs a few changes before it can approve this request.')}
          ${paragraph('Open the request, make the changes and resubmit it. It goes straight back to our team, with no need to start over.')}
          ${button('Update the request', args.link)}
          ${signature()}
        `,
          `Update your ${label} verification request.`
        ),
        text: `Hi ${args.name || 'there'}, our team needs changes to your ${args.typeLabel} verification.${args.comments ? ` What to change: ${args.comments}` : ''} Update the request: ${args.link}`,
      };
    case 'revoked':
      return {
        subject: `Your ${args.typeLabel} verification was revoked`,
        html: emailLayout(
          `
          ${iconCircle('&#9888;', BRAND.warningLight)}
          ${heading('Verification revoked')}
          ${subtitle(`Your ${label} verification is no longer active.`)}
          ${greeting(name)}
          ${dangerBox(
            `${args.companyBadge ? 'Your company no longer shows the <strong>Verified</strong> badge.' : `Your <strong>${label}</strong> verification was withdrawn.`}${note ? ` <strong>Reason:</strong> ${note}` : ''}`
          )}
          ${seen}
          ${paragraph('You can submit a new verification request from your verification page. If you think this is a mistake, write to support@hireadda.in.')}
          ${button('Open verification', args.link)}
          ${signature()}
        `,
          `Your ${label} verification was revoked.`
        ),
        text: `Hi ${args.name || 'there'}, your ${args.typeLabel} verification was revoked.${args.comments ? ` Reason: ${args.comments}` : ''}${seenText} You can submit a new request: ${args.link}`,
      };
    default:
      return {
        subject: `Your ${args.typeLabel} verification was not approved`,
        html: emailLayout(
          `
          ${iconCircle('&#9888;', BRAND.warningLight)}
          ${heading('Verification not approved')}
          ${subtitle(`Update on your ${label} verification.`)}
          ${greeting(name)}
          ${dangerBox(`Your <strong>${label}</strong> verification could not be approved.${note ? ` <strong>Reason:</strong> ${note}` : ''}`)}
          ${paragraph('You can submit a new request with a clearer document or corrected details. Make sure the document is legible, current and in PDF, JPG or PNG format.')}
          ${button('Submit a new request', args.link)}
          ${smallText('Questions? Write to support@hireadda.in.')}
          ${signature()}
        `,
          `Your ${label} verification was not approved.`
        ),
        text: `Hi ${args.name || 'there'}, your ${args.typeLabel} verification could not be approved.${args.comments ? ` Reason: ${args.comments}` : ''} You can submit a new request: ${args.link}`,
      };
  }
}

/**
 * To a verified company's owner: the Verified badge lasts two years, and this
 * one runs out soon (services/verification-maintenance.ts).
 */
export function verificationRenewalEmail(args: {
  name: string | null;
  /** "12 March 2028" */
  expiresOn: string;
  link: string;
}): EmailTemplate {
  const name = esc(args.name || 'there');
  const expiresOn = esc(args.expiresOn);
  return {
    subject: `Renew your company verification before ${args.expiresOn}`,
    html: emailLayout(
      `
      ${iconCircle('&#9200;', BRAND.warningLight)}
      ${heading('Time to renew your verification')}
      ${subtitle(`Your company's Verified badge runs out on ${expiresOn}.`)}
      ${greeting(name)}
      ${warningBox(`Verified companies verify again every two years. Send a new verification request before <strong>${expiresOn}</strong> to keep the <strong>Verified</strong> badge on your company page and jobs without a break.`)}
      ${paragraph('It takes the same documents as before: your GST certificate, or for a company without GST, its PAN card and registration certificate. If the badge runs out first, our team checks each new job before it goes live until you are verified again.')}
      ${button('Renew verification', args.link)}
      ${signature()}
    `,
      `Your Verified badge runs out on ${expiresOn}.`
    ),
    text: `Hi ${args.name || 'there'}, your company's Verified badge runs out on ${args.expiresOn}. Verified companies verify again every two years: send a new verification request before then to keep the badge. ${args.link}`,
  };
}
