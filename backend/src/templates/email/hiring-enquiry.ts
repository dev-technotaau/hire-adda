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
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

// =====================================
// Hiring enquiry email templates
// =====================================
//
// Employers asking Hire Adda to help them hire (services/hiring-enquiry
// .service.ts). Every value that came from the enquirer is escaped.

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const block = (html: string) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;">
  <tr>
    <td style="padding:16px 20px;background-color:${BRAND.bgMuted};border-radius:10px;border-left:3px solid ${BRAND.primary};font-size:14px;color:${BRAND.text};line-height:1.7;">${html}</td>
  </tr>
</table>`;

const toText = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** To the employer: we have it, here's what happens next. */
export const hiringEnquiryReceived = (args: {
  name: string | null;
  enquiryNumber: string;
  companyName: string;
  hiringFor: string;
  /** "within 4 business hours" */
  contactTime: string;
  callback: { phone: string; window: string | null } | null;
  pricingUrl: string;
}): EmailTemplate => ({
  subject: `[${args.enquiryNumber}] Thanks, our hiring team will contact you`,
  html: emailLayout(
    `
      ${iconCircle('&#129309;', '#eef2ff')}
      ${heading('Thanks for your hiring enquiry')}
      ${subtitle(`Reference ${esc(args.enquiryNumber)}`)}
      ${greeting(esc(args.name || 'there'))}
      ${paragraph(`Our hiring team has your enquiry for <strong>${esc(args.companyName)}</strong> and will get in touch ${esc(args.contactTime)} to understand what you need.`)}
      ${infoBox([
        { label: 'Reference', value: esc(args.enquiryNumber) },
        { label: 'Company', value: esc(args.companyName) },
        { label: 'Hiring for', value: esc(args.hiringFor) },
      ])}
      ${
        args.callback
          ? successBox(
              `We'll call you on <strong>${esc(args.callback.phone)}</strong>${args.callback.window ? ` (${esc(args.callback.window.toLowerCase())})` : ''}.`
            )
          : ''
      }
      ${paragraph('In the meantime you can compare our employer plans, or reply to this email with anything you would like us to know before we speak.')}
      ${button('See employer plans', args.pricingUrl)}
      ${signature()}
    `,
    `Enquiry ${esc(args.enquiryNumber)} received. We'll be in touch ${esc(args.contactTime)}.`
  ),
  text: `Hi ${args.name || 'there'},\n\nThanks for your hiring enquiry for ${args.companyName} (reference ${args.enquiryNumber}). Our hiring team will get in touch ${args.contactTime}.${args.callback ? `\nWe'll call you on ${args.callback.phone}${args.callback.window ? ` (${args.callback.window.toLowerCase()})` : ''}.` : ''}\n\nEmployer plans: ${args.pricingUrl}\n\nThe Hire Adda Team`,
});

/** To the hiring team: a new enquiry arrived. */
export const hiringEnquiryNewAdmin = (args: {
  enquiryNumber: string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string | null;
  hiringFor: string;
  positions: number | null;
  timeline: string | null;
  services: string[];
  leadScore: number;
  sourceLabel: string;
  enquiryId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/super-admin/hiring-enquiries/${args.enquiryId}`;
  return {
    subject: `[New hiring enquiry] ${args.enquiryNumber}: ${args.companyName}`,
    html: emailLayout(
      `
      ${iconCircle('&#128188;', '#eef2ff')}
      ${heading('New hiring enquiry')}
      ${subtitle(`${esc(args.contactName)} from ${esc(args.companyName)} wants help hiring.`)}
      ${infoBox([
        { label: 'Enquiry', value: esc(args.enquiryNumber) },
        { label: 'Company', value: esc(args.companyName) },
        {
          label: 'Contact',
          value: `${esc(args.contactName)} &lt;${esc(args.email)}&gt;${args.phone ? ` · ${esc(args.phone)}` : ''}`,
        },
        { label: 'Hiring for', value: esc(args.hiringFor) },
        ...(args.positions ? [{ label: 'Positions', value: String(args.positions) }] : []),
        ...(args.timeline ? [{ label: 'Timeline', value: esc(args.timeline) }] : []),
        ...(args.services.length
          ? [{ label: 'Interested in', value: args.services.map(esc).join(', ') }]
          : []),
        { label: 'Lead score', value: `${args.leadScore} / 100` },
        { label: 'Sent from', value: esc(args.sourceLabel) },
      ])}
      ${button('Open the enquiry', url)}
      ${signature()}
    `,
      `${esc(args.companyName)}: new hiring enquiry ${esc(args.enquiryNumber)}`
    ),
    text: `New hiring enquiry ${args.enquiryNumber}\nCompany: ${args.companyName}\nContact: ${args.contactName} <${args.email}>${args.phone ? ` · ${args.phone}` : ''}\nHiring for: ${args.hiringFor}${args.positions ? `\nPositions: ${args.positions}` : ''}${args.timeline ? `\nTimeline: ${args.timeline}` : ''}\nLead score: ${args.leadScore}/100\n\n${url}`,
  };
};

/** To an admin: an enquiry is now theirs. */
export const hiringEnquiryAssigned = (args: {
  agentName: string | null;
  enquiryNumber: string;
  companyName: string;
  contactName: string;
  assignedBy: string | null;
  enquiryId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/super-admin/hiring-enquiries/${args.enquiryId}`;
  return {
    subject: `[Assigned to you] ${args.enquiryNumber}: ${args.companyName}`,
    html: emailLayout(
      `
      ${iconCircle('&#128100;', '#eef2ff')}
      ${heading('A hiring enquiry is yours')}
      ${subtitle(args.assignedBy ? `${esc(args.assignedBy)} assigned it to you.` : 'It was assigned to you automatically.')}
      ${greeting(esc(args.agentName || 'there'))}
      ${infoBox([
        { label: 'Enquiry', value: esc(args.enquiryNumber) },
        { label: 'Company', value: esc(args.companyName) },
        { label: 'Contact', value: esc(args.contactName) },
      ])}
      ${button('Open the enquiry', url)}
      ${signature()}
    `,
      `${esc(args.enquiryNumber)} is assigned to you`
    ),
    text: `Hiring enquiry ${args.enquiryNumber} (${args.companyName}, ${args.contactName}) is assigned to you${args.assignedBy ? ` by ${args.assignedBy}` : ''}.\n\n${url}`,
  };
};

/** To the owner: a follow-up is due, or the first contact is overdue. */
export const hiringEnquiryFollowUpDue = (args: {
  agentName: string | null;
  enquiryNumber: string;
  companyName: string;
  kind: 'follow_up' | 'first_contact';
  dueLabel: string;
  enquiryId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/super-admin/hiring-enquiries/${args.enquiryId}`;
  const firstContact = args.kind === 'first_contact';
  return {
    subject: `[${firstContact ? 'First contact overdue' : 'Follow-up due'}] ${args.enquiryNumber}: ${args.companyName}`,
    html: emailLayout(
      `
      ${iconCircle('&#9200;', BRAND.warningLight)}
      ${heading(firstContact ? 'Nobody has contacted this lead yet' : 'A follow-up is due')}
      ${subtitle(`${esc(args.companyName)} · ${esc(args.enquiryNumber)}`)}
      ${greeting(esc(args.agentName || 'there'))}
      ${warningBox(firstContact ? `The first contact was due by <strong>${esc(args.dueLabel)}</strong>.` : `You planned to follow up by <strong>${esc(args.dueLabel)}</strong>.`)}
      ${button('Open the enquiry', url)}
      ${signature()}
    `,
      `${esc(args.enquiryNumber)}: ${firstContact ? 'first contact overdue' : 'follow-up due'}`
    ),
    text: `${firstContact ? 'First contact overdue' : 'Follow-up due'} for hiring enquiry ${args.enquiryNumber} (${args.companyName}), due ${args.dueLabel}.\n\n${url}`,
  };
};

/** From the hiring team to the enquirer, written on the enquiry page. */
export const hiringEnquiryMessage = (args: {
  name: string | null;
  enquiryNumber: string;
  subject: string;
  messageHtml: string;
  agentName: string | null;
}): EmailTemplate => ({
  subject: `[${args.enquiryNumber}] ${args.subject}`,
  html: emailLayout(
    `
      ${iconCircle('&#128172;', '#eef2ff')}
      ${heading(esc(args.subject))}
      ${subtitle(`About your hiring enquiry ${esc(args.enquiryNumber)}`)}
      ${greeting(esc(args.name || 'there'))}
      ${block(args.messageHtml)}
      ${args.agentName ? smallText(`${esc(args.agentName)}, Hire Adda hiring team`) : ''}
      ${paragraph('Reply to this email to answer.')}
      ${signature()}
    `,
    `About your hiring enquiry ${esc(args.enquiryNumber)}`
  ),
  text: `Hi ${args.name || 'there'},\n\n${toText(args.messageHtml)}\n\n${args.agentName ? `${args.agentName}, Hire Adda hiring team\n` : ''}Reference: ${args.enquiryNumber}. Reply to this email to answer.`,
});
