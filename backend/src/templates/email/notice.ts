import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  paragraph,
  greeting,
  signature,
  button,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * A message staff send people from User Management (the bulk "Notify"
 * action): in-app and by email. It listed email as a channel and sent none
 * until 11 Nov 2026. The title and message are typed by staff, so they are
 * escaped, and line breaks are kept.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ICONS: Record<string, [emoji: string, background: string]> = {
  INFO: ['&#128172;', BRAND.bgMuted],
  SUCCESS: ['&#9989;', BRAND.successLight],
  WARNING: ['&#9888;&#65039;', BRAND.warningLight],
  ERROR: ['&#10071;', BRAND.errorLight],
};

export const platformNoticeEmail = (args: {
  name: string;
  title: string;
  message: string;
  /** INFO, SUCCESS, WARNING or ERROR, as the notification's own type */
  type?: string;
}): EmailTemplate => {
  const [emoji, background] = ICONS[args.type ?? 'INFO'] ?? ICONS.INFO;
  const body = esc(args.message).replace(/\r?\n/g, '<br>');
  return {
    subject: args.title,
    html: emailLayout(
      `
        ${iconCircle(emoji, background)}
        ${heading(esc(args.title))}
        ${greeting(esc(args.name))}
        ${paragraph(body)}
        ${button('Open Hire Adda', `${BRAND.url}/notifications`)}
        ${smallText('The Hire Adda team sent you this message. It is also in your notifications.')}
        ${signature()}
    `,
      esc(args.title)
    ),
    text: `Hi ${args.name}, ${args.title}\n\n${args.message}\n\n${BRAND.url}/notifications`,
  };
};
