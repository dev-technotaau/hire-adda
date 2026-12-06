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
        ${paragraph('If you did not create an account on Hire Adda, you can safely ignore this email.')}
        ${signature()}
    `,
      `Your Hire Adda verification code is ${otp}`
    ),
    text: `Your Hire Adda email verification code is: ${otp}. Or verify directly: ${link}. This code is valid for 10 minutes. Do not share this code with anyone.`,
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

export const accountDeletionRequested = (name: string): EmailTemplate => ({
  subject: 'Account Deletion Requested — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128465;', BRAND.warningLight)}
        ${heading('Account Deletion Requested')}
        ${greeting(name)}
        ${paragraph('We received a request to delete your Hire Adda account.')}
        ${warningBox('Your account and all associated data will be permanently deleted after <strong>30 days</strong>.')}
        ${paragraph('To cancel this request, simply log in to your account before the deletion date.')}
        ${paragraph('If you did not request this, please sign in immediately and contact our support team.')}
        ${button('Sign In to Cancel', `${BRAND.url}/auth/login`)}
        ${signature()}
    `,
    'Your account deletion request has been received.'
  ),
  text: `Hi ${name}, we received a request to delete your Hire Adda account. Your account will be permanently deleted after 30 days. To cancel, log in before the deletion date. If you did not request this, sign in immediately.`,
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
