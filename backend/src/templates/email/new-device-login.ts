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
  dangerBox,
  divider,
  iconCircle,
  smallText,
} from './_layout';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * An account was signed in to from a device it hasn't used before (the
 * device check after every sign-in; see device-security.service). The first
 * device an account is seen on is remembered without an email.
 */
export const newDeviceLoginEmail = (args: {
  name: string;
  /** "Chrome on Windows" */
  device: string;
  /** "Bengaluru, India", when the IP address could be placed */
  location: string | null;
  ipAddress: string | null;
  /** When it happened, as shown to the reader */
  time: string;
  /** The account's security settings: sessions, password, two-factor */
  securityUrl: string;
}): EmailTemplate => ({
  subject: `New sign-in on ${args.device} — Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#128241;', '#eef2ff')}
    ${heading('New device sign-in')}
    ${subtitle("Your Hire Adda account was just signed in to from a device we haven't seen before.")}
    ${greeting(esc(args.name))}
    ${infoBox([
      { label: 'Device', value: esc(args.device) },
      ...(args.location ? [{ label: 'Approximate location', value: esc(args.location) }] : []),
      ...(args.ipAddress ? [{ label: 'IP address', value: esc(args.ipAddress) }] : []),
      { label: 'When', value: esc(args.time) },
    ])}
    ${paragraph("If this was you, there's nothing to do: we'll recognise this device from now on.")}
    ${dangerBox("<strong>Not you?</strong> Change your password straight away, then sign out of your other devices and turn on two-factor authentication. You'll find all three in your security settings.")}
    ${button('Review security settings', args.securityUrl)}
    ${divider()}
    ${smallText('The location is estimated from the IP address and may not be exact.')}
    ${signature()}
  `,
    `New sign-in on ${esc(args.device)}${args.location ? ` near ${esc(args.location)}` : ''}.`
  ),
  text: `Hi ${args.name},\n\nYour Hire Adda account was just signed in to from a new device.\n\nDevice: ${args.device}${args.location ? `\nApproximate location: ${args.location}` : ''}${args.ipAddress ? `\nIP address: ${args.ipAddress}` : ''}\nWhen: ${args.time}\n\nIf this was you, there's nothing to do. If it wasn't, change your password straight away and sign out of your other devices: ${args.securityUrl}`,
});
