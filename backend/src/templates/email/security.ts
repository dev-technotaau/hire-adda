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
  successBox,
  warningBox,
  dangerBox,
  divider,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

export const twoFactorEnabled = (method: string): EmailTemplate => ({
  subject: 'Two-Factor Authentication Enabled — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128737;', BRAND.successLight)}
        ${heading('2FA Successfully Enabled')}
        ${subtitle('Your account security has been upgraded.')}
        ${successBox(`Two-factor authentication has been enabled using <strong>${method}</strong>. Your account is now significantly more secure.`)}
        ${paragraph("From now on, you'll need to provide a verification code from your authenticator app each time you sign in.")}
        ${warningBox("Keep your recovery codes in a safe place. If you lose access to your authenticator, you'll need these codes to regain access to your account.")}
        ${divider()}
        ${smallText('If you did not enable 2FA, your account may be compromised. Contact support immediately.')}
        ${button('Review Security Settings', `${BRAND.url}/settings/security`)}
        ${signature()}
    `,
    'Two-factor authentication has been enabled on your Hire Adda account.'
  ),
  text: `Two-factor authentication has been enabled using ${method}. Your Hire Adda account is now more secure. If you didn't do this, contact support immediately.`,
});

export const twoFactorDisabled = (method: string): EmailTemplate => ({
  subject: 'Two-Factor Authentication Disabled — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9888;', BRAND.warningLight)}
        ${heading('2FA Has Been Disabled')}
        ${subtitle('Your account protection level has changed.')}
        ${warningBox(`Two-factor authentication (<strong>${method}</strong>) has been removed from your account. Your account is now less secure.`)}
        ${paragraph('We strongly recommend keeping 2FA enabled to protect your account from unauthorized access.')}
        ${button('Re-enable 2FA', `${BRAND.url}/settings/security`)}
        ${divider()}
        ${dangerBox('If you did not disable 2FA, someone may have access to your account. <strong>Change your password immediately</strong> and contact support.')}
        ${signature()}
    `,
    'Two-factor authentication has been disabled on your Hire Adda account.'
  ),
  text: `Two-factor authentication (${method}) has been disabled on your Hire Adda account. If you didn't do this, change your password immediately and contact support.`,
});

/**
 * New two-factor backup codes replaced the old ones (mfa.service
 * regenerateBackupCodes). The codes themselves are never emailed. Until 6 Nov
 * 2026 this sent the "2FA enabled" email, which told the reader 2FA had been
 * enabled "using Backup Codes Regenerated".
 */
export const backupCodesRegenerated = (time: string): EmailTemplate => ({
  subject: 'Backup Codes Regenerated — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128273;', BRAND.warningLight)}
        ${heading('New Backup Codes Created')}
        ${subtitle('Your two-factor authentication backup codes were replaced.')}
        ${infoBox([{ label: 'Created On', value: time }])}
        ${paragraph("Your old backup codes no longer work. Keep the new ones somewhere safe: each one signs you in once when you can't use your authenticator app.")}
        ${dangerBox('If you did not create new backup codes, someone may have access to your account. <strong>Change your password immediately</strong> and contact support.')}
        ${button('Review Security Settings', `${BRAND.url}/settings/security`)}
        ${signature()}
    `,
    'New two-factor backup codes were created for your Hire Adda account.'
  ),
  text: `New two-factor authentication backup codes were created for your Hire Adda account on ${time}. Your old codes no longer work. If you didn't do this, change your password immediately and contact support: ${BRAND.url}/settings/security`,
});

export const passwordChanged = (time: string): EmailTemplate => ({
  subject: 'Password Changed Successfully — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', BRAND.successLight)}
        ${heading('Password Updated')}
        ${subtitle('Your account password has been changed.')}
        ${successBox('Your Hire Adda password was successfully updated.')}
        ${infoBox([{ label: 'Changed On', value: time }])}
        ${paragraph('If you made this change, no further action is needed.')}
        ${dangerBox('If you did not change your password, your account may be compromised. <strong>Reset your password immediately</strong> and contact our support team.')}
        ${button('Review Account Security', `${BRAND.url}/settings/security`)}
        ${signature()}
    `,
    `Your Hire Adda password was changed on ${time}.`
  ),
  text: `Your Hire Adda password was changed on ${time}. If you didn't do this, reset your password immediately and contact support.`,
});

/**
 * A sign-in with Google or LinkedIn confirmed an address nobody had confirmed,
 * on an account someone had made with a password (unconfirmed-account.ts,
 * 26 Dec 2026). `provider` is null when it has no name to show, `mobile` when
 * the account has no number. The account's name isn't used: a stranger may have
 * typed it.
 */
export const oldSignInRemoved = (a: {
  provider: string | null;
  /** The account's number, all but its last digits hidden */
  mobile: string | null;
  settingsUrl: string;
}): EmailTemplate => {
  const how = a.provider ? `with ${a.provider}` : 'through another account of yours';
  return {
    subject: 'Your Old Password Was Removed — Hire Adda',
    html: emailLayout(
      `
        ${iconCircle('&#128274;', BRAND.successLight)}
        ${heading('Your Old Password Was Removed')}
        ${paragraph('Hi there,')}
        ${paragraph(`You signed in to Hire Adda ${how}, which confirmed that this email address is yours. Nobody had confirmed it before, so we can't tell who set the password on the account. It no longer works, and you don't need to do anything to stay signed in.`)}
        ${infoBox([
          {
            label: 'Sign in',
            value: a.provider ? `With ${a.provider}, as you just did` : 'As you just did',
          },
          ...(a.mobile
            ? [{ label: 'Mobile number', value: `${a.mobile}: confirm it in Settings` }]
            : []),
        ])}
        ${warningBox(`Please check the name${a.mobile ? ', the mobile number' : ''} and the other details on your account. They were typed when it was created. If that wasn't you, change whatever isn't yours.`)}
        ${button('Check Your Details', a.settingsUrl)}
        ${divider()}
        ${smallText('Would you like a password too? Sign out, then choose “Forgot password” on the sign-in page and set your own.')}
        ${signature()}
    `,
      'We removed a password that was set before your email address was confirmed.'
    ),
    text: `Hi there, you signed in to Hire Adda ${how}, which confirmed that this email address is yours. Nobody had confirmed it before, so we can't tell who set the password on the account. It no longer works. Please check the name and the other details on your account: they were typed when it was created.${a.mobile ? ` The mobile number (${a.mobile}) needs confirming in Settings.` : ''} ${a.settingsUrl} To set a password of your own, sign out and choose "Forgot password" on the sign-in page.`,
  };
};

export const emailChanged = (name: string, newEmail: string): EmailTemplate => ({
  subject: 'Email Address Updated — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#9993;', '#eef2ff')}
        ${heading('Email Address Updated')}
        ${greeting(name)}
        ${paragraph(`Your Hire Adda account email has been changed to <strong>${newEmail}</strong>.`)}
        ${infoBox([{ label: 'New Email', value: newEmail }])}
        ${paragraph('All future communications will be sent to your new email address.')}
        ${warningBox('If you did not make this change, your account may have been compromised. Please <a href="mailto:' + BRAND.supportEmail + '" style="color:#92400e;font-weight:600;">contact support</a> immediately.')}
        ${button('Review Account Settings', `${BRAND.url}/settings`)}
        ${signature()}
    `,
    `Your Hire Adda email has been updated to ${newEmail}.`
  ),
  text: `Hi ${name}, your Hire Adda email has been changed to ${newEmail}. If you didn't do this, contact support immediately at ${BRAND.supportEmail}.`,
});

export const accountLockedOut = (name: string, unlockTime?: string): EmailTemplate => ({
  subject: 'Account Temporarily Locked — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128683;', BRAND.errorLight)}
        ${heading('Account Temporarily Locked')}
        ${greeting(name)}
        ${dangerBox('Your account has been temporarily locked due to multiple failed sign-in attempts.')}
        ${unlockTime ? paragraph(`Your account will be automatically unlocked at <strong>${unlockTime}</strong>.`) : paragraph('Please wait a few minutes before trying again.')}
        ${paragraph("If you're having trouble signing in, you can reset your password to regain access immediately.")}
        ${button('Reset Your Password', `${BRAND.url}/auth/forgot-password`)}
        ${divider()}
        ${warningBox('If you did not attempt to sign in, someone may be trying to access your account. We recommend changing your password and enabling two-factor authentication.')}
        ${signature()}
    `,
    'Your Hire Adda account has been temporarily locked due to multiple failed sign-in attempts.'
  ),
  text: `Hi ${name}, your Hire Adda account has been temporarily locked due to multiple failed sign-in attempts.${unlockTime ? ` It will unlock at ${unlockTime}.` : ''} Reset your password: ${BRAND.url}/auth/forgot-password`,
});

export const sessionRevokedAll = (name: string): EmailTemplate => ({
  subject: 'All Sessions Revoked — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', BRAND.warningLight)}
        ${heading('All Sessions Revoked')}
        ${greeting(name)}
        ${warningBox('All active sessions on your Hire Adda account have been signed out.')}
        ${paragraph("This means you'll need to sign in again on all your devices. This action is typically performed for security reasons.")}
        ${paragraph('If you performed this action, no further steps are needed. If not, please change your password immediately.')}
        ${button('Sign In Again', `${BRAND.url}/auth/login`)}
        ${signature()}
    `,
    'All sessions on your Hire Adda account have been revoked.'
  ),
  text: `Hi ${name}, all active sessions on your Hire Adda account have been signed out. If you didn't do this, change your password immediately.`,
});

export const sessionReauthCode = (otp: string): EmailTemplate => ({
  subject: 'Your code to sign out other devices — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', BRAND.warningLight)}
        ${heading('Confirm it’s you')}
        ${subtitle('Use this code to sign out of all your other devices on Hire Adda.')}
        ${otpBlock(otp)}
        ${warningBox('This code expires in <strong>10 minutes</strong>. If you didn’t ask to sign out your other devices, ignore this email and <strong>change your password</strong>.')}
        ${divider()}
        ${smallText('Never share this code with anyone. Hire Adda will never ask you for it.')}
        ${signature()}
    `,
    'Your code to sign out your other devices on Hire Adda.'
  ),
  text: `Your code to sign out of all your other devices on Hire Adda is: ${otp}. It expires in 10 minutes. If you didn't ask for this, ignore this email and change your password.`,
});

/**
 * Confirming it's them before a mobile number is added to the account or
 * changed (reauth.service.ts). Sent only to an account with no password and no
 * two-factor: a verified number can reset the password by text, so adding one
 * takes the same proof as any other way into the account.
 */
export const mobileNumberReauthCode = (otp: string): EmailTemplate => ({
  subject: 'Your code to add or change your mobile number — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', BRAND.warningLight)}
        ${heading('Confirm it’s you')}
        ${subtitle('Use this code to add or change the mobile number on your Hire Adda account.')}
        ${otpBlock(otp)}
        ${warningBox('This code expires in <strong>10 minutes</strong>. If you didn’t ask to add or change a mobile number, ignore this email: nothing changes without this code. Then sign out of your other devices in <strong>Settings → Security</strong>.')}
        ${divider()}
        ${smallText('Never share this code with anyone. Hire Adda will never ask you for it.')}
        ${signature()}
    `,
    'Your code to add or change the mobile number on your Hire Adda account.'
  ),
  text: `Your code to add or change the mobile number on your Hire Adda account is: ${otp}. It expires in 10 minutes. If you didn't ask for this, ignore this email (nothing changes without this code) and sign out of your other devices in Settings, Security.`,
});

/**
 * Confirming it's them before the account is deleted (reauth.service.ts). Sent
 * only to an account with no password and no two-factor.
 */
export const accountDeletionReauthCode = (otp: string): EmailTemplate => ({
  subject: 'Your code to delete your account — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128274;', BRAND.warningLight)}
        ${heading('Confirm it’s you')}
        ${subtitle('Use this code to ask for your Hire Adda account to be deleted.')}
        ${otpBlock(otp)}
        ${warningBox('This code expires in <strong>10 minutes</strong>. If you didn’t ask to delete your account, ignore this email: nothing is deleted without this code. Then sign out of your other devices in <strong>Settings → Security</strong>.')}
        ${divider()}
        ${smallText('Never share this code with anyone. Hire Adda will never ask you for it.')}
        ${signature()}
    `,
    'Your code to delete your Hire Adda account.'
  ),
  text: `Your code to ask for your Hire Adda account to be deleted is: ${otp}. It expires in 10 minutes. If you didn't ask for this, ignore this email (nothing is deleted without this code) and sign out of your other devices in Settings, Security.`,
});

/** `minutes`: how long this code lasts */
export const mfaRecoveryOtp = (otp: string, minutes: number): EmailTemplate => ({
  subject: 'MFA Recovery Code — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128272;', BRAND.errorLight)}
        ${heading('MFA Recovery Code')}
        ${subtitle('Use this code to disable two-factor authentication and regain access to your account.')}
        ${otpBlock(otp)}
        ${dangerBox(`This code expires in <strong>${minutesText(minutes)}</strong>. If you did not request this, your account credentials may be compromised — <strong>change your password immediately</strong>.`)}
        ${paragraph('After using this code, two-factor authentication will be <strong>removed</strong> from your account. We strongly recommend re-enabling 2FA once you regain access.')}
        ${divider()}
        ${smallText('Never share this code with anyone. Hire Adda will never ask for your recovery code.')}
        ${signature()}
    `,
    'Your MFA recovery code for Hire Adda.'
  ),
  text: `Your MFA recovery code is: ${otp}. This code expires in ${minutesText(minutes)}. Use it to disable two-factor authentication and regain access. If you didn't request this, change your password immediately.`,
});
