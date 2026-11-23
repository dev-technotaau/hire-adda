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
 * Employer-side heads-up: a recruitment partner on Vendor Connect connected
 * with the company, unlocking its contact details (22 Nov 2026: per company,
 * from the employer marketplace or one of its jobs on the job board). Names
 * the partner, links to its profile while that is listed, and says where to
 * leave the marketplace. Never carries the employer's own contact details.
 */
export const vendorContactRevealedEmail = (args: {
  vendorName: string;
  /** The job the partner was looking at, when it connected from the job board */
  jobTitle?: string | null;
  /** The partner's public profile; null while it isn't listed */
  vendorUrl?: string | null;
  /** Where the employer can leave the vendor marketplace (company profile, Contact) */
  marketplaceUrl?: string | null;
  settingsUrl: string;
}): EmailTemplate => {
  const jobRef = args.jobTitle ? ` while looking at your job "${args.jobTitle}"` : '';
  const link = (href: string, label: string) =>
    `<a href="${href}" style="color:${BRAND.textSecondary};text-decoration:underline;">${label}</a>`;
  return {
    subject: `${args.vendorName} connected with your company on Hire Adda`,
    html: emailLayout(
      `
      ${iconCircle('&#129309;', '#eef2ff')}
      ${heading('A recruitment partner may reach out')}
      ${paragraph(`<strong>${esc(args.vendorName)}</strong>, a recruitment partner on Hire Adda, unlocked your company's contact details${esc(jobRef)} and may contact you to help you hire.`)}
      ${args.vendorUrl ? button('View their profile', args.vendorUrl) : ''}
      ${divider()}
      ${args.marketplaceUrl ? smallText(`Recruitment partners find your company in the Hire Adda vendor marketplace. To leave it, turn off "Let recruitment vendors find and contact your company" in your ${link(args.marketplaceUrl, 'company profile')}.`) : ''}
      ${smallText(`You can manage these alerts in your ${link(args.settingsUrl, 'notification settings')}.`)}
      ${signature()}
    `,
      `${esc(args.vendorName)} connected with your company.`
    ),
    text:
      `${args.vendorName}, a recruitment partner on Hire Adda, unlocked your company's contact details${jobRef} and may reach out to help you hire.` +
      (args.vendorUrl ? `\n\nView their profile: ${args.vendorUrl}` : '') +
      (args.marketplaceUrl
        ? `\n\nTo leave the vendor marketplace, turn it off in your company profile: ${args.marketplaceUrl}`
        : ''),
  };
};

/**
 * Employer-side follow-up — a month after a recruitment partner accepted the
 * employer's request: did they hire through them? The answer is given on the
 * requests page (a hire is recorded for the partner, then a review is asked).
 */
export const vendorHireFollowUpEmail = (args: {
  recipientName?: string;
  vendorName: string;
  jobTitle?: string | null;
  requestsUrl: string;
}): EmailTemplate => {
  const roleRef = args.jobTitle ? ` for ${args.jobTitle}` : '';
  return {
    subject: `Did you hire through ${args.vendorName}?`,
    html: emailLayout(
      `
      ${iconCircle('&#129309;', '#ecfdf5')}
      ${heading(`Did you hire through ${esc(args.vendorName)}?`)}
      ${subtitle(args.jobTitle ? esc(args.jobTitle) : 'Your hiring request')}
      ${greeting(esc(args.recipientName ?? 'there'))}
      ${paragraph(`About a month ago <strong>${esc(args.vendorName)}</strong> accepted your hiring request${esc(roleRef)}. Did it end in a hire?`)}
      ${paragraph('Tell us with one click on your requests page. A hire counts on the partner&rsquo;s profile, so other employers can see who delivers, and you can leave them a review.')}
      ${button('Tell us how it went', args.requestsUrl)}
      ${smallText('Still working with them? Choose &ldquo;Not yet&rdquo; and we&rsquo;ll ask again in a month.')}
      ${signature()}
    `,
      `Did you hire through ${esc(args.vendorName)}?`
    ),
    text: `About a month ago ${args.vendorName} accepted your hiring request${roleRef}. Did you hire through them? Tell us on your requests page: ${args.requestsUrl}\n\nStill working with them? Choose "Not yet" and we'll ask again in a month.`,
  };
};

/**
 * Vendor-side notice — an employer recorded a hire through the vendor. It
 * counts on the vendor's public profile.
 */
export const vendorPlacementEmail = (args: {
  recipientName?: string;
  employerName: string;
  jobTitle?: string | null;
  leadsUrl: string;
  profileUrl: string;
}): EmailTemplate => {
  const roleRef = args.jobTitle ? ` for ${args.jobTitle}` : '';
  return {
    subject: `${args.employerName} hired through you on Hire Adda`,
    html: emailLayout(
      `
      ${iconCircle('&#127881;', '#ecfdf5')}
      ${heading('A hire through you was recorded')}
      ${subtitle(args.jobTitle ? esc(args.jobTitle) : 'Recruitment partner')}
      ${greeting(esc(args.recipientName ?? 'there'))}
      ${paragraph(`<strong>${esc(args.employerName)}</strong> says they hired through you${esc(roleRef)}. Well done.`)}
      ${paragraph(`It now counts on <a href="${args.profileUrl}" style="color:${BRAND.textSecondary};text-decoration:underline;">your public profile</a>, where employers choosing a partner see it.`)}
      ${button('Open your lead inbox', args.leadsUrl)}
      ${signature()}
    `,
      `${esc(args.employerName)} hired through you.`
    ),
    text: `${args.employerName} says they hired through you${roleRef}. It now counts on your public profile: ${args.profileUrl}\n\nYour lead inbox: ${args.leadsUrl}`,
  };
};
