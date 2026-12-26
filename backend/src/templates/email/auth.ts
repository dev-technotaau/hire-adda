import type { EmailTemplate } from '../../types/notification-templates';
import { minutesText } from '../../utils/minutes-text';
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
  warningBox,
  dangerBox,
  iconCircle,
  smallText,
  divider,
  BRAND,
} from './_layout';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const welcomeEmail = (name: string): EmailTemplate => ({
  subject: "Welcome to Hire Adda — Let's Get Started",
  html: emailLayout(
    `
        ${iconCircle('&#127881;', '#eef2ff')}
        ${heading('Welcome to Hire Adda!')}
        ${subtitle('Your journey to the perfect career match starts here.')}
        ${greeting(name)}
        ${paragraph("Thank you for joining Hire Adda. We're a platform that connects talented professionals with outstanding companies, and we're thrilled to have you on board.")}
        ${paragraph("Here's how to make the most of your account:")}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 24px 0;">
          <tr>
            <td style="padding:12px 0;font-size:15px;color:#374151;line-height:1.7;">
              <strong style="color:${BRAND.primary};">1.</strong>&nbsp;&nbsp;Complete your profile to stand out to recruiters<br>
              <strong style="color:${BRAND.primary};">2.</strong>&nbsp;&nbsp;Set your job preferences and alert criteria<br>
              <strong style="color:${BRAND.primary};">3.</strong>&nbsp;&nbsp;Upload your resume for AI-powered matching<br>
              <strong style="color:${BRAND.primary};">4.</strong>&nbsp;&nbsp;Explore curated job recommendations
            </td>
          </tr>
        </table>
        ${button('Complete Your Profile', `${BRAND.url}/profile`)}
        ${divider()}
        ${smallText('Candidates with complete profiles receive up to 5x more interview invitations.')}
        ${signature()}
    `,
    `Welcome to Hire Adda, ${name}! Complete your profile to get started.`
  ),
  text: `Welcome to Hire Adda, ${name}! Thank you for joining. Complete your profile to get started: ${BRAND.url}/profile`,
});

/**
 * A new account's code, with a button that uses it. The link names the
 * account, since a code alone doesn't say whose it is. Only for a new account:
 * using this code signs it in (changing an email has `changeEmailOtp`).
 * It also names whose sign-in it is (`role`: candidate, employer or staff), so
 * the page's way back to sign in opens that one (5 Dec 2026).
 */
export const verifyEmail = (
  otp: string,
  accountId: string,
  role?: 'candidate' | 'employer' | 'staff'
): EmailTemplate => {
  const link = `${BRAND.url}/auth/verify-email?token=${otp}&account=${accountId}${role ? `&role=${role}` : ''}`;
  return {
    subject: 'Verify Your Email Address — Hire Adda',
    html: emailLayout(
      `
        ${iconCircle('&#9993;', '#eef2ff')}
        ${heading('Verify Your Email')}
        ${subtitle('Enter the code below or click the button to verify your email.')}
        ${paragraph('Your 6-digit verification code:')}
        ${otpBlock(otp)}
        ${smallText('Tap the code to select it, then copy.')}
        ${button('Verify My Email', link)}
        ${warningBox('This code expires in <strong>10 minutes</strong>. Do not share this code with anyone.')}
        ${paragraph("If you weren't expecting this, someone else may have typed your address. Don't use the code or the button: the account stays closed until you do. You can safely ignore this email.")}
        ${signature()}
    `,
      `Your Hire Adda verification code is ${otp}`
    ),
    text: `Your Hire Adda email verification code is: ${otp}. Or verify directly: ${link}. This code is valid for 10 minutes. Do not share this code with anyone. If you weren't expecting this, someone else may have typed your address: don't use the code or the link, and the account stays closed.`,
  };
};

/**
 * Sent to an account's new email address before it changes: the code alone,
 * with no link. Whoever reads it at a mistyped address must not be able to do
 * anything with it.
 */
export const changeEmailOtp = (otp: string): EmailTemplate => ({
  subject: 'Confirm Your New Email Address — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9993;', '#eef2ff')}
        ${heading('Confirm Your New Email')}
        ${subtitle('Enter this code to start using this email address.')}
        ${paragraph('Someone asked to use this email address for their Hire Adda account. If it was you, enter this code on the page where you started the change:')}
        ${otpBlock(otp)}
        ${smallText('Tap the code to select it, then copy.')}
        ${warningBox('This code expires in <strong>10 minutes</strong>. Do not share this code with anyone.')}
        ${paragraph('If it wasn’t you, you can safely ignore this email. Without the code, nothing changes.')}
        ${signature()}
    `,
    `Your Hire Adda code for this email address is ${otp}`
  ),
  text: `Someone asked to use this email address for their Hire Adda account. If it was you, enter this code on the page where you started the change: ${otp}. It is valid for 10 minutes. If it wasn't you, ignore this email: without the code, nothing changes.`,
});

export const passwordReset = (resetLink: string): EmailTemplate => ({
  subject: 'Reset Your Password — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', '#fef3c7')}
        ${heading('Reset Your Password')}
        ${subtitle('We received a request to reset your password.')}
        ${paragraph('Click the button below to set a new password for your account. This link is valid for <strong>1 hour</strong>.')}
        ${button('Reset Password', resetLink)}
        ${warningBox('If you did not request a password reset, please ignore this email or <a href="mailto:' + BRAND.supportEmail + '" style="color:#92400e;font-weight:600;">contact support</a> if you believe your account may be compromised.')}
        ${divider()}
        ${smallText("If the button above doesn't work, copy and paste this link into your browser:")}
        ${smallText(`<a href="${resetLink}" style="color:${BRAND.primary};word-break:break-all;">${resetLink}</a>`)}
        ${signature()}
    `,
    'Reset your Hire Adda password. This link is valid for 1 hour.'
  ),
  text: `Reset your Hire Adda password using this link: ${resetLink}. This link is valid for 1 hour. If you didn't request this, please ignore this email.`,
});

/**
 * A sign-in from somewhere the account couldn't have travelled to since its
 * last one (utils/impossible-travel; notification.service
 * notifySuspiciousSignIn). Until 6 Nov 2026 this was the "New Sign-In
 * Detected" email sent under another subject, so the viewer showed a subject
 * no one received. Everything that came with the sign-in is escaped: whoever
 * signed in chose their browser's description of itself.
 */
export const suspiciousSignIn = (args: {
  name: string | null;
  /** When it happened, as shown to the reader */
  time: string;
  ipAddress: string;
  /** "Chrome 130 on Windows" (utils/user-agent describeUserAgent) */
  device: string | null;
  /** What the check saw (utils/impossible-travel): places from IP geolocation */
  travel: { distanceKm: number; from: string; to: string; minutes: number } | null;
}): EmailTemplate => ({
  subject: 'Suspicious Sign-In Detected — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9888;', BRAND.errorLight)}
        ${heading('Suspicious Sign-In Detected')}
        ${subtitle('Someone signed in to your Hire Adda account from an unusual location.')}
        ${args.name ? greeting(esc(args.name)) : ''}
        ${warningBox(
          args.travel
            ? `This sign-in was <strong>${args.travel.distanceKm.toLocaleString('en-IN')} km</strong> from your previous one (${esc(args.travel.from)} to ${esc(args.travel.to)}), only ${minutesText(args.travel.minutes)} later: too far to have travelled in the time.`
            : 'The sign-in came from a place too far from where you last signed in to have travelled there in the time since.'
        )}
        ${infoBox([
          { label: 'Date & Time', value: esc(args.time) },
          { label: 'IP Address', value: esc(args.ipAddress) },
          ...(args.device ? [{ label: 'Device', value: esc(args.device) }] : []),
        ])}
        ${paragraph('If this was you, for example on a VPN or a work network, no action is needed.')}
        ${dangerBox("<strong>Not you?</strong> Change your password immediately, then sign out of your other devices and turn on two-factor authentication. You'll find all three in your security settings.")}
        ${button('Review Account Security', `${BRAND.url}/settings/security`)}
        ${signature()}
    `,
    `Unusual sign-in to your Hire Adda account from ${esc(args.ipAddress)}.`
  ),
  text: `${args.name ? `Hi ${args.name},\n\n` : ''}Someone signed in to your Hire Adda account from an unusual location.${args.travel ? ` It was ${args.travel.distanceKm.toLocaleString('en-IN')} km from your previous sign-in (${args.travel.from} to ${args.travel.to}), only ${minutesText(args.travel.minutes)} later.` : ''}\n\nWhen: ${args.time}\nIP address: ${args.ipAddress}${args.device ? `\nDevice: ${args.device}` : ''}\n\nIf this was you, no action is needed. If it wasn't, change your password immediately and sign out of your other devices: ${BRAND.url}/settings/security`,
});

/** `deletesOn`: the day the account goes, as people read it ("21 Jan 2027") */
export const accountDeletionRequested = (name: string, deletesOn: string): EmailTemplate => ({
  subject: `Your account will be deleted on ${deletesOn} — Hire Adda`,
  html: emailLayout(
    `
        ${iconCircle('&#128465;', BRAND.warningLight)}
        ${heading('Your account will be deleted')}
        ${greeting(name)}
        ${paragraph('As you asked, we will delete your Hire Adda account and your details.')}
        ${warningBox(`It is deleted on <strong>${esc(deletesOn)}</strong>, and can't be brought back after that.`)}
        ${paragraph('Changed your mind? Sign in before then and choose <strong>Keep my account</strong> in your settings.')}
        ${paragraph('Until then employers can’t find you in our candidate search, and nothing more is charged. Your invoices and payment records are kept, as the law asks.')}
        ${button('Open my settings', `${BRAND.url}/settings/account`)}
        ${paragraph('<strong>Didn’t ask for this?</strong> Sign in, choose Keep my account, then change your password.')}
        ${signature()}
    `,
    `Your Hire Adda account will be deleted on ${deletesOn}.`
  ),
  text: `Hi ${name}, as you asked, we will delete your Hire Adda account and your details on ${deletesOn}. It can't be brought back after that.\n\nChanged your mind? Sign in before then and choose "Keep my account" in your settings: ${BRAND.url}/settings/account\n\nUntil then employers can't find you in our candidate search, and nothing more is charged. Your invoices and payment records are kept, as the law asks.\n\nDidn't ask for this? Sign in, choose Keep my account, then change your password.`,
});

/** The request was taken back in time (account-deletion/request.ts keepAccount). */
export const accountKept = (name: string): EmailTemplate => ({
  subject: 'Your account stays — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9989;', BRAND.successLight)}
        ${heading('Your account stays')}
        ${greeting(name)}
        ${paragraph('You chose to keep your Hire Adda account, so it won’t be deleted.')}
        ${paragraph('Autopay that was stopped, jobs that were closed and teams you left stay that way until you set them up again.')}
        ${button('Go to my account', `${BRAND.url}/settings/account`)}
        ${paragraph('<strong>Wasn’t this you?</strong> Change your password now, and sign out of your other devices in Settings → Security.')}
        ${signature()}
    `,
    'Your Hire Adda account won’t be deleted.'
  ),
  text: `Hi ${name}, you chose to keep your Hire Adda account, so it won't be deleted.\n\nAutopay that was stopped, jobs that were closed and teams you left stay that way until you set them up again: ${BRAND.url}/settings/account\n\nWasn't this you? Change your password now, and sign out of your other devices in Settings, Security.`,
});

/** Sent to the address the account had, once it is gone (account-deletion/purge.ts). */
export const accountDeleted = (name: string | null): EmailTemplate => ({
  subject: 'Your account has been deleted — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128075;', '#eef2ff')}
        ${heading('Your account has been deleted')}
        ${greeting(name || 'there')}
        ${paragraph('Your Hire Adda account is gone, and with it your profile, resumes, applications and messages. We won’t email you again.')}
        ${paragraph('We keep only what the law asks: any invoices and payment records, and a sealed copy of your registration details for 180 days.')}
        ${paragraph('You’re welcome back any time: you can sign up again with this email address.')}
        ${signature()}
    `,
    'Your Hire Adda account has been deleted.'
  ),
  text: `Hi ${name || 'there'}, your Hire Adda account is gone, and with it your profile, resumes, applications and messages. We won't email you again.\n\nWe keep only what the law asks: any invoices and payment records, and a sealed copy of your registration details for 180 days.\n\nYou're welcome back any time: you can sign up again with this email address.`,
});

export const accountDeactivated = (name: string): EmailTemplate => ({
  subject: 'Your Account Has Been Deactivated — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9888;', BRAND.errorLight)}
        ${heading('Account Deactivated')}
        ${greeting(name)}
        ${paragraph('Your Hire Adda account has been deactivated. You will no longer be able to sign in or access your profile.')}
        ${paragraph("If you believe this was done in error, please contact our support team and we'll be happy to assist you.")}
        ${button('Contact Support', `mailto:${BRAND.supportEmail}`)}
        ${signature()}
    `,
    'Your Hire Adda account has been deactivated.'
  ),
  text: `Hi ${name}, your Hire Adda account has been deactivated. If you believe this was done in error, contact support at ${BRAND.supportEmail}.`,
});

export const accountSuspended = (name: string, reason?: string): EmailTemplate => ({
  subject: 'Your Account Has Been Suspended — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128683;', BRAND.warningLight)}
        ${heading('Account Suspended')}
        ${greeting(name)}
        ${paragraph('Your Hire Adda account has been temporarily suspended.')}
        ${reason ? warningBox(`<strong>Reason:</strong> ${reason}`) : ''}
        ${paragraph('During the suspension period, you will not be able to sign in or access platform features. Your data remains safe and intact.')}
        ${paragraph('If you have questions about this action or wish to appeal, please reach out to our support team.')}
        ${button('Contact Support', `mailto:${BRAND.supportEmail}`)}
        ${signature()}
    `,
    'Your Hire Adda account has been suspended.'
  ),
  text: `Hi ${name}, your Hire Adda account has been suspended.${reason ? ` Reason: ${reason}.` : ''} Contact support at ${BRAND.supportEmail} for assistance.`,
});

export const accountReactivated = (name: string): EmailTemplate => ({
  subject: 'Your Account Has Been Reactivated — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9989;', BRAND.successLight)}
        ${heading('Account Reactivated')}
        ${greeting(name)}
        ${paragraph('Great news! Your Hire Adda account has been reactivated. You can now sign in and access all platform features.')}
        ${paragraph('We recommend reviewing your profile and updating any information that may have changed.')}
        ${button('Sign In to Your Account', `${BRAND.url}/auth/login`)}
        ${signature()}
    `,
    'Your Hire Adda account has been reactivated!'
  ),
  text: `Hi ${name}, your Hire Adda account has been reactivated. You can now sign in at ${BRAND.url}/auth/login.`,
});

/** `minutes`: how long this code lasts. Codes staff send don't last as long as one people ask for. */
export const passwordResetOtp = (otp: string, minutes: number): EmailTemplate => ({
  subject: 'Password Reset Code — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', '#fef3c7')}
        ${heading('Password Reset Code')}
        ${subtitle('Use this code to reset your password.')}
        ${paragraph('You requested a password reset. Enter the code below to set a new password:')}
        ${otpBlock(otp)}
        ${warningBox(`This code expires in <strong>${minutesText(minutes)}</strong>. Do not share this code with anyone.`)}
        ${paragraph('If you did not request a password reset, you can safely ignore this email. Your password will not be changed.')}
        ${signature()}
    `,
    `Your Hire Adda password reset code is ${otp}`
  ),
  text: `Your Hire Adda password reset code is: ${otp}. This code is valid for ${minutesText(minutes)}. If you didn't request this, ignore this email.`,
});

export const changePasswordOtp = (otp: string): EmailTemplate => ({
  subject: 'Confirm Password Change — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128272;', '#eef2ff')}
        ${heading('Confirm Password Change')}
        ${subtitle('Enter this code to confirm your password change.')}
        ${paragraph('You initiated a password change on your Hire Adda account. Use the code below to confirm:')}
        ${otpBlock(otp)}
        ${warningBox('This code expires in <strong>10 minutes</strong>. Do not share this code with anyone.')}
        ${paragraph('If you did not request this change, please secure your account immediately by resetting your password.')}
        ${button('Review Account Security', `${BRAND.url}/settings/security`)}
        ${signature()}
    `,
    `Your Hire Adda password change confirmation code is ${otp}`
  ),
  text: `Your Hire Adda password change code is: ${otp}. This code is valid for 10 minutes. If you didn't request this, secure your account immediately.`,
});
