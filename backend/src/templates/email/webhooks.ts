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
  dangerBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * Integrations emails (11 Nov 2026, services/webhooks): a webhook URL was
 * switched off (after failing repeatedly, or by our team), a new API key
 * was made, and a URL or key is held back because the person it acts as
 * left or lost access (access.ts). To the company's owner and everyone with
 * the Integrations permission. Everything a person typed is escaped.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const webhookSwitchedOffEmail = (args: {
  name: string;
  companyName: string;
  url: string;
  /** FAILURES: it failed too often; STAFF: our team switched it off */
  kind: 'FAILURES' | 'STAFF';
  failures?: number;
  lastError?: string | null;
  staffReason?: string | null;
  settingsUrl: string;
}): EmailTemplate => {
  const staff = args.kind === 'STAFF';
  const subject = staff
    ? `A webhook of ${args.companyName} was switched off by Hire Adda`
    : `A webhook of ${args.companyName} was switched off: it kept failing`;
  const why = staff
    ? 'Our team switched off a webhook URL of your company. Messages to it have stopped, and only our team can switch it back on.'
    : `We couldn’t deliver to a webhook URL of your company ${args.failures ?? 'many'} times in a row, so we switched it off. Messages to it have stopped.`;
  return {
    subject,
    html: emailLayout(
      `
    ${iconCircle(staff ? '&#9940;' : '&#9888;&#65039;', '#fef2f2')}
    ${heading(staff ? 'A webhook was switched off' : 'A webhook kept failing')}
    ${subtitle(esc(args.companyName))}
    ${greeting(esc(args.name))}
    ${paragraph(esc(why))}
    ${infoBox([
      { label: 'URL', value: esc(args.url) },
      ...(staff
        ? [{ label: 'Why', value: esc(args.staffReason ?? 'Not given') }]
        : [{ label: 'Last error', value: esc(args.lastError ?? 'Unknown') }]),
    ])}
    ${
      staff
        ? dangerBox(
            'If you think this is a mistake, reply to this email or contact support and quote the URL.'
          )
        : warningBox(
            'Fix what makes your server fail (it must answer with a 2xx status within 10 seconds), then switch the URL back on in Settings → Webhooks. You can send a test first.'
          )
    }
    ${button('Open webhook settings', args.settingsUrl)}
    ${smallText(`Questions? Write to ${BRAND.supportEmail}.`)}
    ${signature()}
  `,
      subject
    ),
    text: `${why} URL: ${args.url}. ${
      staff
        ? `Why: ${args.staffReason ?? 'Not given'}.`
        : `Last error: ${args.lastError ?? 'Unknown'}. Fix it, then switch the URL back on in Settings → Webhooks.`
    } ${args.settingsUrl}`,
  };
};

export const apiKeyCreatedEmail = (args: {
  name: string;
  companyName: string;
  keyName: string;
  prefix: string;
  createdByName: string;
  scopes: string[];
  settingsUrl: string;
}): EmailTemplate => {
  const subject = `A new API key for ${args.companyName}`;
  return {
    subject,
    html: emailLayout(
      `
    ${iconCircle('&#128273;', '#eef2ff')}
    ${heading('A new API key was made')}
    ${subtitle(esc(args.companyName))}
    ${greeting(esc(args.name))}
    ${paragraph(`${esc(args.createdByName)} made an API key for your company. It can read the company’s data through the Hire Adda API.`)}
    ${infoBox([
      { label: 'Name', value: esc(args.keyName) },
      { label: 'Key starts with', value: esc(args.prefix) },
      { label: 'Access', value: esc(args.scopes.join(', ')) },
    ])}
    ${warningBox('If you don’t recognise this key, revoke it now in Settings → Webhooks &amp; API.')}
    ${button('Review API keys', args.settingsUrl)}
    ${signature()}
  `,
      subject
    ),
    text: `${args.createdByName} made an API key "${args.keyName}" (starts with ${args.prefix}) for ${args.companyName}, with access to ${args.scopes.join(', ')}. If you don't recognise it, revoke it: ${args.settingsUrl}`,
  };
};

export const integrationHeldBackEmail = (args: {
  name: string;
  companyName: string;
  /** WEBHOOK: a URL holds events back; API_KEY: a key's requests are refused */
  kind: 'WEBHOOK' | 'API_KEY';
  /** The URL, or the key's name */
  label: string;
  /** Why, as a clause: "Ravi Kumar, who set this URL up, is no longer on the team" */
  problem: string;
  settingsUrl: string;
}): EmailTemplate => {
  const webhook = args.kind === 'WEBHOOK';
  const subject = webhook
    ? `A webhook of ${args.companyName} is holding events back`
    : `An API key of ${args.companyName} is being refused`;
  const rule = webhook
    ? 'A webhook URL sends only what the person who set it up can see in the dashboard.'
    : 'An API key reads only what the person who made it can see in the dashboard.';
  const effect = webhook
    ? `${args.problem}, so we aren’t sending the URL what they can’t see.`
    : `${args.problem}, so we refuse the key’s requests for what they can’t see.`;
  const fix = webhook
    ? 'Someone on your team who can see these events can take the URL over in Settings → Webhooks &amp; API (or delete it). Messages held back until then can be sent again from its delivery log.'
    : 'Make a new key from an account that has the access, switch your system over to it, and revoke this one in Settings → Webhooks &amp; API.';
  return {
    subject,
    html: emailLayout(
      `
    ${iconCircle('&#9888;&#65039;', '#fffbeb')}
    ${heading(webhook ? 'A webhook is holding events back' : 'An API key is being refused')}
    ${subtitle(esc(args.companyName))}
    ${greeting(esc(args.name))}
    ${paragraph(`${esc(rule)} ${esc(effect)}`)}
    ${infoBox([
      { label: webhook ? 'URL' : 'Key', value: esc(args.label) },
      { label: 'Why', value: esc(args.problem) },
    ])}
    ${warningBox(fix)}
    ${button(webhook ? 'Open webhook settings' : 'Review API keys', args.settingsUrl)}
    ${smallText(`Questions? Write to ${BRAND.supportEmail}.`)}
    ${signature()}
  `,
      subject
    ),
    text: `${rule} ${effect} ${webhook ? 'URL' : 'Key'}: ${args.label}. ${fix.replace(/&amp;/g, '&')} ${args.settingsUrl}`,
  };
};
