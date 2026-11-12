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

export const profileCompletionReminder = (name: string, progress: number): EmailTemplate => {
  const remaining = 100 - progress;
  const progressBarFill = Math.min(Math.max(progress, 0), 100);

  return {
    subject: `Your Profile is ${progress}% Complete — Finish It Today`,
    html: emailLayout(
      `
            ${iconCircle('&#128100;', '#eef2ff')}
            ${heading('Complete Your Profile')}
            ${subtitle(`You're ${remaining}% away from a fully optimized profile.`)}
            ${greeting(name)}
            ${paragraph("Candidates with 100% complete profiles get <strong>up to 5x more interview invitations</strong>. Don't miss out on opportunities!")}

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
            </table>

            ${paragraph('Here are some things you can add to boost your profile:')}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
              <tr>
                <td style="padding:8px 0;font-size:15px;color:#374151;line-height:1.8;">
                  &bull;&nbsp;&nbsp;Professional summary and headline<br>
                  &bull;&nbsp;&nbsp;Work experience and achievements<br>
                  &bull;&nbsp;&nbsp;Skills, certifications, and education<br>
                  &bull;&nbsp;&nbsp;Upload a professional photo and resume
                </td>
              </tr>
            </table>
            ${button('Complete Your Profile', `${BRAND.url}/profile`)}
            ${divider()}
            ${smallText('You\'re receiving this because your Hire Adda profile is incomplete. <a href="' + BRAND.url + '/settings/notifications" style="color:' + BRAND.textSecondary + ';text-decoration:underline;">Manage email preferences</a>')}
            ${signature()}
        `,
      `Your Hire Adda profile is ${progress}% complete. Finish it to get 5x more interviews.`
    ),
    text: `Hi ${name}, your profile is ${progress}% complete. Candidates with complete profiles get 5x more interview calls. Complete it now: ${BRAND.url}/profile`,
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
