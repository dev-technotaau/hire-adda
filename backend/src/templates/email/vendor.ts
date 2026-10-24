import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  smallText,
  iconCircle,
  divider,
  BRAND,
} from './_layout';

/** Escapes what employers and vendors typed (names, job titles, messages). */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Local helper: renders a quoted-block — doing it inline avoids overloading
// `infoBox` (which is structured `{label, value}` pairs).
const quoteBlock = (text: string): string => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">
  <tr>
    <td style="padding:14px 18px;background-color:#f0fdf4;border-radius:10px;border-left:4px solid #10B981;">
      <p style="margin:0;font-size:14px;color:#065F46;line-height:1.65;font-style:italic;">${text}</p>
    </td>
  </tr>
</table>`;

/**
 * Vendor-side notification — sent when an employer sends a hiring lead
 * via the public vendor directory. The recipient is another employer
 * with the Vendor Connect add-on; they click through to the vendor lead
 * inbox in their employer account (/employer/vendor/leads) to respond.
 */
export const vendorNewLeadEmail = (args: {
  recipientName?: string;
  employerName?: string;
  jobTitle?: string;
  requirementPreview: string;
  inboxUrl: string;
}): EmailTemplate => {
  const preview =
    args.requirementPreview.length > 220
      ? args.requirementPreview.slice(0, 217) + '...'
      : args.requirementPreview;

  return {
    subject: `New hiring lead${args.jobTitle ? ` — ${args.jobTitle}` : ''} on Hire Adda`,
    html: emailLayout(`
      ${iconCircle('&#128231;', '#ecfdf5')}
      ${heading('New hiring lead')}
      ${subtitle(args.jobTitle ? esc(args.jobTitle) : 'An employer is looking for your help.')}
      ${greeting(esc(args.recipientName ?? 'there'))}
      ${paragraph(
        args.employerName
          ? `<strong>${esc(args.employerName)}</strong> has sent you a new hiring lead via your Hire Adda vendor profile.`
          : 'You have a new hiring lead waiting in the vendor lead inbox of your Hire Adda employer account.'
      )}
      ${quoteBlock(`"${esc(preview)}"`)}
      ${button('Open lead inbox', args.inboxUrl)}
      ${smallText('Tip: respond within 24 hours — fast vendors see 3× higher conversion.')}
      ${signature()}
    `),
    text: `New hiring lead${args.jobTitle ? ` for ${args.jobTitle}` : ''} on Hire Adda. Open your inbox: ${args.inboxUrl}`,
  };
};

/**
 * Employer-side notification — a recruitment partner accepted, declined or
 * answered the hiring requirement the employer sent them.
 */
export const vendorLeadResponseEmail = (args: {
  vendorName: string;
  verb: 'accepted' | 'declined' | 'responded to';
  jobTitle?: string | null;
  responseText?: string | null;
  requestsUrl: string;
}): EmailTemplate => {
  const roleRef = args.jobTitle ? ` for ${args.jobTitle}` : '';
  return {
    subject: `${args.vendorName} ${args.verb} your hiring request`,
    html: emailLayout(
      `
      ${iconCircle(args.verb === 'declined' ? '&#128172;' : '&#129309;', '#ecfdf5')}
      ${heading(`${esc(args.vendorName)} ${args.verb} your request`)}
      ${subtitle(args.jobTitle ? esc(args.jobTitle) : 'Your hiring requirement')}
      ${paragraph(`Your hiring requirement${esc(roleRef)} just got a response from a recruitment partner.`)}
      ${args.responseText ? quoteBlock(`"${esc(args.responseText).replace(/\r?\n/g, '<br>')}"`) : ''}
      ${button('View your requests', args.requestsUrl)}
      ${signature()}
    `,
      `${esc(args.vendorName)} ${args.verb} your hiring request.`
    ),
    text: `${args.vendorName} ${args.verb} your hiring requirement${roleRef}.${args.responseText ? `\n\n"${args.responseText}"` : ''}\n\n${args.requestsUrl}`,
  };
};

/**
 * Employer-side heads-up — a recruitment partner opened the employer's
 * contact details on the vendor job board and may get in touch.
 */
export const vendorContactRevealedEmail = (args: {
  vendorName: string;
  jobTitle?: string | null;
  vendorUrl: string;
  settingsUrl: string;
}): EmailTemplate => {
  const jobRef = args.jobTitle ? ` for "${args.jobTitle}"` : '';
  return {
    subject: `${args.vendorName} viewed your hiring contact details`,
    html: emailLayout(
      `
      ${iconCircle('&#128065;', '#eef2ff')}
      ${heading('A recruitment partner may reach out')}
      ${paragraph(`<strong>${esc(args.vendorName)}</strong>, a recruitment partner on Hire Adda, accessed your contact details${esc(jobRef)} and may contact you to help fill the role.`)}
      ${button('View their profile', args.vendorUrl)}
      ${divider()}
      ${smallText(`You can manage these alerts in your <a href="${args.settingsUrl}" style="color:${BRAND.textSecondary};text-decoration:underline;">notification settings</a>.`)}
      ${signature()}
    `,
      `${esc(args.vendorName)} viewed your hiring contact details.`
    ),
    text: `${args.vendorName}, a recruitment partner, accessed your contact details${jobRef} and may reach out to help you hire.\n\nView their profile: ${args.vendorUrl}`,
  };
};
