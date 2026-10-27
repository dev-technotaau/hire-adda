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
 * To admins: a candidate or employer submitted a verification request (or
 * resubmitted one with the changes asked for, or an admin escalated one).
 * `companyInfo` is " from {company}" for an employer, empty otherwise. With
 * `requestId` the button opens that request; `reviewHours` is its review
 * deadline (SLA).
 */
export function verificationRequestReceivedEmailTemplate(
  verificationType: string,
  userName: string,
  userRole: string,
  companyInfo: string,
  opts: {
    requestId?: string;
    resubmitted?: boolean;
    reviewHours?: number;
    /** Sent to super-admins when an admin escalates the request */
    escalation?: { by: string; reason: string };
  } = {}
): EmailTemplate {
  const company = companyInfo.replace(' from ', '').trim();
  const reviewUrl = opts.requestId
    ? `${BRAND.url}/admin/verifications?request=${encodeURIComponent(opts.requestId)}`
    : `${BRAND.url}/admin/verifications`;
  const hours = opts.reviewHours ?? 24;
  const what = opts.escalation ? 'escalated' : opts.resubmitted ? 'updated' : 'submitted';
  const submitted = `${new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  })} IST`;

  const subject = opts.escalation
    ? `${verificationType} Verification Request Escalated - Action Required`
    : opts.resubmitted
      ? `${verificationType} Verification Request Updated - Action Required`
      : `New ${verificationType} Verification Request - Action Required`;
  const title = opts.escalation
    ? 'Verification request escalated'
    : opts.resubmitted
      ? 'Verification request updated'
      : 'New verification request';
  const intro = opts.escalation
    ? `${esc(opts.escalation.by)} escalated a <strong>${esc(verificationType)}</strong> verification request for higher-level review.`
    : opts.resubmitted
      ? `A <strong>${esc(verificationType)}</strong> verification request was updated with the changes our team asked for and needs your review again.`
      : `A new <strong>${esc(verificationType)}</strong> verification request has been submitted and needs your review.`;
  const whenLabel = opts.escalation ? 'Escalated' : opts.resubmitted ? 'Updated' : 'Submitted';

  return {
    subject,
    html: emailLayout(
      `
      ${iconCircle('&#128276;', '#eef2ff')}
      ${heading(title)}
      ${subtitle('Admin action required')}
      ${paragraph(intro)}
      ${infoBox([
        { label: 'User', value: `${esc(userName)} (${esc(userRole)})` },
        ...(company ? [{ label: 'Company', value: esc(company) }] : []),
        { label: 'Verification type', value: esc(verificationType) },
        ...(opts.escalation ? [{ label: 'Reason', value: esc(opts.escalation.reason) }] : []),
        {
          label: 'Status',
          value: `<span style="color:${BRAND.warning};">Pending review</span>`,
        },
        { label: whenLabel, value: submitted },
      ])}
      ${button('Review the request', reviewUrl)}
      ${
        opts.escalation
          ? warningBox('<strong>Action required:</strong> it needs a decision at a higher level.')
          : warningBox(
              `<strong>Action required:</strong> please review within ${hours} hours to meet the SLA.`
            )
      }
      ${smallText('This is an automated notification for admins. Replies to this email are not read.')}
    `,
      `${esc(verificationType)} verification request ${what} by ${esc(opts.escalation ? opts.escalation.by : userName)}.`
    ),
    text: `${subject}

${
  opts.escalation
    ? `${opts.escalation.by} escalated a verification request for higher-level review.`
    : `A verification request has been ${what} and requires admin review.`
}

User: ${userName} (${userRole})
${company ? `Company: ${company}\n` : ''}Verification Type: ${verificationType}
${opts.escalation ? `Reason: ${opts.escalation.reason}\n` : ''}Status: Pending Review
${whenLabel}: ${submitted}

Review at: ${reviewUrl}

${
  opts.escalation
    ? 'Action required: it needs a decision at a higher level.'
    : `Action required: please review within ${hours} hours to meet the SLA.`
}`,
  };
}

/**
 * To verification reviewers: requests passed their review deadline and were
 * escalated to URGENT by the SLA check.
 */
export function verificationSlaBreachedEmailTemplate(count: number): EmailTemplate {
  const reviewUrl = `${BRAND.url}/admin/verifications?overdue=true`;
  const many = count === 1 ? '1 verification request has' : `${count} verification requests have`;
  return {
    subject: `${count} Verification Request${count === 1 ? '' : 's'} Past the SLA - Escalated to URGENT`,
    html: emailLayout(
      `
      ${iconCircle('&#9200;', '#fff7ed')}
      ${heading('Verification deadline missed')}
      ${subtitle('Admin action required')}
      ${paragraph(`${many} passed the review deadline and ${count === 1 ? 'was' : 'were'} escalated to <strong>URGENT</strong>.`)}
      ${button('Open the overdue requests', reviewUrl)}
      ${smallText('This is an automated notification for admins. Replies to this email are not read.')}
    `,
      `${many} passed the review deadline.`
    ),
    text: `${many} passed the review deadline and ${count === 1 ? 'was' : 'were'} escalated to URGENT.

Open the overdue requests: ${reviewUrl}`,
  };
}
