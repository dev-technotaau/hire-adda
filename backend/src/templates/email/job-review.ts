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
  warningBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * To the employer, about a job that waits for our team before going live
 * because the company isn't verified yet (services/job-review.service.ts,
 * 10 Nov 2026). Going live itself is the "job posted" email.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The job was sent for review: it goes live once approved. */
export function jobSentForReviewEmail(args: {
  name: string | null;
  jobTitle: string;
  /** The job's page on the employer dashboard */
  link: string;
  /** The company verification page */
  verifyLink: string;
  /** It was scheduled, and came due after the company lost (or never had) the badge */
  scheduled?: boolean;
}): EmailTemplate {
  const name = esc(args.name || 'there');
  const title = esc(args.jobTitle);
  return {
    subject: `Your job "${args.jobTitle}" is with our team for review`,
    html: emailLayout(
      `
        ${iconCircle('&#128269;', BRAND.warningLight)}
        ${heading('Your job is being reviewed')}
        ${subtitle('It goes live as soon as our team approves it.')}
        ${greeting(name)}
        ${paragraph(
          args.scheduled
            ? `<strong>${title}</strong> reached its scheduled time. Your company isn't verified yet, so our team checks the job before it goes live.`
            : `Thanks for posting <strong>${title}</strong>. Your company isn't verified yet, so our team checks the job before it goes live.`
        )}
        ${infoBox([
          { label: 'Job', value: title },
          { label: 'Status', value: 'Waiting for review' },
          { label: 'Live time', value: 'Counts from the approval' },
        ])}
        ${paragraph("We'll email you as soon as it's decided. You can still edit the job while it waits.")}
        ${button('View the job', args.link)}
        ${paragraph(
          'Verified companies skip the review: their jobs go live as soon as they are posted, and they can schedule them. Verify yours with your GST registration, or with your ID if you are an individual or a proprietor.'
        )}
        ${button('Verify your company', args.verifyLink, BRAND.success)}
        ${smallText('Once your company is verified, any job still waiting goes live straight away.')}
        ${signature()}
    `,
      `${args.jobTitle} goes live as soon as our team approves it.`
    ),
    text: `Hi ${args.name || 'there'}, your job "${args.jobTitle}" is with our team for review because your company isn't verified yet. It goes live as soon as it's approved, and its live time counts from then. View it: ${args.link}. Verified companies' jobs go live without review: ${args.verifyLink}`,
  };
}

/** The job wasn't approved: it is a draft again, with the reason. */
/**
 * Our team took a live job down (the admin Jobs pages' "Take down", 11 Nov
 * 2026): why, and how to post it again (a closed job can't be reopened by
 * the employer: Clone makes a draft copy).
 */
export function jobTakenDownEmail(args: {
  name: string | null;
  jobTitle: string;
  reason: string;
  /** The job's page on the employer dashboard, which shows the reason */
  link: string;
}): EmailTemplate {
  const name = esc(args.name || 'there');
  const title = esc(args.jobTitle);
  const reason = esc(args.reason);
  return {
    subject: `Your job "${args.jobTitle}" was taken down`,
    html: emailLayout(
      `
        ${iconCircle('&#9888;', BRAND.warningLight)}
        ${heading('Your job was taken down')}
        ${subtitle("It's closed: candidates can no longer find it or apply.")}
        ${greeting(name)}
        ${paragraph(`Our team took <strong>${title}</strong> down.`)}
        ${warningBox(`<strong>Why:</strong> ${reason}`)}
        ${paragraph('To post it again, use Clone on the job’s page: it makes a draft copy you can fix and post. If you think this was a mistake, reply to this email.')}
        ${button('Open the job', args.link)}
        ${signature()}
    `,
      `${args.jobTitle} was taken down: ${args.reason}`
    ),
    text: `Hi ${args.name || 'there'}, our team took your job "${args.jobTitle}" down. Why: ${args.reason} To post it again, use Clone on the job's page: it makes a draft copy you can fix and post. If you think this was a mistake, reply to this email. ${args.link}`,
  };
}

export function jobNotApprovedEmail(args: {
  name: string | null;
  jobTitle: string;
  reason: string;
  /** The job's edit page */
  editLink: string;
  /** A job credit spent on sending it went back to the plan */
  creditReturned: boolean;
}): EmailTemplate {
  const name = esc(args.name || 'there');
  const title = esc(args.jobTitle);
  const reason = esc(args.reason);
  return {
    subject: `Your job "${args.jobTitle}" wasn't approved`,
    html: emailLayout(
      `
        ${iconCircle('&#9888;', BRAND.warningLight)}
        ${heading("Your job wasn't approved")}
        ${subtitle('It is back with you as a draft.')}
        ${greeting(name)}
        ${paragraph(`Our team reviewed <strong>${title}</strong> and couldn't approve it as it is.`)}
        ${warningBox(`<strong>Why:</strong> ${reason}`)}
        ${paragraph(
          args.creditReturned
            ? 'The job credit it used is back on your plan. Edit the job and send it again when it is ready.'
            : 'Edit the job and send it again when it is ready.'
        )}
        ${button('Edit the job', args.editLink)}
        ${signature()}
    `,
      `${args.jobTitle} wasn't approved: ${args.reason}`
    ),
    text: `Hi ${args.name || 'there'}, our team couldn't approve your job "${args.jobTitle}". Why: ${args.reason}${args.creditReturned ? ' The job credit it used is back on your plan.' : ''} Edit it and send it again: ${args.editLink}`,
  };
}
