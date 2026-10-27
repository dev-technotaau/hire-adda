import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  signature,
  infoBox,
  divider,
  iconCircle,
  smallText,
  button,
  BRAND,
} from './_layout';

// ===============================
// Contact Form Email Template
// ===============================

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A submission to POST /contact, sent to the support inbox. The same
 * submission opens a help desk ticket (`ticketNumber`/`ticketId` when it
 * did), which is where it should be answered.
 */
export const contactFormSubmission = (
  name: string,
  email: string,
  subject: string,
  message: string,
  messageId: string,
  ticket?: { ticketNumber: string; ticketId: string } | null
): EmailTemplate => ({
  subject: `[Contact Form] ${subject} — from ${name}`,
  html: emailLayout(
    `
        ${iconCircle('&#128233;', '#eef2ff')}
        ${heading('New Contact Form Submission')}
        ${subtitle(`${esc(name)} has submitted a message via the contact form.`)}
        ${infoBox([
          { label: 'Name', value: esc(name) },
          {
            label: 'Email',
            value: `<a href="mailto:${esc(email)}" style="color:${BRAND.primary};">${esc(email)}</a>`,
          },
          { label: 'Subject', value: esc(subject) },
          ...(ticket ? [{ label: 'Ticket', value: esc(ticket.ticketNumber) }] : []),
        ])}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;">
          <tr>
            <td style="padding:16px 20px;background-color:${BRAND.bgMuted};border-radius:10px;border-left:3px solid ${BRAND.primary};">
              <p style="margin:0;font-size:14px;color:${BRAND.text};line-height:1.7;white-space:pre-wrap;">${esc(message).replace(/\n/g, '<br />')}</p>
            </td>
          </tr>
        </table>
        ${ticket ? button('Answer on the ticket', `${BRAND.url}/admin/tickets/${ticket.ticketId}`) : ''}
        ${divider()}
        ${smallText(`Message ID: ${esc(messageId)}`)}
        ${ticket ? paragraph('Replies sent from the ticket reach the sender and keep the history in one place.') : paragraph(`Reply directly to <a href="mailto:${esc(email)}" style="color:${BRAND.primary};font-weight:500;">${esc(email)}</a> to respond.`)}
        ${signature()}
    `,
    `New contact form submission from ${esc(name)}: ${esc(subject)}`
  ),
  text: `New Contact Form Submission\n\nName: ${name}\nEmail: ${email}\nSubject: ${subject}${ticket ? `\nTicket: ${ticket.ticketNumber}` : ''}\n\n${message}\n\nMessage ID: ${messageId}${ticket ? `\nAnswer on the ticket: ${BRAND.url}/admin/tickets/${ticket.ticketId}` : ''}`,
});
