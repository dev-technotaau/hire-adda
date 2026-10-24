import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  button,
  infoBox,
  warningBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * To admins: a candidate or employer submitted a verification request.
 * `companyInfo` is " from {company}" for an employer, empty otherwise.
 */
export function verificationRequestReceivedEmailTemplate(
  verificationType: string,
  userName: string,
  userRole: string,
  companyInfo: string
): EmailTemplate {
  const company = companyInfo.replace(' from ', '').trim();
  const reviewUrl = `${BRAND.url}/admin/verifications`;
  const submitted = `${new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  })} IST`;

  return {
    subject: `New ${verificationType} Verification Request - Action Required`,
    html: emailLayout(
      `
      ${iconCircle('&#128276;', '#eef2ff')}
      ${heading('New verification request')}
      ${subtitle('Admin action required')}
      ${paragraph(`A new <strong>${esc(verificationType)}</strong> verification request has been submitted and needs your review.`)}
      ${infoBox([
        { label: 'User', value: `${esc(userName)} (${esc(userRole)})` },
        ...(company ? [{ label: 'Company', value: esc(company) }] : []),
        { label: 'Verification type', value: esc(verificationType) },
        {
          label: 'Status',
          value: `<span style="color:${BRAND.warning};">Pending review</span>`,
        },
        { label: 'Submitted', value: submitted },
      ])}
      ${button('Review the request', reviewUrl)}
      ${warningBox('<strong>Action required:</strong> please review within 24 hours to meet the SLA.')}
      ${smallText('This is an automated notification for admins. Replies to this email are not read.')}
    `,
      `New ${esc(verificationType)} verification request from ${esc(userName)}.`
    ),
    text: `New ${verificationType} Verification Request - Action Required

A new verification request has been submitted and requires admin review.

User: ${userName} (${userRole})
${company ? `Company: ${company}\n` : ''}Verification Type: ${verificationType}
Status: Pending Review
Submitted: ${submitted}

Review at: ${reviewUrl}

Action required: please review within 24 hours to meet the SLA.`,
  };
}
