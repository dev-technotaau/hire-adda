import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  otpBlock,
  infoBox,
  successBox,
  warningBox,
  dangerBox,
  iconCircle,
  smallText,
  divider,
  BRAND,
} from './_layout';

/**
 * Company claim emails: to the claimant at each step, to the previous holder
 * of a registered company's account when a verified claim takes it over, and
 * to reviewers when a claim needs them. Everything a person typed is escaped.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "23 October 2026" in India time. */
const longDate = (d: Date) =>
  d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

export const claimReceivedEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
}): EmailTemplate => ({
  subject: `We received your claim for ${args.companyName} — ${args.reference}`,
  html: emailLayout(
    `
    ${iconCircle('&#128203;', '#eef2ff')}
    ${heading('We received your claim')}
    ${subtitle(`Thank you for claiming ${esc(args.companyName)} on Hire Adda.`)}
    ${greeting(esc(args.name))}
    ${paragraph('Our team now checks your details and documents. This usually takes 1–3 working days. We email you as soon as there is a decision, or if we need anything else from you.')}
    ${infoBox([
      { label: 'Company', value: esc(args.companyName) },
      { label: 'Claim reference', value: esc(args.reference) },
    ])}
    ${paragraph('Keep this reference: quote it if you write to us.')}
    ${warningBox(`If you didn't submit this claim, tell us at <a href="mailto:${BRAND.supportEmail}" style="color:#92400e;font-weight:600;">${BRAND.supportEmail}</a> and we'll close it.`)}
    ${signature()}
  `,
    `Your claim ${args.reference} for ${esc(args.companyName)} is being reviewed.`
  ),
  text: `We received your claim for ${args.companyName} (reference ${args.reference}). Our team checks your details and documents, usually within 1–3 working days, and emails you with the decision or if anything else is needed. If you didn't submit this claim, write to ${BRAND.supportEmail}.`,
});

export const claimInfoRequestedEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
  message: string;
  items: Array<{ type: 'DOCUMENT' | 'TEXT'; label: string; hint?: string | null }>;
  link: string;
  expiresAt: Date;
}): EmailTemplate => {
  const list = args.items
    .map(
      (i) =>
        `<li style="margin:0 0 8px 0;"><strong>${esc(i.label)}</strong> <span style="color:${BRAND.textSecondary};">(${i.type === 'DOCUMENT' ? 'document' : 'answer'})</span>${i.hint ? `<br><span style="color:${BRAND.textSecondary};font-size:13px;">${esc(i.hint)}</span>` : ''}</li>`
    )
    .join('');
  return {
    subject: `Action needed: more information for your claim ${args.reference}`,
    html: emailLayout(
      `
      ${iconCircle('&#128221;', '#fff7ed')}
      ${heading('We need a little more')}
      ${subtitle(`To finish checking your claim for ${esc(args.companyName)}.`)}
      ${greeting(esc(args.name))}
      ${paragraph(multiline(args.message))}
      <ul style="margin:0 0 20px 20px;padding:0;font-size:15px;color:#374151;line-height:1.6;">${list}</ul>
      ${button('Send the information', args.link)}
      ${warningBox(`This link works until <strong>${longDate(args.expiresAt)}</strong>. After that the claim closes and you would need to submit a new one.`)}
      ${infoBox([{ label: 'Claim reference', value: esc(args.reference) }])}
      ${signature()}
    `,
      `We need more information for your claim ${args.reference}.`
    ),
    text: `We need more information for your claim ${args.reference} (${args.companyName}).\n\n${args.message}\n\n${args.items.map((i) => `- ${i.label} (${i.type === 'DOCUMENT' ? 'document' : 'answer'})${i.hint ? `: ${i.hint}` : ''}`).join('\n')}\n\nSend it here before ${longDate(args.expiresAt)}: ${args.link}`,
  };
};

export const claimResubmittedEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
}): EmailTemplate => ({
  subject: `We received the information for your claim ${args.reference}`,
  html: emailLayout(
    `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading('Thank you')}
    ${subtitle(`Your claim for ${esc(args.companyName)} is back with our team.`)}
    ${greeting(esc(args.name))}
    ${paragraph('We received the information you sent and will email you once we have checked it.')}
    ${infoBox([{ label: 'Claim reference', value: esc(args.reference) }])}
    ${signature()}
  `,
    `Your claim ${args.reference} is back with our team.`
  ),
  text: `We received the information for your claim ${args.reference} (${args.companyName}) and will email you once we have checked it.`,
});

export const claimApprovedEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
  link: string;
  expiresAt: Date;
  message?: string | null;
  /** A registered company's account: its sign-in passes to the claimant */
  takeover: boolean;
}): EmailTemplate => ({
  subject: `Approved: set up ${args.companyName} on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#127881;', '#ecfdf5')}
    ${heading('Your claim is approved')}
    ${subtitle(`${esc(args.companyName)} is ready for you on Hire Adda.`)}
    ${greeting(esc(args.name))}
    ${successBox(`We checked your documents and approved your claim for <strong>${esc(args.companyName)}</strong>. Once you set up the account, the company page shows the <strong>Verified</strong> badge.`)}
    ${args.message ? paragraph(multiline(args.message)) : ''}
    ${paragraph(
      args.takeover
        ? "Set the company's sign-in email (we confirm it with a code), mobile number and password. The company's existing account then passes to you, and everyone signed in to it now is signed out."
        : "Set up the company's sign-in: your email (we confirm it with a code), mobile number and password."
    )}
    ${button('Set up the account', args.link, BRAND.success)}
    ${warningBox(`This link is for you only and works until <strong>${longDate(args.expiresAt)}</strong>. Don't forward it.`)}
    ${infoBox([{ label: 'Claim reference', value: esc(args.reference) }])}
    ${signature()}
  `,
    `Your claim for ${esc(args.companyName)} is approved. Set up the account.`
  ),
  text: `Your claim ${args.reference} for ${args.companyName} is approved.${args.message ? `\n\n${args.message}` : ''}\n\nSet up the account before ${longDate(args.expiresAt)}: ${args.link}\n\nThis link is for you only; don't forward it.`,
});

export const claimRejectedEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
  reason: string;
}): EmailTemplate => ({
  subject: `Your claim ${args.reference} was not approved`,
  html: emailLayout(
    `
    ${iconCircle('&#128269;', '#fef2f2')}
    ${heading('Your claim was not approved')}
    ${subtitle(`We couldn't confirm your claim for ${esc(args.companyName)}.`)}
    ${greeting(esc(args.name))}
    ${dangerBox(multiline(args.reason))}
    ${paragraph(`If you can address this, you are welcome to submit a new claim from the company's page. Questions? Write to <a href="mailto:${BRAND.supportEmail}" style="color:${BRAND.primary};">${BRAND.supportEmail}</a> with your claim reference.`)}
    ${infoBox([{ label: 'Claim reference', value: esc(args.reference) }])}
    ${signature()}
  `,
    `Your claim ${args.reference} was not approved.`
  ),
  text: `Your claim ${args.reference} for ${args.companyName} was not approved.\n\nReason: ${args.reason}\n\nYou can submit a new claim from the company's page. Questions: ${BRAND.supportEmail}`,
});

export const claimExpiredEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
  stage: 'info' | 'onboarding';
}): EmailTemplate => ({
  subject: `Your claim ${args.reference} has expired`,
  html: emailLayout(
    `
    ${iconCircle('&#9203;', '#f3f4f6')}
    ${heading('Your claim has expired')}
    ${subtitle(`Claim for ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(
      args.stage === 'info'
        ? "We didn't receive the information we asked for in time, so the claim is closed."
        : "The account wasn't set up in time after we approved the claim, so the claim is closed."
    )}
    ${paragraph("You can submit a new claim from the company's page whenever you are ready.")}
    ${infoBox([{ label: 'Claim reference', value: esc(args.reference) }])}
    ${signature()}
  `,
    `Your claim ${args.reference} has expired.`
  ),
  text: `Your claim ${args.reference} for ${args.companyName} has expired. You can submit a new claim from the company's page.`,
});

export const claimCancelledEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
}): EmailTemplate => ({
  subject: `Your claim ${args.reference} is closed`,
  html: emailLayout(
    `
    ${iconCircle('&#128274;', '#f3f4f6')}
    ${heading('Your claim is closed')}
    ${subtitle(`Claim for ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`${esc(args.companyName)} has been claimed and verified by its representative, so we closed your claim.`)}
    ${paragraph(`If you believe this is a mistake, write to <a href="mailto:${BRAND.supportEmail}" style="color:${BRAND.primary};">${BRAND.supportEmail}</a> with your claim reference.`)}
    ${infoBox([{ label: 'Claim reference', value: esc(args.reference) }])}
    ${signature()}
  `,
    `Your claim ${args.reference} is closed.`
  ),
  text: `Your claim ${args.reference} is closed: ${args.companyName} has been claimed and verified by its representative. If you believe this is a mistake, write to ${BRAND.supportEmail}.`,
});

export const claimOtpEmail = (args: {
  otp: string;
  companyName: string;
  minutes: number;
}): EmailTemplate => ({
  subject: `Your code to set up ${args.companyName} on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#9993;', '#eef2ff')}
    ${heading('Confirm your email')}
    ${subtitle(`You are setting up ${esc(args.companyName)} on Hire Adda.`)}
    ${paragraph('Enter this code on the set-up page:')}
    ${otpBlock(esc(args.otp))}
    ${warningBox(`This code expires in <strong>${args.minutes} minutes</strong>. Never share it with anyone, including Hire Adda staff.`)}
    ${paragraph("If you aren't setting up a company on Hire Adda, ignore this email.")}
    ${signature()}
  `,
    `Your Hire Adda code is ${args.otp}`
  ),
  text: `Your code to set up ${args.companyName} on Hire Adda is ${args.otp}. It expires in ${args.minutes} minutes. Never share it with anyone.`,
});

export const claimCompletedEmail = (args: {
  name: string;
  companyName: string;
  dashboardUrl: string;
  companyUrl: string | null;
}): EmailTemplate => ({
  subject: `Welcome to Hire Adda — ${args.companyName} is now yours`,
  html: emailLayout(
    `
    ${iconCircle('&#127881;', '#ecfdf5')}
    ${heading(`${esc(args.companyName)} is now yours`)}
    ${subtitle('Your company account is set up and verified.')}
    ${greeting(esc(args.name))}
    ${successBox(`Your claim is complete. <strong>${esc(args.companyName)}</strong> now shows the <strong>Verified</strong> badge on Hire Adda.`)}
    ${paragraph('Next: complete the company profile, post your first job and start receiving applications.')}
    ${button('Open your dashboard', args.dashboardUrl)}
    ${args.companyUrl ? smallText(`Your company page: <a href="${args.companyUrl}" style="color:${BRAND.primary};">${args.companyUrl}</a>`) : ''}
    ${divider()}
    ${smallText("If you didn't set up this account, write to us at once at " + BRAND.supportEmail + '.')}
    ${signature()}
  `,
    `${esc(args.companyName)} is now yours on Hire Adda.`
  ),
  text: `Your claim is complete: ${args.companyName} is now yours on Hire Adda and shows the Verified badge. Open your dashboard: ${args.dashboardUrl}${args.companyUrl ? `\nYour company page: ${args.companyUrl}` : ''}`,
});

/** To the previous holder of a registered company's account, at its old email. */
export const claimAccountTakenOverEmail = (args: {
  name: string;
  companyName: string;
  reference: string;
}): EmailTemplate => ({
  subject: `Your Hire Adda account for ${args.companyName} was handed to its verified representative`,
  html: emailLayout(
    `
    ${iconCircle('&#128272;', '#fef2f2')}
    ${heading('Account handed over')}
    ${subtitle(`Hire Adda account for ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`A representative of <strong>${esc(args.companyName)}</strong> proved, with the company's registration documents, that they are authorised to act for it. The company's Hire Adda account now signs in with their email, mobile number and password, and every session on it has been signed out.`)}
    ${dangerBox(`If you believe this is wrong, write to <a href="mailto:${BRAND.supportEmail}" style="color:#991b1b;font-weight:600;">${BRAND.supportEmail}</a> straight away and quote <strong>${esc(args.reference)}</strong>.`)}
    ${signature()}
  `,
    `The Hire Adda account for ${esc(args.companyName)} was handed to its verified representative.`
  ),
  text: `A verified representative of ${args.companyName} has taken over the company's Hire Adda account (claim ${args.reference}). It now signs in with their email, mobile number and password, and every session on it has been signed out. If you believe this is wrong, write to ${BRAND.supportEmail} straight away.`,
});

/** To reviewers: a claim, or the claimant's answer to an information request, needs them. */
export const adminClaimEmail = (args: {
  companyName: string;
  claimantName: string;
  reference: string;
  link: string;
  resubmission: boolean;
}): EmailTemplate => ({
  subject: args.resubmission
    ? `Claim ${args.reference}: the claimant sent the information`
    : `New company claim ${args.reference}: ${args.companyName}`,
  html: emailLayout(
    `
    ${iconCircle('&#128203;', '#eef2ff')}
    ${heading(args.resubmission ? 'Information received' : 'New company claim')}
    ${subtitle(args.resubmission ? 'A claimant answered your request.' : 'A claim is waiting for review.')}
    ${infoBox([
      { label: 'Company', value: esc(args.companyName) },
      { label: 'Claimant', value: esc(args.claimantName) },
      { label: 'Reference', value: esc(args.reference) },
    ])}
    ${button('Review the claim', args.link)}
    ${smallText('Documents open only in the console, for reviewers who may see them.')}
  `,
    args.resubmission
      ? `Claim ${args.reference}: information received`
      : `New company claim ${args.reference}`
  ),
  text: `${args.resubmission ? 'Information received for claim' : 'New company claim'} ${args.reference}: ${args.companyName}, by ${args.claimantName}. Review it: ${args.link}`,
});
