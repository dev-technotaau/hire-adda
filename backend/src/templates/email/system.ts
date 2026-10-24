import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  infoBox,
  dangerBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * Operations alerts to the platform's own super-admin address
 * (SUPER_ADMIN_EMAIL), sent directly rather than through a user's
 * notification preferences.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** An automated backup failed with no retry left. `error` has its credentials removed. */
export const backupFailedEmail = (args: {
  type: string;
  error: string;
  /** When it failed, as shown to the reader */
  time: string;
}): EmailTemplate => ({
  subject: `Backup failed: ${args.type}`,
  html: emailLayout(
    `
    ${iconCircle('&#9888;&#65039;', BRAND.errorLight)}
    ${heading('Backup failed')}
    ${subtitle(`The automated ${esc(args.type)} backup failed after its last retry.`)}
    ${infoBox([
      { label: 'Backup', value: esc(args.type) },
      { label: 'Failed at', value: esc(args.time) },
    ])}
    ${dangerBox('No new backup was stored, so the latest good one is older than usual. The next scheduled backup will try again.')}
    ${paragraph('<strong>Error</strong>')}
    <pre style="margin:0 0 20px 0;padding:14px 16px;background-color:${BRAND.bgMuted};border:1px solid ${BRAND.border};border-radius:8px;font-family:'Courier New',Courier,monospace;font-size:12px;line-height:1.5;color:${BRAND.text};white-space:pre-wrap;word-break:break-word;">${esc(args.error)}</pre>
    ${smallText('Database credentials are removed from this message before it is sent.')}
  `,
    `The automated ${esc(args.type)} backup failed.`
  ),
  text: `The automated ${args.type} backup failed at ${args.time}, after its last retry. The next scheduled backup will try again.\n\n${args.error}`,
});
