import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  divider,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/** Text for HTML */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const profileCompletionReminder = (
  name: string,
  progress: number,
  /**
   * Their career stage and the one thing to do next (27 Nov 2026;
   * services/profile-completeness.ts); without them, the general list
   */
  opts: { stage?: 'FRESHER' | 'EXPERIENCED'; nextStep?: string | null } = {}
): EmailTemplate => {
  const remaining = 100 - progress;
  const fresher = opts.stage === 'FRESHER';
  const things = fresher
    ? [
        'Your education, with its passing year',
        'A project, an internship or a certification',
        'The skills you use',
        'A resume: make one from your profile in a click',
      ]
    : [
        'Professional summary and headline',
        'Work experience and achievements',
        'Skills, certifications, and education',
        'Upload a professional photo and resume',
      ];
  const progressBarFill = Math.min(Math.max(progress, 0), 100);
  // Not started: signed up but never saved a profile (left onboarding before
  // finishing or skipping it), so the guided set-up rather than a 0% bar
  // (jobs/profile-reminder.worker.ts, 13 Nov 2026)
  const notStarted = progress <= 0;
  const link = notStarted ? `${BRAND.url}/candidate/onboarding` : `${BRAND.url}/profile`;
  const progressBar = notStarted
    ? ''
    : `
            <!-- Progress Bar -->
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;">
              <tr>
                <td>
                  <div style="background-color:#e5e7eb;border-radius:20px;height:12px;overflow:hidden;">
                    <div style="background-color:${progress >= 80 ? BRAND.success : progress >= 50 ? BRAND.warning : BRAND.primary};width:${progressBarFill}%;height:12px;border-radius:20px;"></div>
                  </div>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;">
                    <tr>
                      <td style="font-size:14px;font-weight:700;color:${BRAND.text};">${progress}% Complete</td>
                      <td align="right" style="font-size:13px;color:${BRAND.textMuted};">${remaining}% remaining</td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>`;

  return {
    subject: notStarted
      ? 'Finish setting up your Hire Adda profile'
      : `Your Profile is ${progress}% Complete — Finish It Today`,
    html: emailLayout(
      `
            ${iconCircle('&#128100;', '#eef2ff')}
            ${heading(notStarted ? 'Set Up Your Profile' : 'Complete Your Profile')}
            ${subtitle(notStarted ? "You signed up, but your profile hasn't been set up yet." : `You're ${remaining}% away from a fully optimized profile.`)}
            ${greeting(name)}
            ${paragraph(notStarted ? "Employers searching for candidates can't find you until your profile has your details, and it takes about five minutes." : "Candidates with 100% complete profiles get <strong>up to 5x more interview invitations</strong>. Don't miss out on opportunities!")}
            ${progressBar}

            ${!notStarted && opts.nextStep ? paragraph(`<strong>Your next step:</strong> ${esc(opts.nextStep)}.`) : ''}
            ${paragraph(notStarted ? 'Here is what to add:' : 'Here are some things you can add to boost your profile:')}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
              <tr>
                <td style="padding:8px 0;font-size:15px;color:#374151;line-height:1.8;">
                  ${things.map((t) => `&bull;&nbsp;&nbsp;${t}`).join('<br>')}
                </td>
              </tr>
            </table>
            ${button(notStarted ? 'Set Up Your Profile' : 'Complete Your Profile', link)}
            ${divider()}
            ${smallText((notStarted ? "You're receiving this because you signed up for Hire Adda but haven't set up your profile." : "You're receiving this because your Hire Adda profile is incomplete.") + ' <a href="' + BRAND.url + '/settings/notifications" style="color:' + BRAND.textSecondary + ';text-decoration:underline;">Manage email preferences</a>')}
            ${signature()}
        `,
      notStarted
        ? 'Add your details so employers can find you.'
        : `Your Hire Adda profile is ${progress}% complete. Finish it to get 5x more interviews.`
    ),
    text: notStarted
      ? `Hi ${name}, you signed up for Hire Adda but haven't set up your profile yet. Employers can't find you until you add your details: ${link}`
      : `Hi ${name}, your profile is ${progress}% complete.${opts.nextStep ? ` Your next step: ${opts.nextStep}.` : ''} Candidates with complete profiles get 5x more interview calls. Complete it now: ${link}`,
  };
};

export const onboardingWelcomeEmployer = (name: string, companyName: string): EmailTemplate => ({
  subject: `Set Up Your Company Profile — ${companyName}`,
  html: emailLayout(
    `
        ${iconCircle('&#127970;', '#eef2ff')}
        ${heading('Welcome, Employer!')}
        ${subtitle(`Let's set up ${companyName} on Hire Adda.`)}
        ${greeting(name)}
        ${paragraph(`Thanks for registering <strong>${companyName}</strong> on Hire Adda. To start attracting top talent, we recommend completing these steps:`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 24px 0;">
          <tr>
            <td style="padding:8px 0;font-size:15px;color:#374151;line-height:1.8;">
              <strong style="color:${BRAND.primary};">1.</strong>&nbsp;&nbsp;Add your company description and logo<br>
              <strong style="color:${BRAND.primary};">2.</strong>&nbsp;&nbsp;Set up your industry and company size<br>
              <strong style="color:${BRAND.primary};">3.</strong>&nbsp;&nbsp;Post your first job opening<br>
              <strong style="color:${BRAND.primary};">4.</strong>&nbsp;&nbsp;Configure notification preferences
            </td>
          </tr>
        </table>
        ${paragraph('Companies with complete profiles receive <strong>2x more applications</strong> from qualified candidates.')}
        ${button('Set Up Company Profile', `${BRAND.url}/employer/onboarding`)}
        ${signature()}
    `,
    `Set up ${companyName} on Hire Adda to start hiring.`
  ),
  text: `Hi ${name}, set up ${companyName} on Hire Adda to start attracting talent: ${BRAND.url}/employer/onboarding`,
});

const escName = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A candidate who signs in but hasn't touched their profile in three months
 * (jobs/stale-profile.worker.ts, at most once every 90 days; until 11 Nov
 * 2026 it reached them in-app only).
 */
export const staleProfileReminder = (name: string): EmailTemplate => ({
  subject: 'Is your Hire Adda profile still up to date?',
  html: emailLayout(
    `
        ${iconCircle('&#128221;', BRAND.bgMuted)}
        ${heading('Keep your profile up to date')}
        ${greeting(escName(name))}
        ${paragraph("Your profile hasn't changed in over three months. Employers searching for candidates see what's on it now, so a new job, skill or certificate you haven't added can cost you a match.")}
        ${button('Update your profile', `${BRAND.url}/candidate/profile`)}
        ${smallText('We send this at most once every three months.')}
        ${signature()}
    `,
    "Your profile hasn't changed in over three months."
  ),
  text: `Hi ${name}, your Hire Adda profile hasn't changed in over three months. Employers see what's on it now, so add any new job, skill or certificate: ${BRAND.url}/candidate/profile`,
});

/** How long, in words: "a year", "2 years" */
const yearsWord = (years: number) => (years <= 1 ? 'a year' : `${years} years`);

/** What a long-unchanged profile most likely has out of date */
const OUTDATED_PARTS = [
  'Your current job, title and total experience',
  'Skills and certificates you have gained since',
  'A fresh resume',
  'Where you want to work, your expected salary and notice period',
];

/**
 * A candidate whose profile hasn't changed in a year or more (12 Nov 2026):
 * says how long and since when. Sent once at each full year to someone who
 * no longer signs in (services/untouched-profile-reminders.ts), and by the
 * stale-profile reminder in its place when a signed-in candidate's profile
 * is a year old or more (jobs/stale-profile.worker.ts).
 */
export const untouchedProfileReminder = (args: {
  name: string;
  /** Full years since the last update: 1 or more */
  years: number;
  lastUpdated: Date;
  /** Once a year (no longer signs in), or every three months (still does) */
  cadence?: 'yearly' | 'quarterly';
}): EmailTemplate => {
  const span = yearsWord(Math.max(1, Math.floor(args.years)));
  const since = args.lastUpdated.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const profileUrl = `${BRAND.url}/candidate/profile`;
  const howOften =
    args.cadence === 'quarterly'
      ? 'We send this at most once every three months.'
      : 'We send this once a year while your profile stays unchanged.';
  const parts = OUTDATED_PARTS.map(
    (part) =>
      `<tr><td style="padding:4px 0;font-size:15px;color:${BRAND.text};line-height:1.6;">` +
      `<span style="color:${BRAND.primary};font-weight:700;">&#10003;</span>&nbsp;&nbsp;${part}</td></tr>`
  ).join('');
  return {
    subject: `Your Hire Adda profile hasn't been updated in ${span}`,
    html: emailLayout(
      `
        ${iconCircle('&#128197;', BRAND.bgMuted)}
        ${heading(`It's been ${span} since you updated your profile`)}
        ${greeting(escName(args.name))}
        ${paragraph(`Your profile was last updated on <strong>${since}</strong>. Employers who search for candidates still see it as it was then: your job, skills and experience from ${span} ago.`)}
        ${paragraph('A few minutes is enough to bring it up to date:')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px 0;">${parts}</table>
        ${button('Update your profile', profileUrl)}
        ${smallText(`${howOften} Not looking for work right now? <a href="${BRAND.url}/settings/notifications" style="color:${BRAND.textSecondary};text-decoration:underline;">Manage email preferences</a>`)}
        ${signature()}
    `,
      `Employers still see the profile you last updated on ${since}.`
    ),
    text: `Hi ${args.name}, your Hire Adda profile hasn't been updated in ${span} (last on ${since}). Employers still see it as it was then. Update your current job, skills, resume and job preferences: ${profileUrl}`,
  };
};

/**
 * An employer who signed up but never finished setting up their company
 * (services/employer-onboarding-reminders.ts, 13 Nov 2026): what's still
 * missing, and a link back to the set-up. `missing`: what to add, in plain
 * words; `last`: the last of these reminders.
 */
export const employerOnboardingReminder = (args: {
  name: string;
  companyName: string | null;
  missing: string[];
  last?: boolean;
}): EmailTemplate => {
  const setupUrl = `${BRAND.url}/employer/onboarding`;
  const company = args.companyName ? escName(args.companyName) : null;
  const items = args.missing
    .map(
      (item) =>
        `<tr><td style="padding:4px 0;font-size:15px;color:${BRAND.text};line-height:1.6;">` +
        `<span style="color:${BRAND.primary};font-weight:700;">&#8226;</span>&nbsp;&nbsp;${escName(item)}</td></tr>`
    )
    .join('');
  const howOften = args.last
    ? "This is the last reminder we'll send about it."
    : 'We send this once a week, a few times at most, until your company is set up.';
  return {
    subject: args.companyName
      ? `Finish setting up ${args.companyName} on Hire Adda`
      : 'Finish setting up your company on Hire Adda',
    html: emailLayout(
      `
        ${iconCircle('&#127970;', '#eef2ff')}
        ${heading('Finish setting up your company')}
        ${greeting(escName(args.name))}
        ${paragraph(`You signed up to hire on Hire Adda, but ${company ? `<strong>${company}</strong>` : 'your company'} isn't fully set up yet. A few details are still missing:`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 16px 0;">${items}</table>
        ${paragraph('It takes a few minutes, and you pick up where you left off. Candidates who look at your jobs then see a complete company page.')}
        ${button('Finish setting up', setupUrl)}
        ${divider()}
        ${smallText(`${howOften} <a href="${BRAND.url}/settings/notifications" style="color:${BRAND.textSecondary};text-decoration:underline;">Manage email preferences</a>`)}
        ${signature()}
    `,
      'A few details are still missing from your company on Hire Adda.'
    ),
    text: `Hi ${args.name}, you signed up to hire on Hire Adda, but ${args.companyName ?? 'your company'} isn't fully set up yet. Still to add: ${args.missing.join('; ')}. Finish setting up: ${setupUrl}`,
  };
};
