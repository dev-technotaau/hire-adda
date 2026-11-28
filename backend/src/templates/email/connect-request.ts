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
  infoBox,
} from './_layout';

/** Escapes what people typed (company names, job titles, messages). */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Requests to connect with an anonymous candidate (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md EP4, §9.4;
 * services/anonymous-profile.service.ts).
 */

/** To the candidate: an employer would like to see who they are. */
export const connectRequestEmail = (args: {
  candidateName?: string | null;
  companyName: string;
  jobTitle?: string | null;
  message?: string | null;
  requestsUrl: string;
}): EmailTemplate => {
  const details: Array<{ label: string; value: string }> = [
    { label: 'Company', value: esc(args.companyName) },
  ];
  if (args.jobTitle) details.push({ label: 'For the job', value: esc(args.jobTitle) });
  if (args.message) {
    const text = args.message.length > 300 ? `${args.message.slice(0, 297)}...` : args.message;
    details.push({ label: 'Their message', value: esc(text) });
  }
  return {
    subject: `${args.companyName} would like to connect with you`,
    html: emailLayout(`
      ${iconCircle('&#129309;', '#eff6ff')}
      ${heading('An employer wants to connect')}
      ${subtitle('Your profile is anonymous: they don’t know who you are yet.')}
      ${greeting(esc(args.candidateName || 'there'))}
      ${paragraph(
        `<strong>${esc(args.companyName)}</strong> saw your experience and skills and would like to see your full profile.`
      )}
      ${infoBox(details)}
      ${paragraph(
        'Accept, and they see your name, profile and contact details. Decline, and they still won’t know who you are.'
      )}
      ${button('Answer the request', args.requestsUrl)}
      ${smallText('You can turn your anonymous profile off at any time in your settings.')}
      ${signature()}
    `),
    text: `${args.companyName} would like to connect with you on Hire Adda. Accept to let them see who you are, or decline: they still won't know. Answer here: ${args.requestsUrl}`,
  };
};

/** To the employer: the candidate answered their request. */
export const connectAnsweredEmail = (args: {
  recipientName?: string | null;
  /** Their name when they accepted; the stand-in ("Data Analyst · 6 years") when they declined */
  candidateName: string;
  accepted: boolean;
  /** The contact unlock went through from the company's credits */
  unlocked: boolean;
  profileUrl: string;
}): EmailTemplate => {
  const name = esc(args.candidateName);
  const body = args.accepted
    ? args.unlocked
      ? `<strong>${name}</strong> accepted your request to connect. Their profile and contact details are open to you now; one contact unlock was used from your plan.`
      : `<strong>${name}</strong> accepted your request to connect. You can see their profile now; unlock their contact details when you’re ready.`
    : `<strong>${name}</strong> declined your request to connect. Nothing was spent.`;
  return {
    subject: args.accepted
      ? `${args.candidateName} accepted your request to connect`
      : 'Your request to connect was declined',
    html: emailLayout(`
      ${iconCircle(args.accepted ? '&#9989;' : '&#128172;', args.accepted ? '#ecfdf5' : '#f8fafc')}
      ${heading(args.accepted ? 'Request to connect accepted' : 'Request to connect declined')}
      ${greeting(esc(args.recipientName || 'there'))}
      ${paragraph(body)}
      ${args.accepted ? button('Open their profile', args.profileUrl) : ''}
      ${signature()}
    `),
    text: args.accepted
      ? `${args.candidateName} accepted your request to connect on Hire Adda. Open their profile: ${args.profileUrl}`
      : `${args.candidateName} declined your request to connect on Hire Adda. Nothing was spent.`,
  };
};
