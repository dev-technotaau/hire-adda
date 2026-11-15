import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  paragraph,
  greeting,
  signature,
  button,
  smallText,
  BRAND,
} from './_layout';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A message an agent or the bot sent on WhatsApp could not be delivered, to a
 * Hire Adda user (services/whatsapp-fallback-email.ts, when the WhatsApp
 * setting is on): the message itself when it was text, and how to reply. At
 * most one a day per person.
 */
export const whatsappUndeliveredEmail = (args: {
  name: string;
  /** The message, when it was text */
  text: string | null;
}): EmailTemplate => {
  const text = args.text?.trim() || null;
  const quote = text
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px 0;"><tr><td style="padding:14px 16px;background:${BRAND.bgMuted};border-left:4px solid ${BRAND.primary};border-radius:6px;font-size:15px;color:${BRAND.text};line-height:1.6;">${esc(text).replace(/\n/g, '<br>')}</td></tr></table>`
    : '';
  return {
    subject: 'A message from Hire Adda that WhatsApp could not deliver',
    html: emailLayout(
      `
        ${heading('We tried to reach you on WhatsApp')}
        ${greeting(esc(args.name))}
        ${paragraph(
          text
            ? 'We sent you this message on WhatsApp, but it could not be delivered:'
            : 'We sent you a message on WhatsApp, but it could not be delivered.'
        )}
        ${quote}
        ${paragraph('To reply, message us on WhatsApp, or sign in to Hire Adda.')}
        ${button('Open Hire Adda', BRAND.url)}
        ${smallText('We send this at most once a day, and only when a WhatsApp message to you does not arrive.')}
        ${signature()}
    `,
      'A message we sent you on WhatsApp could not be delivered.'
    ),
    text: text
      ? `Hi ${args.name}, we sent you this message on WhatsApp, but it could not be delivered:\n\n${text}\n\nTo reply, message us on WhatsApp or sign in: ${BRAND.url}`
      : `Hi ${args.name}, we sent you a message on WhatsApp, but it could not be delivered. To reply, message us on WhatsApp or sign in: ${BRAND.url}`,
  };
};
