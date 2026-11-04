import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subheading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  warningBox,
  iconCircle,
  smallText,
  divider,
  BRAND,
} from './_layout';

/**
 * External jobs emails: to whoever asks, on the /bot form, to stop listing an
 * employer's jobs or to take one down; to someone who reported a job; and to
 * super-admins (the daily digest of automatic changes, the weekly report).
 * Everything a person or a source typed is escaped.
 *
 * The employer notice isn't here: its wording is a counsel-approved, versioned
 * template in the email template store (ingest/notices/template.ts), rendered
 * into this same layout by the campaign renderer.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

const cell = (align: 'left' | 'right', head: boolean) =>
  head
    ? `align="${align}" style="padding:10px 14px;font-size:12px;font-weight:600;color:${BRAND.textMuted};text-transform:uppercase;letter-spacing:0.5px;background-color:${BRAND.bgMuted};border-bottom:1px solid ${BRAND.border};"`
    : `align="${align}" style="padding:10px 14px;font-size:14px;color:${align === 'left' ? BRAND.text : '#374151'};border-bottom:1px solid ${BRAND.border};"`;

const box = (inner: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 24px 0;border:1px solid ${BRAND.border};border-radius:10px;overflow:hidden;">${inner}</table>`;

/** To whoever asked, on the /bot form, to stop listing an employer's jobs or take one down. */
export const optOutRequestConfirmEmail = (args: {
  kind: 'OPT_OUT' | 'TAKEDOWN';
  companyName: string | null;
  link: string;
  /** How long the link works */
  days: number;
}): EmailTemplate => {
  const takedown = args.kind === 'TAKEDOWN';
  const company = args.companyName?.trim() || 'your company';
  const what = takedown ? `take down a job from ${company}` : `stop listing jobs from ${company}`;
  const next = takedown
    ? 'Once you confirm, our team checks the request and decides within 24 hours.'
    : "Once you confirm, we stop listing the company's jobs at once if you wrote from its own email domain. Otherwise our team checks the request and decides within 24 hours.";
  return {
    subject: takedown
      ? 'Confirm your Hire Adda takedown request'
      : 'Confirm your Hire Adda opt-out request',
    html: emailLayout(
      `
      ${iconCircle('&#9993;', '#eef2ff')}
      ${heading(takedown ? 'Confirm your takedown request' : 'Confirm your opt-out request')}
      ${subtitle(`We received a request to ${esc(what)} on Hire Adda.`)}
      ${paragraph('To make sure the request comes from you, please confirm it.')}
      ${button('Confirm the request', args.link)}
      ${paragraph(next)}
      ${warningBox(`The link works for <strong>${args.days} days</strong>. If you didn't ask for this, ignore this email: nothing changes.`)}
      ${signature()}
    `,
      takedown ? 'Confirm your takedown request.' : 'Confirm your opt-out request.'
    ),
    text: `We received a request to ${what} on Hire Adda.\n\nConfirm it here (the link works for ${args.days} days): ${args.link}\n\n${next}\n\nIf you didn't ask for this, ignore this email: nothing changes.`,
  };
};

/** A super-admin's reply to someone who reported a job (External Jobs → Reports → Respond). */
export const jobReportReplyEmail = (args: {
  name: string | null;
  jobTitle: string;
  message: string;
}): EmailTemplate => ({
  subject: `Your report about "${args.jobTitle}"`,
  html: emailLayout(
    `
    ${iconCircle('&#128172;', '#eef2ff')}
    ${heading('About your report')}
    ${subtitle(`The job you reported: <strong>${esc(args.jobTitle)}</strong>`)}
    ${args.name ? greeting(esc(args.name)) : paragraph('Hello,')}
    ${paragraph(multiline(args.message))}
    ${divider()}
    ${smallText('Thank you for helping keep the jobs on Hire Adda accurate and safe.')}
    ${signature()}
  `,
    `A reply about your report on "${esc(args.jobTitle)}".`
  ),
  text: `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\n${args.message}\n\n— The Hire Adda team`,
});

/** To super-admins: every automatic change to live external jobs since the last digest. */
export const externalJobsChangeDigestEmail = (args: {
  total: number;
  routes: Array<{
    name: string;
    sources: Array<{ name: string; count: number; summary: string; examples: string[] }>;
  }>;
  link: string;
}): EmailTemplate => {
  const plural = args.total === 1 ? '' : 's';
  const sections = args.routes
    .map(
      (route) => `
      ${subheading(esc(route.name))}
      ${box(
        route.sources
          .map(
            (s) => `<tr>
          <td style="padding:12px 16px;border-bottom:1px solid ${BRAND.border};">
            <span style="display:block;font-size:15px;font-weight:600;color:${BRAND.text};">${esc(s.name)}: ${s.count.toLocaleString('en-IN')}</span>
            <span style="display:block;font-size:13px;color:${BRAND.textSecondary};margin-top:2px;">${esc(s.summary)}</span>
            ${s.examples.length ? `<span style="display:block;font-size:13px;color:${BRAND.textMuted};margin-top:4px;">For example: ${s.examples.map(esc).join('; ')}</span>` : ''}
          </td>
        </tr>`
          )
          .join('')
      )}`
    )
    .join('');
  return {
    subject: `External jobs: ${args.total} automatic changes (daily digest)`,
    html: emailLayout(
      `
      ${iconCircle('&#128260;', '#eef2ff')}
      ${heading(`${args.total.toLocaleString('en-IN')} automatic change${plural}`)}
      ${subtitle('Applied to live external jobs since the last digest, by route and source. Revert or lock any of them from the change feed.')}
      ${sections}
      ${button('Open the change feed', args.link)}
      ${divider()}
      ${smallText('You get this digest because it is on for you in External Jobs → Settings → Notifications.')}
    `,
      `${args.total} automatic change${plural} to live external jobs since the last digest.`
    ),
    text: `External jobs: ${args.total} automatic change${plural} since the last digest\n${args.routes
      .map(
        (route) =>
          `\n${route.name}\n${route.sources.map((s) => `  ${s.name}: ${s.count} (${s.summary})`).join('\n')}`
      )
      .join('\n')}\n\nOpen the change feed: ${args.link}`,
  };
};

/** To super-admins: the last seven days against the seven before (Mondays). */
export const externalJobsWeeklyReportEmail = (args: {
  from: string;
  to: string;
  rows: Array<{ label: string; current: string; previous: string; change: string }>;
  facts: string[];
  link: string;
}): EmailTemplate => {
  const table = box(`
    <tr>
      <th ${cell('left', true)}>Measure</th>
      <th ${cell('right', true)}>This week</th>
      <th ${cell('right', true)}>Week before</th>
      <th ${cell('right', true)}>Change</th>
    </tr>
    ${args.rows
      .map(
        (r) => `<tr>
      <td ${cell('left', false)}>${esc(r.label)}</td>
      <td ${cell('right', false)}><strong>${esc(r.current)}</strong></td>
      <td ${cell('right', false)}>${esc(r.previous)}</td>
      <td ${cell('right', false)}>${esc(r.change)}</td>
    </tr>`
      )
      .join('')}`);
  return {
    subject: `External jobs weekly report (${args.from} to ${args.to})`,
    html: emailLayout(
      `
      ${iconCircle('&#128202;', '#eef2ff')}
      ${heading('External jobs weekly report')}
      ${subtitle(`${esc(args.from)} to ${esc(args.to)}, against the week before.`)}
      ${table}
      <ul style="margin:0 0 20px 20px;padding:0;font-size:15px;color:#374151;line-height:1.7;">${args.facts.map((f) => `<li style="margin:0 0 6px 0;">${esc(f)}</li>`).join('')}</ul>
      ${button('Open Analytics', args.link)}
      ${divider()}
      ${smallText('You get this report because it is on for you in External Jobs → Settings → Notifications.')}
    `,
      `External jobs, ${esc(args.from)} to ${esc(args.to)}.`
    ),
    text: `External jobs, ${args.from} to ${args.to}\n\n${args.rows
      .map((r) => `${r.label}: ${r.current} (week before ${r.previous}, ${r.change})`)
      .join('\n')}\n\n${args.facts.join('\n')}\n\n${args.link}`,
  };
};

/**
 * To the employer who asked to connect its ATS (Connect your ATS), once the
 * connection is applied: by a reviewer, or by the check that found the board
 * on the company's own website.
 */
export const atsConnectApprovedEmail = (args: {
  recipientName: string | null;
  companyName: string;
  atsLabel: string;
  board: string;
  connectionsUrl: string;
}): EmailTemplate => ({
  subject: `Your ${args.atsLabel} jobs are syncing to Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading(`${esc(args.atsLabel)} connected`)}
    ${subtitle(`<strong>${esc(args.board)}</strong> for ${esc(args.companyName)}`)}
    ${args.recipientName ? greeting(esc(args.recipientName)) : paragraph('Hello,')}
    ${paragraph(`We've connected your ${esc(args.atsLabel)} job board. Your open jobs sync to your company page and to search over the next hour, and candidates apply on your own site.`)}
    ${button('See your connections', args.connectionsUrl)}
    ${smallText('You edit the jobs in your ATS: on Hire Adda they are read-only. Disconnecting stops the sync and closes the jobs it brought.')}
    ${signature()}
  `,
    `Your ${esc(args.atsLabel)} jobs are syncing to Hire Adda.`
  ),
  text: `We've connected your ${args.atsLabel} job board (${args.board}) for ${args.companyName}. Your open jobs sync to your company page and to search over the next hour.\n\nYour connections: ${args.connectionsUrl}`,
});

/** To the employer who asked to connect its ATS: a reviewer declined it, with the reason. */
export const atsConnectDeclinedEmail = (args: {
  recipientName: string | null;
  companyName: string;
  atsLabel: string;
  board: string;
  note: string;
  connectionsUrl: string;
}): EmailTemplate => ({
  subject: `We couldn't connect your ${args.atsLabel} board`,
  html: emailLayout(
    `
    ${iconCircle('&#128172;', '#fef3c7')}
    ${heading(`We couldn't connect your ${esc(args.atsLabel)} board`)}
    ${subtitle(`<strong>${esc(args.board)}</strong> for ${esc(args.companyName)}`)}
    ${args.recipientName ? greeting(esc(args.recipientName)) : paragraph('Hello,')}
    ${paragraph("Our team looked at your request and couldn't connect the board. Their note:")}
    ${warningBox(multiline(args.note))}
    ${paragraph('A board connects at once when its jobs or careers page are on your company&rsquo;s own domain and someone on your team has a verified work email there. Reply to this email if you think we got it wrong.')}
    ${button('See your connections', args.connectionsUrl)}
    ${signature()}
  `,
    `We couldn't connect your ${esc(args.atsLabel)} board.`
  ),
  text: `Our team couldn't connect your ${args.atsLabel} job board (${args.board}) for ${args.companyName}.\n\nTheir note: ${args.note}\n\nA board connects at once when its jobs or careers page are on your company's own domain and someone on your team has a verified work email there. Reply to this email if you think we got it wrong.\n\nYour connections: ${args.connectionsUrl}`,
});

/**
 * To the employer whose ATS connection Hire Adda's team disconnected (External
 * Jobs → Boards → Employer connections), with the reason.
 */
export const atsDisconnectedByStaffEmail = (args: {
  recipientName: string | null;
  companyName: string;
  atsLabel: string;
  board: string;
  reason: string;
  /** Jobs the connection had brought that were closed */
  closed: number;
  connectionsUrl: string;
}): EmailTemplate => {
  const closedLine =
    args.closed > 0
      ? `The ${args.closed} ${args.closed === 1 ? 'job' : 'jobs'} it brought ${args.closed === 1 ? 'is' : 'are'} no longer listed.`
      : 'No job it brought was live.';
  return {
    subject: `We disconnected your ${args.atsLabel} job board`,
    html: emailLayout(
      `
      ${iconCircle('&#128268;', '#fef3c7')}
      ${heading(`We disconnected your ${esc(args.atsLabel)} job board`)}
      ${subtitle(`<strong>${esc(args.board)}</strong> for ${esc(args.companyName)}`)}
      ${args.recipientName ? greeting(esc(args.recipientName)) : paragraph('Hello,')}
      ${paragraph(`Our team stopped syncing this connection. ${esc(closedLine)} Their note:`)}
      ${warningBox(multiline(args.reason))}
      ${paragraph('Reply to this email if you think we got it wrong.')}
      ${button('See your connections', args.connectionsUrl)}
      ${signature()}
    `,
      `We disconnected your ${esc(args.atsLabel)} job board.`
    ),
    text: `Our team disconnected your ${args.atsLabel} job board (${args.board}) for ${args.companyName}. ${closedLine}\n\nTheir note: ${args.reason}\n\nReply to this email if you think we got it wrong.\n\nYour connections: ${args.connectionsUrl}`,
  };
};
