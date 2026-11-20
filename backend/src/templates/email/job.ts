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
  divider,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/** User-entered text (an alert's name, a job title, a name) going into HTML. */
const escapeText = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const jobApplicationReceived = (
  candidateName: string,
  jobTitle: string,
  companyName: string
): EmailTemplate => ({
  subject: `Application Confirmed: ${jobTitle} at ${companyName}`,
  html: emailLayout(
    `
        ${iconCircle('&#9989;', BRAND.successLight)}
        ${heading('Application Submitted')}
        ${subtitle(`Your application for ${jobTitle} has been received.`)}
        ${greeting(candidateName)}
        ${paragraph(`We're pleased to confirm that your application for the <strong>${jobTitle}</strong> position at <strong>${companyName}</strong> has been successfully submitted.`)}
        ${infoBox([
          { label: 'Position', value: jobTitle },
          { label: 'Company', value: companyName },
          { label: 'Status', value: 'Under Review' },
        ])}
        ${paragraph('The hiring team will review your profile and get back to you. In the meantime, you can track your application status from your dashboard.')}
        ${button('Track Application', `${BRAND.url}/candidate/applications`)}
        ${divider()}
        ${smallText('Tip: Keep your profile updated to increase your chances. Candidates with complete profiles are 3x more likely to get shortlisted.')}
        ${signature()}
    `,
    `Your application for ${jobTitle} at ${companyName} has been received.`
  ),
  text: `Hi ${candidateName}, your application for ${jobTitle} at ${companyName} has been received. Track your application at ${BRAND.url}/candidate/applications`,
});

export const newApplicationForEmployer = (
  employerName: string,
  candidateName: string,
  jobTitle: string,
  applicationLink: string
): EmailTemplate => ({
  subject: `New Application: ${candidateName} applied for ${jobTitle}`,
  html: emailLayout(
    `
        ${iconCircle('&#128196;', '#eef2ff')}
        ${heading('New Application Received')}
        ${subtitle(`${candidateName} has applied for your open position.`)}
        ${greeting(employerName)}
        ${paragraph(`You've received a new application for the <strong>${jobTitle}</strong> position.`)}
        ${infoBox([
          { label: 'Candidate', value: candidateName },
          { label: 'Position', value: jobTitle },
          {
            label: 'Applied',
            // India's calendar day, written as the other emails write it
            value: new Date().toLocaleDateString('en-IN', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              timeZone: 'Asia/Kolkata',
            }),
          },
        ])}
        ${paragraph("Review the candidate's profile and resume to determine the next steps.")}
        ${button('Review Application', applicationLink)}
        ${signature()}
    `,
    `New application from ${candidateName} for ${jobTitle}`
  ),
  text: `Hi ${employerName}, ${candidateName} has applied for ${jobTitle}. Review the application: ${applicationLink}`,
});

/**
 * The employer moved the application to "interview". The date and the way to
 * join come from the hiring team (no interview date is stored yet), so the
 * date shows only when one is passed.
 */
export const interviewScheduled = (
  candidateName: string,
  jobTitle: string,
  companyName: string,
  applicationLink: string,
  date?: string | null
): EmailTemplate => ({
  subject: `Interview Invitation: ${jobTitle} at ${companyName}`,
  html: emailLayout(
    `
        ${iconCircle('&#128197;', '#eef2ff')}
        ${heading("You're Invited to Interview")}
        ${subtitle(`${companyName} would like to meet you.`)}
        ${greeting(candidateName)}
        ${paragraph(`Congratulations! The hiring team at <strong>${companyName}</strong> would like to interview you for the <strong>${jobTitle}</strong> role.`)}
        ${infoBox([
          { label: 'Position', value: jobTitle },
          { label: 'Company', value: companyName },
          { label: 'Date & Time', value: date || 'The hiring team will confirm it with you' },
        ])}
        ${successBox('Keep an eye on your email and Hire Adda notifications for the time and the joining details. Have your resume handy and read up on the role before you talk.')}
        ${button('View Your Application', applicationLink)}
        ${divider()}
        ${smallText("If the button above doesn't work, copy and paste this link into your browser:")}
        ${smallText(`<a href="${applicationLink}" style="color:${BRAND.primary};word-break:break-all;">${applicationLink}</a>`)}
        ${paragraph('If you need to reschedule, let the hiring team know as early as you can.')}
        ${signature()}
    `,
    `${companyName} would like to interview you for ${jobTitle}`
  ),
  text: `Hi ${candidateName}, ${companyName} would like to interview you for ${jobTitle}.${date ? ` Date and time: ${date}.` : ' The hiring team will confirm the date and time with you.'} View your application: ${applicationLink}`,
});

export const jobOfferReceived = (
  candidateName: string,
  jobTitle: string,
  companyName: string,
  offerLink: string
): EmailTemplate => ({
  subject: `Congratulations! Job Offer from ${companyName}`,
  html: emailLayout(
    `
        ${iconCircle('&#127881;', '#ecfdf5')}
        ${heading("You've Received a Job Offer!")}
        ${subtitle(`${companyName} wants you on their team.`)}
        ${greeting(candidateName)}
        ${paragraph(`We're excited to let you know that <strong>${companyName}</strong> has extended an offer for the <strong>${jobTitle}</strong> position!`)}
        ${infoBox([
          { label: 'Position', value: jobTitle },
          { label: 'Company', value: companyName },
          { label: 'Status', value: 'Offer Extended' },
        ])}
        ${paragraph('Please review the offer details carefully. You can accept, negotiate, or discuss the offer through the platform.')}
        ${button('View Offer Details', offerLink, BRAND.success)}
        ${divider()}
        ${smallText('This is a significant milestone in your career journey. Take the time you need to make the right decision.')}
        ${signature()}
    `,
    `Congratulations! ${companyName} has extended a job offer for ${jobTitle}.`
  ),
  text: `Congratulations ${candidateName}! You've received a job offer for ${jobTitle} at ${companyName}. View the offer: ${offerLink}`,
});

export const jobRejection = (
  candidateName: string,
  jobTitle: string,
  companyName: string
): EmailTemplate => ({
  subject: `Application Update: ${jobTitle} at ${companyName}`,
  html: emailLayout(
    `
        ${heading('Application Update')}
        ${greeting(candidateName)}
        ${paragraph(`Thank you for your interest in the <strong>${jobTitle}</strong> position at <strong>${companyName}</strong> and for the time you invested in the application process.`)}
        ${paragraph('After careful review, the hiring team has decided to move forward with other candidates whose experience more closely aligns with their current requirements.')}
        ${paragraph('This decision does not diminish the value of your skills and experience. The right opportunity is out there, and we encourage you to keep exploring.')}
        ${divider()}
        ${paragraph('Here are some ways to strengthen your next application:')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;">
          <tr>
            <td style="padding:8px 0;font-size:15px;color:#374151;line-height:1.7;">
              &bull;&nbsp;&nbsp;Update your profile with recent achievements<br>
              &bull;&nbsp;&nbsp;Tailor your resume for each position<br>
              &bull;&nbsp;&nbsp;Build relevant skills through certifications
            </td>
          </tr>
        </table>
        ${button('Explore More Jobs', `${BRAND.url}/jobs`)}
        ${signature()}
    `,
    `Update on your application for ${jobTitle} at ${companyName}`
  ),
  text: `Hi ${candidateName}, thank you for applying to ${jobTitle} at ${companyName}. Unfortunately, they've decided to move forward with other candidates. Keep exploring new opportunities at ${BRAND.url}/jobs`,
});

export const applicationStatusUpdate = (
  candidateName: string,
  jobTitle: string,
  companyName: string,
  status: string
): EmailTemplate => {
  const statusConfig: Record<string, { emoji: string; bg: string; message: string }> = {
    shortlisted: {
      emoji: '&#11088;',
      bg: '#fffbeb',
      message:
        'Your application has been shortlisted! The hiring team is impressed with your profile.',
    },
    selected: {
      emoji: '&#127942;',
      bg: '#ecfdf5',
      message: 'You have been selected! The hiring team wants to move forward with your candidacy.',
    },
    reviewing: {
      emoji: '&#128269;',
      bg: '#eef2ff',
      message: 'Your application is currently being reviewed by the hiring team.',
    },
    interview: {
      emoji: '&#128197;',
      bg: '#ecfdf5',
      message: "You've been selected for an interview. Details will follow shortly.",
    },
    offered: {
      emoji: '&#127881;',
      bg: '#ecfdf5',
      message: 'An offer has been extended to you. Check your dashboard for details.',
    },
    rejected: {
      emoji: '&#128220;',
      bg: '#f9fafb',
      message: 'The hiring team has decided to proceed with other candidates.',
    },
    withdrawn: {
      emoji: '&#128221;',
      bg: '#f9fafb',
      message: 'Your application has been withdrawn as requested.',
    },
  };

  const config = statusConfig[status.toLowerCase()] || {
    emoji: '&#128220;',
    bg: '#f9fafb',
    message: `Your application status has been updated to: ${status}`,
  };

  return {
    subject: `Application Update: ${jobTitle} — ${status.charAt(0).toUpperCase() + status.slice(1)}`,
    html: emailLayout(
      `
            ${iconCircle(config.emoji, config.bg)}
            ${heading('Application Status Update')}
            ${subtitle(`${jobTitle} at ${companyName}`)}
            ${greeting(candidateName)}
            ${paragraph(config.message)}
            ${infoBox([
              { label: 'Position', value: jobTitle },
              { label: 'Company', value: companyName },
              { label: 'New Status', value: status.charAt(0).toUpperCase() + status.slice(1) },
            ])}
            ${button('View Application', `${BRAND.url}/candidate/applications`)}
            ${signature()}
        `,
      `Your application for ${jobTitle} at ${companyName} has been updated to ${status}.`
    ),
    text: `Hi ${candidateName}, your application for ${jobTitle} at ${companyName} has been updated to: ${status}. View details at ${BRAND.url}/candidate/applications`,
  };
};

export const jobPostedConfirmation = (
  employerName: string,
  jobTitle: string,
  jobId: string
): EmailTemplate => ({
  subject: `Job Posted: ${jobTitle} — Hire Adda`,
  html: emailLayout(
    `
        ${iconCircle('&#9989;', BRAND.successLight)}
        ${heading('Job Posted Successfully')}
        ${greeting(employerName)}
        ${paragraph(`Your job posting <strong>${jobTitle}</strong> is now live on Hire Adda.`)}
        ${successBox('Candidates can now discover and apply for this position.')}
        ${paragraph("You'll receive notifications when candidates apply. You can manage your listing at any time from your dashboard.")}
        ${button('View Job Listing', `${BRAND.url}/employer/jobs/${jobId}`)}
        ${signature()}
    `,
    `Your job posting "${jobTitle}" is now live on Hire Adda.`
  ),
  text: `Hi ${employerName}, your job posting "${jobTitle}" is now live on Hire Adda. You'll receive notifications when candidates apply. View it at ${BRAND.url}/employer/jobs/${jobId}`,
});

export const jobClosedNotification = (
  candidateName: string,
  jobTitle: string,
  companyName: string
): EmailTemplate => ({
  subject: `Position Closed: ${jobTitle} at ${companyName}`,
  html: emailLayout(
    `
        ${iconCircle('&#128276;', BRAND.warningLight)}
        ${heading('Position Closed')}
        ${greeting(escapeText(candidateName))}
        ${paragraph(`The <strong>${escapeText(jobTitle)}</strong> position at <strong>${escapeText(companyName)}</strong> that you applied for has closed and isn't taking applications any more.`)}
        ${paragraph("Don't worry — we're constantly finding new opportunities that match your profile. Keep your profile updated to receive the best matches.")}
        ${button('Browse Similar Jobs', `${BRAND.url}/candidate/jobs`)}
        ${divider()}
        ${smallText("You're receiving this because you applied for this position.")}
        ${signature()}
    `,
    `The ${escapeText(jobTitle)} position at ${escapeText(companyName)} has closed.`
  ),
  text: `Hi ${candidateName}, the ${jobTitle} position at ${companyName} that you applied for has closed and isn't taking applications any more. Browse similar jobs at ${BRAND.url}/candidate/jobs`,
});

export const jobMatchFound = (
  candidateName: string,
  jobTitle: string,
  companyName: string,
  jobId: string,
  matchScore: number
): EmailTemplate => {
  const scorePercent = Math.round(matchScore * 100);
  return {
    subject: `New Job Match: ${jobTitle} at ${companyName}`,
    html: emailLayout(
      `
            ${iconCircle('&#127919;', '#eef2ff')}
            ${heading('New Job Match')}
            ${subtitle(`We found a role that fits your profile.`)}
            ${greeting(candidateName)}
            ${paragraph(`The position <strong>${jobTitle}</strong> at <strong>${companyName}</strong> matches your profile.`)}
            ${infoBox([
              { label: 'Position', value: jobTitle },
              { label: 'Company', value: companyName },
              { label: 'Match Score', value: `${scorePercent}%` },
            ])}
            ${paragraph("This match is based on your skills, experience, and preferences. Review the job details to see if it's right for you.")}
            ${button('View Job Details', `${BRAND.url}/candidate/jobs/${jobId}`)}
            ${divider()}
            ${smallText('You\'re receiving this because your profile matches this job. <a href="' + BRAND.url + '/candidate/settings" style="color:' + BRAND.textSecondary + ';text-decoration:underline;">Manage notifications</a>')}
            ${signature()}
        `,
      `New job match: ${jobTitle} at ${companyName} (${scorePercent}% match)`
    ),
    text: `Hi ${candidateName}, ${jobTitle} at ${companyName} matches your profile (${scorePercent}% match). View details: ${BRAND.url}/candidate/jobs/${jobId}`,
  };
};

/**
 * "12 new jobs matching "React in Pune"" — one wording for the email subject
 * and the push / in-app title, so the three never disagree on the count.
 */
export const jobAlertHeadline = (total: number, alertName?: string): string => {
  const jobs = `${total} new job${total === 1 ? '' : 's'}`;
  return alertName
    ? `${jobs} matching "${alertName}"`
    : `${jobs} ${total === 1 ? 'matches' : 'match'} your profile`;
};

export const jobAlert = (
  candidateName: string,
  jobs: Array<{ title: string; company: string; location?: string; link: string }>,
  // `total` is every new match, not just the few listed — the subject and
  // body say the same number the push and in-app message do.
  opts: { total?: number; alertName?: string } = {}
): EmailTemplate => {
  const total = Math.max(opts.total ?? jobs.length, jobs.length);
  const headline = jobAlertHeadline(total, opts.alertName);
  const more = total > jobs.length;
  const jobCards = jobs
    .map(
      (job) => `
        <tr>
          <td style="padding:16px 20px;border-bottom:1px solid ${BRAND.border};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td>
                  <a href="${job.link}" style="text-decoration:none;">
                    <span style="display:block;font-size:16px;font-weight:600;color:${BRAND.text};margin-bottom:4px;">${job.title}</span>
                    <span style="font-size:14px;color:${BRAND.textSecondary};">${job.company}${job.location ? ` &middot; ${job.location}` : ''}</span>
                  </a>
                </td>
                <td width="100" align="right" valign="middle">
                  <a href="${job.link}" style="display:inline-block;padding:8px 16px;background-color:#eef2ff;color:${BRAND.primary};font-size:13px;font-weight:600;text-decoration:none;border-radius:6px;">Apply</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>`
    )
    .join('');

  const jobsText = jobs
    .map(
      (job) =>
        `- ${job.title} at ${job.company}${job.location ? ` (${job.location})` : ''}: ${job.link}`
    )
    .join('\n');

  const forAlert = opts.alertName ? ` for &ldquo;${escapeText(opts.alertName)}&rdquo;` : '';
  // Listing only the newest few of a longer set: say so, and point "see all"
  // at the alerts page (where the in-app notification goes too), not at an
  // unfiltered job search.
  const viewAll = more
    ? { label: `See all ${total} new jobs`, url: `${BRAND.url}/candidate/job-alerts` }
    : { label: 'View All Jobs', url: `${BRAND.url}/jobs` };

  return {
    subject: headline,
    html: emailLayout(
      `
            ${iconCircle('&#128188;', '#eef2ff')}
            ${heading('New Job Matches')}
            ${subtitle(`We found ${total} new ${total === 1 ? 'opportunity' : 'opportunities'}${forAlert}.`)}
            ${greeting(candidateName)}
            ${paragraph(more ? `Here are the newest ${jobs.length}:` : 'Based on your profile and preferences, here are your latest job matches:')}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 24px 0;border:1px solid ${BRAND.border};border-radius:10px;overflow:hidden;">
              ${jobCards}
            </table>
            ${button(viewAll.label, viewAll.url)}
            ${divider()}
            ${smallText('You\'re receiving this because you have job alerts enabled. <a href="' + BRAND.url + '/settings/notifications" style="color:' + BRAND.textSecondary + ';text-decoration:underline;">Manage preferences</a>')}
            ${signature()}
        `,
      `${escapeText(headline)} on Hire Adda.`
    ),
    text: `Hi ${candidateName}, ${headline}${more ? ` (the newest ${jobs.length} below)` : ''}:\n${jobsText}\n\n${viewAll.label}: ${viewAll.url}`,
  };
};

/**
 * Batched job-match digest — ONE email covering every new match.
 *
 * The per-job `jobMatchFound` template is still used where a single job is
 * genuinely the subject (an employer posting one role). This one exists
 * because the candidate-side matcher produces N matches at once: a candidate
 * matching 100 open roles used to receive 100 copies of `jobMatchFound` in a
 * burst. Shows the top few with their match scores and sends the rest behind
 * a single "view all" link.
 */
export const jobMatchDigest = (
  candidateName: string,
  jobs: Array<{ title: string; company: string; location?: string; link: string; score: number }>,
  totalCount: number,
  /** More jobs may match than `totalCount` (the search stopped at its limit): "20+" */
  more = false
): EmailTemplate => {
  const viewAllUrl = `${BRAND.url}/candidate/recommendations`;
  const remaining = Math.max(0, totalCount - jobs.length);
  const count = more ? `${totalCount}+` : String(totalCount);
  const rest = more
    ? `${remaining}+ more matches`
    : `+ ${remaining} more ${remaining === 1 ? 'match' : 'matches'}`;

  const jobCards = jobs
    .map(
      (job) => `
        <tr>
          <td style="padding:16px 20px;border-bottom:1px solid ${BRAND.border};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td>
                  <a href="${job.link}" style="text-decoration:none;">
                    <span style="display:block;font-size:16px;font-weight:600;color:${BRAND.text};margin-bottom:4px;">${job.title}</span>
                    <span style="font-size:14px;color:${BRAND.textSecondary};">${job.company}${job.location ? ` &middot; ${job.location}` : ''}</span>
                  </a>
                </td>
                <td width="120" align="right" valign="middle">
                  <span style="display:inline-block;padding:4px 10px;background-color:#ecfdf5;color:#047857;font-size:12px;font-weight:700;border-radius:999px;margin-bottom:6px;">${Math.round(job.score * 100)}% match</span><br/>
                  <a href="${job.link}" style="display:inline-block;padding:6px 14px;background-color:#eef2ff;color:${BRAND.primary};font-size:13px;font-weight:600;text-decoration:none;border-radius:6px;">View</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>`
    )
    .join('');

  const jobsText = jobs
    .map(
      (job) =>
        `- ${job.title} at ${job.company}${job.location ? ` (${job.location})` : ''} — ${Math.round(job.score * 100)}% match: ${job.link}`
    )
    .join('\n');

  const headline =
    totalCount === 1 ? '1 new job matches your profile' : `${count} new jobs match your profile`;

  return {
    subject:
      totalCount === 1
        ? `New job match: ${jobs[0]?.title ?? ''}`
        : `${count} new jobs match your profile`,
    html: emailLayout(
      `
            ${iconCircle('&#127919;', '#eef2ff')}
            ${heading('Your New Job Matches')}
            ${subtitle(headline)}
            ${greeting(candidateName)}
            ${paragraph(
              `Based on your skills, experience and preferences, here ${jobs.length === 1 ? 'is your top match' : `are your top ${jobs.length} matches`}:`
            )}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 24px 0;border:1px solid ${BRAND.border};border-radius:10px;overflow:hidden;">
              ${jobCards}
            </table>
            ${remaining > 0 ? paragraph(`<strong>${rest}</strong> waiting for you.`) : ''}
            ${button(remaining > 0 ? `View all ${count} matches` : 'View all matches', viewAllUrl)}
            ${divider()}
            ${smallText('You\'re receiving this because your profile matches these jobs. <a href="' + BRAND.url + '/candidate/settings" style="color:' + BRAND.textSecondary + ';text-decoration:underline;">Manage notifications</a>')}
            ${signature()}
        `,
      headline
    ),
    text: `Hi ${candidateName}, ${headline}:\n${jobsText}\n${remaining > 0 ? `\n${rest}.` : ''}\n\nView all: ${viewAllUrl}`,
  };
};

export const matchingCandidatesFound = (
  employerName: string,
  jobTitle: string,
  matchCount: number,
  jobId: string
): EmailTemplate => ({
  subject: `${matchCount} Matching Candidate${matchCount === 1 ? '' : 's'} Found for ${jobTitle}`,
  html: emailLayout(
    `
        ${iconCircle('&#127919;', BRAND.successLight)}
        ${heading('Matching Candidates Found')}
        ${subtitle('We found candidates for your open position.')}
        ${greeting(employerName)}
        ${paragraph(`Great news! We've identified <strong>${matchCount} candidate${matchCount === 1 ? '' : 's'}</strong> whose profile${matchCount === 1 ? '' : 's'} match${matchCount === 1 ? 'es' : ''} your <strong>${jobTitle}</strong> position.`)}
        ${infoBox([
          { label: 'Position', value: jobTitle },
          { label: 'Matching Candidates', value: matchCount.toString() },
          { label: 'Status', value: 'Ready to Review' },
        ])}
        ${paragraph('Review these candidates to find the best fit for your team.')}
        ${button('Review Candidates', `${BRAND.url}/employer/jobs/${jobId}/applications`)}
        ${divider()}
        ${smallText('Candidates match based on skills, experience, and location preferences in your job posting.')}
        ${signature()}
    `,
    `${matchCount} matching candidate${matchCount === 1 ? '' : 's'} found for ${jobTitle}`
  ),
  text: `Hi ${employerName}, we found ${matchCount} candidate${matchCount === 1 ? '' : 's'} for your ${jobTitle} position. Review them at ${BRAND.url}/employer/jobs/${jobId}/applications`,
});

/**
 * Instant strong-match alert (20 Nov 2026, the employer Premium plan): people
 * who fit a live job strongly just joined or updated their profiles. Counts
 * only, never who; the job's page shows them.
 */
export const strongCandidatesFound = (
  employerName: string,
  jobTitle: string,
  count: number,
  bestScore: number,
  jobId: string
): EmailTemplate => ({
  subject: `${count === 1 ? 'A strong match' : `${count} strong matches`} for ${jobTitle}`,
  html: emailLayout(
    `
        ${iconCircle('&#9889;', BRAND.successLight)}
        ${heading(count === 1 ? 'A Strong Match For Your Job' : 'Strong Matches For Your Job')}
        ${subtitle('Told to you at once, as your plan has instant strong-match alerts.')}
        ${greeting(employerName)}
        ${paragraph(`<strong>${count} ${count === 1 ? 'person who fits' : 'people who fit'}</strong> your <strong>${escapeText(jobTitle)}</strong> position strongly just joined Hire Adda or updated their profile${count === 1 ? '' : 's'}.`)}
        ${infoBox([
          { label: 'Position', value: escapeText(jobTitle) },
          { label: 'Strong matches', value: count.toString() },
          { label: 'Best match', value: `${bestScore}%` },
        ])}
        ${button('See them on the job page', `${BRAND.url}/employer/jobs/${jobId}`)}
        ${divider()}
        ${smallText('Strong means an 80% match or more on skills, experience, location and what the job asks. Up to five alerts like this a day; your quiet hours still apply.')}
        ${signature()}
    `,
    `${count} strong match${count === 1 ? '' : 'es'} for ${jobTitle}`
  ),
  text: `Hi ${employerName}, ${count} ${count === 1 ? 'person who fits' : 'people who fit'} your ${jobTitle} position strongly (best ${bestScore}%) just joined or updated their profile. See them at ${BRAND.url}/employer/jobs/${jobId}`,
});

/**
 * Application withdrawn notification sent to the employer.
 */
export const applicationWithdrawn = (
  employerName: string,
  candidateName: string,
  jobTitle: string
): EmailTemplate => ({
  subject: `Application Withdrawn: ${candidateName} — ${jobTitle}`,
  html: emailLayout(
    `
        ${iconCircle('&#128221;', BRAND.warningLight)}
        ${heading('Application Withdrawn')}
        ${greeting(employerName)}
        ${paragraph(`<strong>${candidateName}</strong> has withdrawn their application for the <strong>${jobTitle}</strong> position.`)}
        ${infoBox([
          { label: 'Candidate', value: candidateName },
          { label: 'Position', value: jobTitle },
          { label: 'Status', value: 'Withdrawn' },
        ])}
        ${paragraph('You can view other applicants in your dashboard.')}
        ${button('View Applicants', `${BRAND.url}/employer/applications`)}
        ${signature()}
    `,
    `${candidateName} has withdrawn their application for ${jobTitle}.`
  ),
  text: `Hi ${employerName}, ${candidateName} has withdrawn their application for ${jobTitle}. View other applicants at ${BRAND.url}/employer/applications`,
});

// =====================================================================
// To the employer about a job's listing time and attention (11 Nov 2026).
// The expiry warning, the expiry and the two nudges listed email as a
// channel and sent none: they reached the employer in-app only.
// =====================================================================

/** The job's listing ends in a few days (sent once per job, with the first warning). */
export const jobExpiringSoon = (args: {
  name: string | null;
  jobTitle: string;
  daysLeft: number;
  /** When it ends, as shown */
  endsOn: string;
  /** The job's page on the employer dashboard */
  link: string;
}): EmailTemplate => {
  const title = escapeText(args.jobTitle);
  const when = args.daysLeft <= 1 ? 'tomorrow' : `in ${args.daysLeft} days`;
  return {
    subject: `Your job "${args.jobTitle}" expires ${when}`,
    html: emailLayout(
      `
        ${iconCircle('&#9203;', BRAND.warningLight)}
        ${heading('Your job expires soon')}
        ${greeting(escapeText(args.name || 'there'))}
        ${paragraph(`<strong>${title}</strong> stops showing to candidates ${when}, on <strong>${escapeText(args.endsOn)}</strong>.`)}
        ${paragraph("If its paid listing time runs longer, you can push its end date back on the job's edit page. Once it has ended, Clone on the job's page makes a draft copy to post again.")}
        ${button('Open the job', args.link)}
        ${smallText('Applications you already have stay on your dashboard after the job ends.')}
        ${signature()}
    `,
      `${title} stops showing to candidates ${when}.`
    ),
    text: `Hi ${args.name || 'there'}, your job "${args.jobTitle}" stops showing to candidates ${when}, on ${args.endsOn}. If its paid listing time runs longer, push its end date back on the edit page; once it has ended, Clone makes a draft copy to post again. ${args.link}`,
  };
};

/** The job's listing ended: its end date passed. */
export const jobExpired = (args: {
  name: string | null;
  jobTitle: string;
  /** The job's page on the employer dashboard */
  link: string;
}): EmailTemplate => {
  const title = escapeText(args.jobTitle);
  return {
    subject: `Your job "${args.jobTitle}" has expired`,
    html: emailLayout(
      `
        ${iconCircle('&#128197;', BRAND.warningLight)}
        ${heading('Your job has expired')}
        ${greeting(escapeText(args.name || 'there'))}
        ${paragraph(`<strong>${title}</strong> reached its end date. Candidates can no longer find it or apply.`)}
        ${paragraph('Applications you already have stay on your dashboard. To hire for it again, open the job and use Clone: it makes a draft copy you can post as a new job.')}
        ${button('Open the job', args.link)}
        ${signature()}
    `,
      `${title} reached its end date.`
    ),
    text: `Hi ${args.name || 'there'}, your job "${args.jobTitle}" reached its end date: candidates can no longer find it or apply. Applications you have stay on your dashboard; Clone makes a draft copy to post again. ${args.link}`,
  };
};

/** A job live for a week has no applications yet: what usually helps. */
export const jobNoApplicationsYet = (args: {
  name: string | null;
  jobTitle: string;
  daysLive: number;
  /** The job's page on the employer dashboard */
  link: string;
}): EmailTemplate => {
  const title = escapeText(args.jobTitle);
  return {
    subject: `No applications yet for "${args.jobTitle}"`,
    html: emailLayout(
      `
        ${iconCircle('&#128161;', BRAND.warningLight)}
        ${heading('No applications yet')}
        ${greeting(escapeText(args.name || 'there'))}
        ${paragraph(`<strong>${title}</strong> has been live for ${args.daysLive} days without any applications.`)}
        ${paragraph('Jobs that show a salary range, ask for fewer must-have skills, or take more locations usually hear from candidates sooner. You can change all of these on the job.')}
        ${button('Open the job', args.link)}
        ${signature()}
    `,
      `${title} has no applications after ${args.daysLive} days.`
    ),
    text: `Hi ${args.name || 'there'}, "${args.jobTitle}" has been live for ${args.daysLive} days without any applications. A salary range, fewer must-have skills or more locations usually help: ${args.link}`,
  };
};

/** The employer hasn't signed in for a while and has live jobs (and maybe applicants waiting). */
export const employerJobsWaiting = (args: {
  name: string | null;
  companyName: string;
  openJobs: number;
  /** Applications nobody has reviewed yet */
  pendingApplications: number;
  link: string;
}): EmailTemplate => {
  const company = escapeText(args.companyName);
  const jobs = `${args.openJobs} live job${args.openJobs === 1 ? '' : 's'}`;
  const waiting = args.pendingApplications;
  const subject =
    waiting > 0
      ? `${waiting} applicant${waiting === 1 ? ' is' : 's are'} waiting for you on Hire Adda`
      : `Your ${jobs} on Hire Adda ${args.openJobs === 1 ? 'is' : 'are'} still running`;
  return {
    subject,
    html: emailLayout(
      `
        ${iconCircle(waiting > 0 ? '&#128101;' : '&#128188;', BRAND.bgMuted)}
        ${heading(waiting > 0 ? 'Applicants are waiting' : 'Your jobs are still live')}
        ${greeting(escapeText(args.name || 'there'))}
        ${paragraph(
          waiting > 0
            ? `<strong>${company}</strong> has ${waiting} application${waiting === 1 ? '' : 's'} waiting for review across ${jobs}. The candidates are waiting to hear back.`
            : `<strong>${company}</strong> has ${jobs} on Hire Adda. Reviewing or refreshing them keeps them in front of candidates.`
        )}
        ${button(waiting > 0 ? 'Review applications' : 'Open your jobs', args.link)}
        ${signature()}
    `,
      waiting > 0 ? `${waiting} application(s) waiting for review.` : `${jobs} still running.`
    ),
    text:
      waiting > 0
        ? `Hi ${args.name || 'there'}, ${args.companyName} has ${waiting} application(s) waiting for review across ${jobs}: ${args.link}`
        : `Hi ${args.name || 'there'}, ${args.companyName} has ${jobs} on Hire Adda. Reviewing or refreshing them keeps them in front of candidates: ${args.link}`,
  };
};
