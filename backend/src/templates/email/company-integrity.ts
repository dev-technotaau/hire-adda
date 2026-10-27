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
  dangerBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * Company integrity emails: requests to join a company's team and their
 * answer, the alert a verified company gets when someone registers under its
 * name, the notices a held or restricted company gets, reviewers' alerts and
 * the receipt for a report. Everything a person typed is escaped.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

/** "23 October 2026" in India time. */
const longDate = (d: Date) =>
  d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

const ROLE_LABEL: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  RECRUITER: 'Recruiter',
  HIRING_MANAGER: 'Hiring Manager',
  BILLING_MANAGER: 'Billing Manager',
  VIEWER: 'Viewer',
};

const roleLabel = (role: string) => ROLE_LABEL[role] ?? role;

/** "an" before "Admin", "a" before "Recruiter". */
const articleFor = (label: string) => (/^[aeiou]/i.test(label) ? 'an' : 'a');

const supportLink = `<a href="mailto:${BRAND.supportEmail}" style="color:#92400e;font-weight:600;">${BRAND.supportEmail}</a>`;

// ── Join requests ───────────────────────────────────────────────────────

export const joinRequestReceivedEmail = (args: {
  name: string;
  companyName: string;
  requesterName: string;
  requesterEmail: string;
  message?: string | null;
  link: string;
  expiresAt: Date;
}): EmailTemplate => ({
  subject: `${args.requesterName} asked to join ${args.companyName} on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#128101;', '#eef2ff')}
    ${heading('A request to join your team')}
    ${subtitle(`Someone wants to hire for ${esc(args.companyName)} with you, instead of creating a second company profile.`)}
    ${greeting(esc(args.name))}
    ${infoBox([
      { label: 'Name', value: esc(args.requesterName) },
      { label: 'Email', value: esc(args.requesterEmail) },
    ])}
    ${args.message ? paragraph(`<em>“${multiline(args.message)}”</em>`) : ''}
    ${paragraph("Approve it if this person works with you: they join your team and post jobs for your company. If you don't know them, decline it.")}
    ${button('Review the request', args.link)}
    ${smallText(`The request stays open until ${longDate(args.expiresAt)}.`)}
    ${signature()}
  `,
    `${args.requesterName} asked to join ${args.companyName}.`
  ),
  text: `${args.requesterName} (${args.requesterEmail}) asked to join ${args.companyName} on Hire Adda.${args.message ? `\n\n"${args.message}"` : ''}\n\nApprove it if this person works with you; decline it if you don't know them: ${args.link}\nThe request stays open until ${longDate(args.expiresAt)}.`,
});

export const joinRequestApprovedEmail = (args: {
  name: string;
  companyName: string;
  role: string;
  note?: string | null;
  dashboardUrl: string;
}): EmailTemplate => {
  const role = roleLabel(args.role);
  const article = articleFor(role);
  return {
    subject: `You joined ${args.companyName} on Hire Adda`,
    html: emailLayout(
      `
    ${iconCircle('&#127881;', '#ecfdf5')}
    ${heading("You're on the team")}
    ${subtitle(`${esc(args.companyName)} approved your request.`)}
    ${greeting(esc(args.name))}
    ${successBox(`You are now ${article} <strong>${esc(role)}</strong> on ${esc(args.companyName)}'s team.`)}
    ${args.note ? infoBox([{ label: 'Their note', value: multiline(args.note) }]) : ''}
    ${button('Open your dashboard', args.dashboardUrl)}
    ${signature()}
  `,
      `${args.companyName} approved your request to join.`
    ),
    text: `${args.companyName} approved your request: you are now ${article} ${role} on its team.${args.note ? `\n\nTheir note: ${args.note}` : ''}\n\nOpen your dashboard: ${args.dashboardUrl}`,
  };
};

export const joinRequestDeclinedEmail = (args: {
  name: string;
  companyName: string;
  note?: string | null;
  link: string;
}): EmailTemplate => ({
  subject: `Your request to join ${args.companyName} was declined`,
  html: emailLayout(
    `
    ${iconCircle('&#128172;', '#f3f4f6')}
    ${heading('Request declined')}
    ${subtitle(`${esc(args.companyName)} didn't add you to its team.`)}
    ${greeting(esc(args.name))}
    ${args.note ? infoBox([{ label: 'Their note', value: multiline(args.note) }]) : ''}
    ${paragraph("If your business is a different company, you can create its own profile. If you think this is a mistake, speak to the company's admin.")}
    ${button('Choose what to do next', args.link)}
    ${signature()}
  `,
    `${args.companyName} declined your request to join.`
  ),
  text: `${args.companyName} declined your request to join its team.${args.note ? `\n\nTheir note: ${args.note}` : ''}\n\nIf your business is a different company, you can create its own profile: ${args.link}`,
});

// ── A verified company's owner ──────────────────────────────────────────

export const identityAlertEmail = (args: {
  name: string;
  companyName: string;
  otherName: string;
  /** What matched, in words: "the same name", "your website's domain" */
  matchedOn: string;
  createdAt: Date;
  link: string;
  reference: string;
}): EmailTemplate => ({
  subject: `A new account on Hire Adda uses ${args.companyName}'s name`,
  html: emailLayout(
    `
    ${iconCircle('&#128737;', '#fff7ed')}
    ${heading('Is this you?')}
    ${subtitle(`Your company is verified on Hire Adda, so we tell you when another account looks like it.`)}
    ${greeting(esc(args.name))}
    ${paragraph(`On ${longDate(args.createdAt)} an account set up a company called <strong>${esc(args.otherName)}</strong>, with ${esc(args.matchedOn)} as ${esc(args.companyName)}. Its jobs can't go live while we check it.`)}
    ${infoBox([
      { label: 'Their company', value: esc(args.otherName) },
      { label: 'Case', value: esc(args.reference) },
    ])}
    ${paragraph("Tell us whether you know it. If it's a colleague, they can ask to join your team instead. If it isn't you, we act on it straight away.")}
    ${button('Tell us', args.link)}
    ${smallText("We never share your details with the other account, and you don't need to do anything else.")}
    ${signature()}
  `,
    `An account named ${args.otherName} looks like ${args.companyName}.`
  ),
  text: `On ${longDate(args.createdAt)} an account set up a company called "${args.otherName}" on Hire Adda, with ${args.matchedOn} as ${args.companyName}. Its jobs can't go live while we check it.\n\nTell us whether you know it (case ${args.reference}): ${args.link}`,
});

// ── The company being checked ───────────────────────────────────────────

/** What a hold took down: "Its page is hidden from search and its 2 open jobs are paused." */
const heldMeanwhile = (pausedJobs: number, hidden: boolean): string => {
  const jobs =
    pausedJobs > 0 ? `its ${pausedJobs} open job${pausedJobs === 1 ? ' is' : 's are'} paused` : '';
  if (hidden && jobs) return `Until then its page is hidden from search and ${jobs}.`;
  if (hidden) return 'Until then its page is hidden from search.';
  return jobs ? `Until then ${jobs}.` : '';
};

export const companyUnderReviewEmail = (args: {
  name: string;
  companyName: string;
  verifyUrl: string;
  /** Why it is held (company-integrity.service HOLD_REASON); a verified look-alike when absent */
  reason?: string | null;
  pausedJobs?: number;
  hidden?: boolean;
}): EmailTemplate => {
  const reason = args.reason ?? 'Its name is like that of a company already verified on Hire Adda.';
  const meanwhile = heldMeanwhile(args.pausedJobs ?? 0, Boolean(args.hidden));
  return {
    subject: `We're checking ${args.companyName} before its jobs go live`,
    html: emailLayout(
      `
    ${iconCircle('&#128269;', '#eef2ff')}
    ${heading('A quick identity check')}
    ${subtitle(`${esc(args.companyName)}: ${esc(reason)}`)}
    ${greeting(esc(args.name))}
    ${paragraph('To keep job seekers safe from impostors, we check companies like this before their jobs go live. You can set up your profile in the meantime.')}
    ${meanwhile ? paragraph(esc(meanwhile)) : ''}
    ${paragraph('The fastest way through: verify your company with its GST certificate or the owner’s ID. Once it is verified, your jobs can go live.')}
    ${button('Verify your company', args.verifyUrl)}
    ${smallText(`Questions? Write to ${BRAND.supportEmail}.`)}
    ${signature()}
  `,
      `We're checking ${args.companyName} before its jobs go live.`
    ),
    text: `We're checking ${args.companyName} before its jobs go live. ${reason}${meanwhile ? ` ${meanwhile}` : ''} Verify your company with its GST certificate or the owner's ID to speed this up: ${args.verifyUrl}`,
  };
};

export const companyRestrictedEmail = (args: {
  name: string;
  companyName: string;
  reason: string;
  reference: string;
  pausedJobs: number;
  supportUrl: string;
}): EmailTemplate => ({
  subject: `${args.companyName} is restricted on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#9888;&#65039;', '#fef2f2')}
    ${heading('Your company is restricted')}
    ${subtitle('Our team found a problem with this company profile.')}
    ${greeting(esc(args.name))}
    ${dangerBox(multiline(args.reason))}
    ${paragraph(`While it is restricted, ${esc(args.companyName)} is hidden from search and the company directory, and no job can go live.${args.pausedJobs > 0 ? ` Its ${args.pausedJobs} open job${args.pausedJobs === 1 ? ' is' : 's are'} paused.` : ''}`)}
    ${paragraph("If you think this is a mistake, contact us and quote the case reference: we'll look at it again.")}
    ${infoBox([{ label: 'Case', value: esc(args.reference) }])}
    ${button('Contact support', args.supportUrl)}
    ${signature()}
  `,
    `${args.companyName} is restricted on Hire Adda.`
  ),
  text: `${args.companyName} is restricted on Hire Adda.\n\n${args.reason}\n\nWhile it is restricted it is hidden from search and no job can go live.${args.pausedJobs > 0 ? ` ${args.pausedJobs} open job(s) are paused.` : ''} If you think this is a mistake, contact us quoting ${args.reference}: ${args.supportUrl}`,
});

export const companyRestrictionLiftedEmail = (args: {
  name: string;
  companyName: string;
  reopenedJobs: number;
  dashboardUrl: string;
}): EmailTemplate => ({
  subject: `${args.companyName} is no longer restricted`,
  html: emailLayout(
    `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading('Restriction lifted')}
    ${subtitle(`${esc(args.companyName)} is back to normal on Hire Adda.`)}
    ${greeting(esc(args.name))}
    ${successBox(`Your company is visible again and you can post jobs.${args.reopenedJobs > 0 ? ` ${args.reopenedJobs} paused job${args.reopenedJobs === 1 ? ' is' : 's are'} live again.` : ''}`)}
    ${button('Open your dashboard', args.dashboardUrl)}
    ${signature()}
  `,
    `${args.companyName} is no longer restricted.`
  ),
  text: `${args.companyName} is no longer restricted: it is visible again and you can post jobs.${args.reopenedJobs > 0 ? ` ${args.reopenedJobs} paused job(s) are live again.` : ''} ${args.dashboardUrl}`,
});

export const companyHoldClearedEmail = (args: {
  name: string;
  companyName: string;
  dashboardUrl: string;
  /** Jobs the hold paused that are live again */
  reopenedJobs?: number;
}): EmailTemplate => {
  const reopened = args.reopenedJobs ?? 0;
  const back =
    reopened > 0 ? ` ${reopened} paused job${reopened === 1 ? ' is' : 's are'} live again.` : '';
  return {
    subject: `${args.companyName} passed our check`,
    html: emailLayout(
      `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading('All clear')}
    ${subtitle(`We checked ${esc(args.companyName)}.`)}
    ${greeting(esc(args.name))}
    ${successBox(`Your company passed our identity check. Your jobs can go live now.${back}`)}
    ${button('Post a job', args.dashboardUrl)}
    ${signature()}
  `,
      `${args.companyName} passed our identity check.`
    ),
    text: `${args.companyName} passed our identity check: your jobs can go live now.${back} ${args.dashboardUrl}`,
  };
};

// ── Reviewers and reporters ─────────────────────────────────────────────

export const integrityCaseAdminEmail = (args: {
  reference: string;
  severity: string;
  title: string;
  summary: string;
  link: string;
}): EmailTemplate => ({
  subject: `[${args.severity}] ${args.title} — ${args.reference}`,
  html: emailLayout(
    `
    ${iconCircle('&#128737;', args.severity === 'CRITICAL' || args.severity === 'HIGH' ? '#fef2f2' : '#fff7ed')}
    ${heading(esc(args.title))}
    ${subtitle(`Company integrity case ${esc(args.reference)}`)}
    ${warningBox(multiline(args.summary))}
    ${infoBox([
      { label: 'Severity', value: esc(args.severity) },
      { label: 'Case', value: esc(args.reference) },
    ])}
    ${button('Open the case', args.link)}
    ${smallText('Sent to reviewers who may see company integrity cases.')}
  `,
    `${args.title} (${args.reference})`
  ),
  text: `${args.title} (${args.severity}, ${args.reference})\n\n${args.summary}\n\nOpen the case: ${args.link}`,
});

export const companyReportReceivedEmail = (args: {
  name?: string | null;
  companyName: string;
  reference: string;
}): EmailTemplate => ({
  subject: `We received your report about ${args.companyName}`,
  html: emailLayout(
    `
    ${iconCircle('&#128221;', '#eef2ff')}
    ${heading('Thank you for telling us')}
    ${subtitle(`Your report about ${esc(args.companyName)} is with our team.`)}
    ${args.name ? greeting(esc(args.name)) : ''}
    ${paragraph('We look into every report. We may not be able to tell you what we did, but if the company broke our rules we act on it: hide it, pause its jobs or remove it.')}
    ${infoBox([{ label: 'Reference', value: esc(args.reference) }])}
    ${warningBox(`If a company asked you for money for a job, don't pay. Write to ${supportLink} with any details you have.`)}
    ${signature()}
  `,
    `Your report about ${args.companyName} is with our team.`
  ),
  text: `We received your report about ${args.companyName} (reference ${args.reference}) and our team will look into it. If a company asked you for money for a job, don't pay: write to ${BRAND.supportEmail}.`,
});
