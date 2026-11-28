import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  smallText,
  iconCircle,
  button,
  buttonRow,
  infoBox,
  successBox,
  warningBox,
  dangerBox,
  BRAND,
} from './_layout';

/**
 * Assisted Hiring emails (services/assisted-hiring*.ts)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * To the employer's team: the request opened (tell us about the role), the
 * specialist, the call booked or moved and its reminder, the shortlist, the
 * job post set up, a message from the team, the validity extended, closed
 * (rate the service) or cancelled. To Hire Adda's team: one alert template
 * for new, unclaimed, overdue and employer-updated requests.
 *
 * Everything a person typed is escaped; links point back to the status page
 * (CVs download from there, signed in), never to a file.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

/** "Tue, 28 Oct, 3:00 pm IST" */
export const callTime = (d: Date) =>
  `${d.toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  })} IST`;

/** "28 October 2026" */
const longDate = (d: Date) =>
  d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

const PLACEHOLDER_ROLE = 'To be discussed on call';
const roleOf = (roleTitle: string) =>
  roleTitle && roleTitle !== PLACEHOLDER_ROLE ? roleTitle : 'your role';

// ── To the employer ───────────────────────────────────────────────────

export const assistedHiringOpenedEmail = (args: {
  name: string;
  reference: string;
  expiresAt: Date | null;
  requestUrl: string;
  /** Opened by the team for the company (no order) */
  manual?: boolean;
  /** The roles it hires for (27 Nov 2026) */
  roles?: number;
}): EmailTemplate => {
  const several = (args.roles ?? 1) > 1;
  const about = several
    ? `tell us about each of your ${args.roles} roles`
    : 'tell us about the role';
  return {
    subject: `Your Assisted Hiring request ${args.reference} is open: ${about}`,
    html: emailLayout(
      `
    ${iconCircle('&#129309;', '#eff6ff')}
    ${heading('Your Assisted Hiring request is open')}
    ${subtitle(`Reference ${esc(args.reference)}${args.expiresAt ? ` · our commitment runs until ${esc(longDate(args.expiresAt))}` : ''}`)}
    ${greeting(esc(args.name))}
    ${paragraph(args.manual ? "Hire Adda's team has opened an Assisted Hiring request for your company." : 'Thank you for choosing Assisted Hiring. A Hire Adda specialist will take it from here.')}
    ${paragraph(`<strong>What happens next</strong><br>1. ${several ? 'Fill in the brief for each role' : 'Tell us about the role'}: what it involves, the skills, education, experience, location and salary.<br>2. Your specialist books a short call to scope it with you.<br>3. We source and screen candidates and deliver them on Hire Adda, ${several ? 'role by role' : 'in batches'}.`)}
    ${button(several ? 'Fill in the briefs' : 'Tell us about the role', args.requestUrl)}
    ${smallText("The more detail you add, the better the matches. You can change a role's brief any time until its candidates are delivered.")}
    ${signature()}
  `,
      `Reference ${args.reference}: ${about}.`
    ),
    text: `Your Assisted Hiring request ${args.reference} is open.${args.expiresAt ? ` Our commitment runs until ${longDate(args.expiresAt)}.` : ''}\n\nNext: ${about}, your specialist books a call, then we deliver matched candidates on Hire Adda.\n\nFill in the brief: ${args.requestUrl}`,
  };
};

export const assistedHiringSpecialistEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  specialistName: string;
  specialistEmail: string;
  requestUrl: string;
  /** Taking over from another specialist */
  reassigned?: boolean;
  /** The call still has to be booked */
  callToBook?: boolean;
}): EmailTemplate => ({
  subject: `${args.specialistName} is ${args.reassigned ? 'now ' : ''}your Hire Adda specialist (${args.reference})`,
  html: emailLayout(
    `
    ${iconCircle('&#128100;', '#eff6ff')}
    ${heading(args.reassigned ? 'Your new specialist' : 'Meet your specialist')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`<strong>${esc(args.specialistName)}</strong> is ${args.reassigned ? 'now ' : ''}looking after your Assisted Hiring request. ${args.callToBook ? "They'll book the requirement call and keep you posted on the request page." : "They'll keep you posted on the request page."}`)}
    ${infoBox([
      { label: 'Specialist', value: esc(args.specialistName) },
      { label: 'Email', value: esc(args.specialistEmail) },
    ])}
    ${button('Open your request', args.requestUrl)}
    ${signature()}
  `,
    `${args.specialistName} is your specialist.`
  ),
  text: `${args.specialistName} (${args.specialistEmail}) is your Hire Adda specialist for ${roleOf(args.roleTitle)} (${args.reference}).\n\nYour request: ${args.requestUrl}`,
});

export const assistedHiringCallScheduledEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  callAt: Date;
  durationMinutes: number | null;
  meetingLink: string | null;
  specialistName: string | null;
  rescheduled?: boolean;
  requestUrl: string;
  calendarUrl: string;
}): EmailTemplate => {
  const when = callTime(args.callAt);
  return {
    subject: `${args.rescheduled ? 'Call moved' : 'Call booked'}: ${when} (${args.reference})`,
    html: emailLayout(
      `
    ${iconCircle('&#128222;', '#eff6ff')}
    ${heading(args.rescheduled ? 'Your requirement call has moved' : 'Your requirement call is booked')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`${args.specialistName ? `${esc(args.specialistName)} will` : 'Your specialist will'} go through the role with you, so we source exactly the people you need.`)}
    ${infoBox([
      { label: 'When', value: esc(when) },
      ...(args.durationMinutes
        ? [{ label: 'Length', value: `${args.durationMinutes} minutes` }]
        : []),
      ...(args.meetingLink
        ? [
            {
              label: 'Join',
              value: `<a href="${esc(args.meetingLink)}" style="color:${BRAND.primary};">${esc(args.meetingLink)}</a>`,
            },
          ]
        : [{ label: 'How', value: "We'll call you on the number in your brief" }]),
    ])}
    ${buttonRow([
      { text: 'Add to calendar', href: args.calendarUrl },
      { text: 'Open your request', href: args.requestUrl, variant: 'outline' },
    ])}
    ${smallText("Can't make it? Send your specialist a message from the request page and suggest another time.")}
    ${signature()}
  `,
      `${args.rescheduled ? 'Moved to' : 'Booked for'} ${when}.`
    ),
    text: `Your requirement call for ${roleOf(args.roleTitle)} (${args.reference}) is ${args.rescheduled ? 'now' : 'booked for'} ${when}${args.durationMinutes ? ` (${args.durationMinutes} min)` : ''}.${args.meetingLink ? `\nJoin: ${args.meetingLink}` : "\nWe'll call you on the number in your brief."}\n\nAdd to calendar: ${args.calendarUrl}\nYour request: ${args.requestUrl}`,
  };
};

export const assistedHiringCallReminderEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  callAt: Date;
  meetingLink: string | null;
  requestUrl: string;
  calendarUrl: string;
}): EmailTemplate => {
  const when = callTime(args.callAt);
  return {
    subject: `Reminder: your requirement call is at ${when}`,
    html: emailLayout(
      `
    ${iconCircle('&#9200;', '#fff7ed')}
    ${heading('Your requirement call is coming up')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${infoBox([
      { label: 'When', value: esc(when) },
      ...(args.meetingLink
        ? [
            {
              label: 'Join',
              value: `<a href="${esc(args.meetingLink)}" style="color:${BRAND.primary};">${esc(args.meetingLink)}</a>`,
            },
          ]
        : [{ label: 'How', value: "We'll call you on the number in your brief" }]),
    ])}
    ${paragraph('Have the role in mind: what the person will do, the must-have skills, location, budget and how soon they need to start.')}
    ${buttonRow([
      { text: 'Open your request', href: args.requestUrl },
      { text: 'Add to calendar', href: args.calendarUrl, variant: 'outline' },
    ])}
    ${signature()}
  `,
      `Your call is at ${when}.`
    ),
    text: `Reminder: your requirement call for ${roleOf(args.roleTitle)} (${args.reference}) is at ${when}.${args.meetingLink ? `\nJoin: ${args.meetingLink}` : ''}\n\nYour request: ${args.requestUrl}`,
  };
};

interface MatchedProfileRow {
  candidateName: string;
  candidateHeadline: string | null;
  candidateExperience: string | null;
  candidateLocation: string | null;
  notes: string | null;
  candidateSkills?: string[] | null;
  /** Highest qualification (27 Nov 2026) */
  qualification?: string | null;
  /** Screening steps done (SCREENING_STEPS keys) */
  screeningSteps?: string[] | null;
}

/** The screening steps, in words (assisted-hiring-roles.ts SCREENING_STEP_LABEL) */
const SCREENING_WORDS: Record<string, string> = {
  PHONE_SCREENED: 'Phone screened',
  INTEREST_CONFIRMED: 'Interested in the role',
  CTC_CONFIRMED: 'Salary expectation confirmed',
  NOTICE_CONFIRMED: 'Notice period confirmed',
  LOCATION_CONFIRMED: 'Location confirmed',
  SKILLS_CHECKED: 'Key skills checked',
  CV_CHECKED: 'CV details checked',
  INTERVIEW_AVAILABLE: 'Available for interviews',
};

const profileCard = (p: MatchedProfileRow, link: string | null): string => {
  const meta = [p.candidateHeadline, p.candidateExperience, p.candidateLocation]
    .filter(Boolean)
    .map((v) => esc(v))
    .join(' · ');
  const skills = (p.candidateSkills ?? []).filter(Boolean).slice(0, 8);
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0;">
      <tr>
        <td style="padding:14px 18px;background-color:#f8fafc;border-radius:10px;border-left:4px solid #10B981;">
          <p style="margin:0;font-size:15px;color:#0F172A;font-weight:700;">${esc(p.candidateName)}</p>
          ${meta ? `<p style="margin:4px 0 0 0;font-size:13px;color:#475569;">${meta}</p>` : ''}
          ${p.qualification ? `<p style="margin:4px 0 0 0;font-size:13px;color:#475569;">${esc(p.qualification)}</p>` : ''}
          ${
            (p.screeningSteps ?? []).filter((s) => SCREENING_WORDS[s]).length
              ? `<p style="margin:6px 0 0 0;font-size:12px;color:#047857;">${(
                  p.screeningSteps ?? []
                )
                  .filter((s) => SCREENING_WORDS[s])
                  .map((s) => `&#10003; ${SCREENING_WORDS[s]}`)
                  .join(' &nbsp; ')}</p>`
              : ''
          }
          ${skills.length ? `<p style="margin:6px 0 0 0;font-size:12px;color:#64748b;">${skills.map((s) => esc(s)).join(' · ')}</p>` : ''}
          ${p.notes ? `<p style="margin:6px 0 0 0;font-size:13px;color:#4b5563;font-style:italic;">${multiline(p.notes)}</p>` : ''}
          ${link ? `<p style="margin:8px 0 0 0;"><a href="${esc(link)}" style="color:#2563EB;text-decoration:none;font-weight:600;">View profile and CV &rarr;</a></p>` : ''}
        </td>
      </tr>
    </table>`;
};

/**
 * The shortlist, sent when the team delivers (every batch). Each profile
 * links to the request page, where the CV downloads once signed in.
 */
export const assistedHiringDeliveryEmail = (args: {
  recipientName?: string;
  roleTitle: string;
  profiles: MatchedProfileRow[];
  /** A batch for several roles (27 Nov 2026): its profiles under each role */
  roles?: Array<{ title: string; profiles: MatchedProfileRow[] }>;
  customMessage?: string;
  reference?: string;
  /** 2 and up: more profiles after the first shortlist */
  batch?: number;
  requestUrl?: string;
  /** Not every role has all its candidates yet */
  moreToCome?: boolean;
}): EmailTemplate => {
  const n = args.profiles.length;
  const more = (args.batch ?? 1) > 1;
  const role = roleOf(args.roleTitle);
  const link = args.requestUrl ?? `${BRAND.url}/employer/assisted-hiring`;
  const groups = args.roles?.filter((g) => g.profiles.length) ?? [];
  const cards =
    groups.length > 1
      ? groups
          .map(
            (g) =>
              `<p style="margin:22px 0 4px 0;font-size:13px;font-weight:700;color:#0F172A;text-transform:uppercase;letter-spacing:0.4px;">${esc(g.title)} &middot; ${g.profiles.length}</p>\n${g.profiles.map((p) => profileCard(p, link)).join('\n')}`
          )
          .join('\n')
      : args.profiles.map((p) => profileCard(p, link)).join('\n');
  return {
    subject: `${more ? `${n} more` : n} matching candidate${n === 1 ? '' : 's'} for ${role}${args.reference ? ` (${args.reference})` : ''}`,
    html: emailLayout(
      `
      ${iconCircle('&#11088;', '#ecfdf5')}
      ${heading(more ? 'More matched candidates are ready' : 'Your matched candidates are ready')}
      ${subtitle(`${n} profile${n === 1 ? '' : 's'} sourced for ${esc(role)}${args.reference ? ` · ${esc(args.reference)}` : ''}.`)}
      ${greeting(esc(args.recipientName ?? 'there'))}
      ${args.customMessage ? paragraph(multiline(args.customMessage)) : paragraph('Our team has reviewed your requirement and curated these candidates. Open each profile to download the CV and see how to reach them.')}
      ${cards}
      ${args.moreToCome ? paragraph('More candidates are on the way: we will let you know as each batch is ready.') : ''}
      ${button('Review the shortlist', link)}
      ${smallText('Tell us what you think of each candidate on the request page: it helps us if you want more profiles. You can also export them all as a spreadsheet, or their CVs as one ZIP.')}
      ${signature()}
    `,
      `${n} candidate${n === 1 ? '' : 's'} for ${role}.`
    ),
    text:
      `${more ? 'More' : 'Your'} ${n} matching candidate(s) for ${role}${args.reference ? ` (${args.reference})` : ''}:\n\n` +
      (groups.length > 1
        ? groups
            .map(
              (g) =>
                `${g.title}:\n${g.profiles.map((p) => `• ${p.candidateName}${p.candidateHeadline ? ` — ${p.candidateHeadline}` : ''}${p.candidateLocation ? ` (${p.candidateLocation})` : ''}`).join('\n')}`
            )
            .join('\n\n')
        : args.profiles
            .map(
              (p) =>
                `• ${p.candidateName}${p.candidateHeadline ? ` — ${p.candidateHeadline}` : ''}${p.candidateLocation ? ` (${p.candidateLocation})` : ''}`
            )
            .join('\n')) +
      `${args.moreToCome ? '\n\nMore candidates are on the way.' : ''}` +
      `\n\nReview the shortlist and download the CVs: ${link}`,
  };
};

export const assistedHiringJobPostedEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  jobTitle: string;
  jobUrl: string;
  requestUrl: string;
}): EmailTemplate => ({
  subject: `We've set up your job post: ${args.jobTitle}`,
  html: emailLayout(
    `
    ${iconCircle('&#128221;', '#eff6ff')}
    ${heading('Your job post is set up')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`As part of your Assisted Hiring request we've set up <strong>${esc(args.jobTitle)}</strong> on Hire Adda, so candidates can also apply directly. Applications arrive in your dashboard as usual.`)}
    ${buttonRow([
      { text: 'View the job post', href: args.jobUrl },
      { text: 'Open your request', href: args.requestUrl, variant: 'outline' },
    ])}
    ${signature()}
  `,
    `${args.jobTitle} is set up.`
  ),
  text: `We've set up your job post "${args.jobTitle}" for your Assisted Hiring request ${args.reference}.\n\nJob post: ${args.jobUrl}\nYour request: ${args.requestUrl}`,
});

export const assistedHiringMessageEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  fromName: string;
  message: string;
  requestUrl: string;
}): EmailTemplate => ({
  subject: `A message about your Assisted Hiring request ${args.reference}`,
  html: emailLayout(
    `
    ${iconCircle('&#128172;', '#eff6ff')}
    ${heading('A message from your specialist')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`<strong>${esc(args.fromName)}</strong> wrote:`)}
    ${infoBox([{ label: 'Message', value: multiline(args.message) }])}
    ${button('Reply on your request', args.requestUrl)}
    ${signature()}
  `,
    `${args.fromName} sent you a message.`
  ),
  text: `${args.fromName} wrote about your Assisted Hiring request ${args.reference}:\n\n${args.message}\n\nReply on your request: ${args.requestUrl}`,
});

export const assistedHiringExtendedEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  expiresAt: Date;
  reason?: string | null;
  requestUrl: string;
}): EmailTemplate => ({
  subject: `More time on your Assisted Hiring request ${args.reference}`,
  html: emailLayout(
    `
    ${iconCircle('&#128197;', '#ecfdf5')}
    ${heading("We've extended your request")}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${successBox(`Your request now runs until <strong>${esc(longDate(args.expiresAt))}</strong>.`)}
    ${args.reason ? infoBox([{ label: 'Why', value: multiline(args.reason) }]) : ''}
    ${button('Open your request', args.requestUrl)}
    ${signature()}
  `,
    `Now runs until ${longDate(args.expiresAt)}.`
  ),
  text: `Your Assisted Hiring request ${args.reference} now runs until ${longDate(args.expiresAt)}.${args.reason ? `\n\nWhy: ${args.reason}` : ''}\n\nYour request: ${args.requestUrl}`,
});

export const assistedHiringCompletedEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  /** Closed by the sweep at the end of the engagement */
  automatic?: boolean;
  requestUrl: string;
}): EmailTemplate => ({
  subject: `How did we do? Your Assisted Hiring request ${args.reference} is complete`,
  html: emailLayout(
    `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading('Your Assisted Hiring request is complete')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(args.automatic ? 'The engagement has reached its end, so we have closed the request. Your shortlist stays on the request page.' : 'We have closed the request. Your shortlist stays on the request page.')}
    ${paragraph('How did we do? A quick rating helps us look after you better next time.')}
    ${button('Rate the service', `${args.requestUrl}${args.requestUrl.includes('?') ? '&' : '?'}rate=1`)}
    ${smallText('Need another role filled? You can buy Assisted Hiring again from the pricing page.')}
    ${signature()}
  `,
    'Your shortlist stays on the request page.'
  ),
  text: `Your Assisted Hiring request ${args.reference} for ${roleOf(args.roleTitle)} is complete. Your shortlist stays on the request page.\n\nRate the service: ${args.requestUrl}`,
});

export const assistedHiringCancelledEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  reason: string | null;
  /** Cancelled because the order was refunded */
  refunded?: boolean;
  requestUrl: string;
}): EmailTemplate => ({
  subject: `Your Assisted Hiring request ${args.reference} was cancelled`,
  html: emailLayout(
    `
    ${iconCircle('&#10060;', '#fef2f2')}
    ${heading('Assisted Hiring request cancelled')}
    ${subtitle(`For ${esc(roleOf(args.roleTitle))} · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${dangerBox(args.refunded ? 'The order was refunded, so the request is closed and our team has stopped work on it.' : 'Our team has cancelled this request and stopped work on it.')}
    ${args.reason ? infoBox([{ label: 'Reason', value: multiline(args.reason) }]) : ''}
    ${paragraph(`Questions about it? Write to <a href="mailto:${BRAND.supportEmail}" style="color:${BRAND.primary};">${BRAND.supportEmail}</a>.`)}
    ${button('Open your request', args.requestUrl)}
    ${signature()}
  `,
    'The request is closed.'
  ),
  text: `Your Assisted Hiring request ${args.reference} was cancelled.${args.reason ? `\n\nReason: ${args.reason}` : ''}\n\nQuestions? ${BRAND.supportEmail}\nYour request: ${args.requestUrl}`,
});

export const assistedHiringBriefNudgeEmail = (args: {
  name: string;
  reference: string;
  expiresAt: Date | null;
  requestUrl: string;
  /** Roles whose brief is still missing (27 Nov 2026) */
  rolesMissing?: number;
}): EmailTemplate => {
  const several = (args.rolesMissing ?? 1) > 1;
  return {
    subject: several
      ? `Tell us about your ${args.rolesMissing} roles so we can start sourcing (${args.reference})`
      : `Tell us about the role so we can start sourcing (${args.reference})`,
    html: emailLayout(
      `
    ${iconCircle('&#128221;', '#fff7ed')}
    ${heading("We're ready when you are")}
    ${subtitle(`Assisted Hiring · ${esc(args.reference)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(several ? `Your specialist is waiting for the details of ${args.rolesMissing} of your roles. A few lines on each, what the person will do, the skills, location and salary, is enough to get going.` : "Your specialist is waiting for the role's details. A few lines on what the person will do, the skills, location and salary is enough to get going.")}
    ${args.expiresAt ? warningBox(`Your request runs until <strong>${esc(longDate(args.expiresAt))}</strong>.`) : ''}
    ${button(several ? 'Fill in the briefs' : 'Tell us about the role', args.requestUrl)}
    ${signature()}
  `,
      several
        ? 'A few lines about each role gets us going.'
        : 'A few lines about the role gets us going.'
    ),
    text: `Your specialist is waiting for ${several ? `the details of ${args.rolesMissing} of your roles` : "the role's details"} for Assisted Hiring request ${args.reference}.${args.expiresAt ? ` It runs until ${longDate(args.expiresAt)}.` : ''}\n\nFill in the brief: ${args.requestUrl}`,
  };
};

// ── To Hire Adda's team ───────────────────────────────────────────────

/**
 * One alert for the specialists and their managers: a new paid request, one
 * nobody has claimed, the call not booked, nearly due or overdue, and an
 * employer updating the brief, writing, or asking for more.
 */
export const assistedHiringStaffAlertEmail = (args: {
  name: string;
  reference: string;
  roleTitle: string;
  companyName: string;
  headline: string;
  detail?: string | null;
  tone?: 'info' | 'warning' | 'danger';
  link: string;
}): EmailTemplate => {
  const box =
    args.tone === 'danger' ? dangerBox : args.tone === 'warning' ? warningBox : successBox;
  return {
    subject: `[Assisted Hiring] ${args.headline} · ${args.reference} · ${args.companyName}`,
    html: emailLayout(
      `
      ${heading(esc(args.headline))}
      ${greeting(esc(args.name))}
      ${infoBox([
        { label: 'Request', value: esc(args.reference) },
        { label: 'Company', value: esc(args.companyName) },
        { label: 'Role', value: esc(roleOf(args.roleTitle)) },
      ])}
      ${args.detail ? box(multiline(args.detail)) : ''}
      ${button('Open the request', args.link)}
      ${smallText('You get these because you work on the Assisted Hiring queue.')}
    `,
      `${args.reference}: ${args.headline}`
    ),
    text: `${args.headline}\n${args.reference} · ${args.companyName} · ${roleOf(args.roleTitle)}${args.detail ? `\n\n${args.detail}` : ''}\n\nOpen the request: ${args.link}`,
  };
};
