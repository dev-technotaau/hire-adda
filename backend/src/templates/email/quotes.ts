import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  warningBox,
  iconCircle,
  smallText,
  infoBox,
} from './_layout';

/**
 * Quote emails (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * For both kinds of quote (CV Enterprise, Assisted Hiring):
 * - the customer's confirmation that we have their quote (there was none);
 * - an offer that waits on an account (a guest's: sign up with the email);
 * - an offer about to expire, and one that expired.
 * For Assisted Hiring: the staff alert for a new quote, and the offer itself
 * (its roles, vacancies and the candidates promised; the CV Enterprise offer
 * email lists CV unlocks and seats, which this has none of).
 *
 * Everything a person typed is escaped.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

const inr = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100);

/** "28 Nov 2026", India's calendar day */
const day = (d: Date | string) =>
  (typeof d === 'string' ? new Date(d) : d).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

export type QuoteKindName = 'CV_ENTERPRISE' | 'ASSISTED_HIRING';

const KIND_NAME: Record<QuoteKindName, string> = {
  CV_ENTERPRISE: 'CV Enterprise',
  ASSISTED_HIRING: 'Assisted Hiring',
};

/** A role as the emails list it */
export interface QuoteEmailRole {
  title: string;
  vacancies: number;
  /** "Senior · ₹15–30 lakh a year" */
  detail?: string | null;
  /** Candidates promised (offers only) */
  profiles?: number;
}

const roleTable = (roles: QuoteEmailRole[], withProfiles: boolean): string => {
  if (!roles.length) return '';
  const rows = roles
    .map(
      (r) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0F172A;">
          <strong>${esc(r.title)}</strong>${r.detail ? `<br><span style="font-size:12px;color:#64748b;">${esc(r.detail)}</span>` : ''}
        </td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0F172A;text-align:right;white-space:nowrap;">${r.vacancies} ${r.vacancies === 1 ? 'vacancy' : 'vacancies'}</td>
        ${withProfiles ? `<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0F172A;text-align:right;white-space:nowrap;">${r.profiles ?? 0} candidates</td>` : ''}
      </tr>`
    )
    .join('');
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;overflow:hidden;">
      ${rows}
    </table>`;
};

const rolesText = (roles: QuoteEmailRole[], withProfiles: boolean) =>
  roles
    .map(
      (r) =>
        `• ${r.title}: ${r.vacancies} ${r.vacancies === 1 ? 'vacancy' : 'vacancies'}${withProfiles ? `, ${r.profiles ?? 0} candidates` : ''}${r.detail ? ` (${r.detail})` : ''}`
    )
    .join('\n');

// ── To the customer ───────────────────────────────────────────────────

/**
 * We have their quote. A signed-in customer follows it on their quote page;
 * a guest is asked to sign up with the same email, which links the quote and
 * any offer to the account.
 */
export const quoteReceivedCustomerEmail = (args: {
  kind: QuoteKindName;
  name: string;
  companyName: string;
  /** Their quote page, or (a guest) the sign-up page */
  url: string;
  signedIn: boolean;
  email: string;
  /** Assisted Hiring: the roles they asked for */
  roles?: QuoteEmailRole[];
  /** CV Enterprise: what they asked for, in a line or two */
  summary?: string | null;
  /** When our team answers by */
  respondBy?: Date | null;
  /**
   * An address the sender didn't prove (27 Nov 2026): nothing they typed is
   * read back (names, company, roles), only counts and dates
   */
  plain?: boolean;
}): EmailTemplate => {
  const kind = KIND_NAME[args.kind];
  const roles = args.roles ?? [];
  const plain = Boolean(args.plain);
  const vacancies = roles.reduce((n, r) => n + r.vacancies, 0);
  const counted = roles.length
    ? `${roles.length} ${roles.length === 1 ? 'role' : 'roles'}, ${vacancies} ${vacancies === 1 ? 'vacancy' : 'vacancies'}`
    : null;
  return {
    subject: `We have your ${kind} quote request`,
    html: emailLayout(
      `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading('We have your quote request')}
    ${subtitle(plain ? esc(kind) : `${esc(kind)} · ${esc(args.companyName)}`)}
    ${greeting(plain ? 'there' : esc(args.name))}
    ${paragraph(`Thank you. Our team is reviewing it and will send you a custom offer${args.respondBy ? ` by <strong>${esc(day(args.respondBy))}</strong>` : ' within 24 hours'}. We may call you first to understand it better.`)}
    ${roles.length ? (plain ? paragraph(`It asks for ${counted}.`) : roleTable(roles, false)) : ''}
    ${args.summary ? paragraph(multiline(args.summary)) : ''}
    ${plain ? smallText("Didn't ask us for a quote? Someone may have typed your address by mistake: you can ignore this email.") : ''}
    ${button(args.signedIn ? 'See your quote' : 'Create your employer account', args.url)}
    ${args.signedIn ? smallText('Your offer will appear on this page as soon as it is ready.') : smallText(`Sign up with <strong>${esc(args.email)}</strong> and your quote and offer will be waiting in your account. Already have one? Sign in with that email.`)}
    ${signature()}
  `,
      `We'll send your ${kind} offer soon.`
    ),
    text: `We have your ${kind} quote request${plain ? '' : ` for ${args.companyName}`}. Our team will send you a custom offer${args.respondBy ? ` by ${day(args.respondBy)}` : ' within 24 hours'}.${roles.length ? (plain ? `\n\nIt asks for ${counted}.` : `\n\n${rolesText(roles, false)}`) : ''}${args.summary ? `\n\n${args.summary}` : ''}\n\n${args.signedIn ? 'Your quote' : `Sign up with ${args.email} to see your offer`}: ${args.url}${plain ? "\n\nDidn't ask us for a quote? You can ignore this email." : ''}`,
  };
};

/** The customer's Assisted Hiring offer: the price, the roles and candidates promised, the dates */
export const assistedHiringOfferEmail = (args: {
  name: string;
  companyName: string;
  totalPaise: number;
  basePricePaise?: number;
  gstInclusive: boolean;
  /** Days the service runs once paid */
  validityDays: number;
  roles: QuoteEmailRole[];
  offerExpiresAt: Date | string | null;
  acceptUrl: string;
  inclusions?: string[];
  customerNote?: string | null;
  /** A guest: accepting needs an account with this email */
  guestEmail?: string | null;
}): EmailTemplate => {
  const price =
    !args.gstInclusive && typeof args.basePricePaise === 'number'
      ? `${inr(args.basePricePaise)} + GST (${inr(args.totalPaise)} in all)`
      : `${inr(args.totalPaise)} (GST included)`;
  const candidates = args.roles.reduce((n, r) => n + (r.profiles ?? 0), 0);
  const vacancies = args.roles.reduce((n, r) => n + r.vacancies, 0);
  const inclusions = (args.inclusions ?? []).filter(Boolean);
  return {
    subject: `Your Assisted Hiring offer is ready: ${inr(args.totalPaise)}`,
    html: emailLayout(
      `
    ${iconCircle('&#128221;', '#eef2ff')}
    ${heading('Your Assisted Hiring offer is ready')}
    ${subtitle(`Tailored for ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`We have priced the hiring you asked for: ${args.roles.length} ${args.roles.length === 1 ? 'role' : 'roles'}, ${vacancies} ${vacancies === 1 ? 'vacancy' : 'vacancies'}, and ${candidates} matched candidates delivered on Hire Adda.`)}
    ${infoBox([
      { label: 'Price', value: esc(price) },
      { label: 'Service', value: `${args.validityDays} days from payment` },
      ...(args.offerExpiresAt
        ? [{ label: 'Offer valid until', value: esc(day(args.offerExpiresAt)) }]
        : []),
    ])}
    ${roleTable(args.roles, true)}
    ${inclusions.length ? paragraph(`<strong>What's included</strong><br>${inclusions.map((i) => `&#10003; ${esc(i)}`).join('<br>')}`) : ''}
    ${args.customerNote ? paragraph(`<strong>A note from our team</strong><br>${multiline(args.customerNote)}`) : ''}
    ${args.offerExpiresAt ? warningBox(`Accept and pay by <strong>${esc(day(args.offerExpiresAt))}</strong>: the offer ends then.`) : ''}
    ${button(args.guestEmail ? 'Create your account to accept' : 'Review and accept', args.acceptUrl)}
    ${args.guestEmail ? smallText(`Sign up (or sign in) with <strong>${esc(args.guestEmail)}</strong>: the offer is waiting in that account.`) : ''}
    ${signature()}
  `,
      `Your Assisted Hiring offer: ${inr(args.totalPaise)}.`
    ),
    text: `Your Assisted Hiring offer for ${args.companyName}: ${price}, ${args.validityDays} days of service.\n\n${rolesText(args.roles, true)}${args.offerExpiresAt ? `\n\nAccept and pay by ${day(args.offerExpiresAt)}.` : ''}${args.guestEmail ? `\n\nSign up or sign in with ${args.guestEmail} to accept it.` : ''}\n\n${args.acceptUrl}`,
  };
};

/**
 * A guest's CV Enterprise offer: it waits on an account with the quote's
 * email (the CV Enterprise offer email itself goes to accounts).
 */
export const cvEnterpriseGuestOfferEmail = (args: {
  name: string;
  companyName: string;
  totalPaise: number;
  offerExpiresAt: Date | string | null;
  signupUrl: string;
  email: string;
  inclusions?: string[];
  customerNote?: string | null;
}): EmailTemplate => {
  const inclusions = (args.inclusions ?? []).filter(Boolean);
  return {
    subject: `Your CV Enterprise offer is ready: ${inr(args.totalPaise)}`,
    html: emailLayout(
      `
    ${iconCircle('&#128221;', '#eef2ff')}
    ${heading('Your CV Enterprise offer is ready')}
    ${subtitle(`Tailored for ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`We have prepared a custom plan for ${inr(args.totalPaise)} (GST included).`)}
    ${inclusions.length ? paragraph(`<strong>What's included</strong><br>${inclusions.map((i) => `&#10003; ${esc(i)}`).join('<br>')}`) : ''}
    ${args.customerNote ? paragraph(`<strong>A note from our team</strong><br>${multiline(args.customerNote)}`) : ''}
    ${args.offerExpiresAt ? warningBox(`Accept and pay by <strong>${esc(day(args.offerExpiresAt))}</strong>: the offer ends then.`) : ''}
    ${button('Create your account to accept', args.signupUrl)}
    ${smallText(`Sign up (or sign in) with <strong>${esc(args.email)}</strong>: the offer is waiting in that account.`)}
    ${signature()}
  `,
      `Your CV Enterprise offer: ${inr(args.totalPaise)}.`
    ),
    text: `Your CV Enterprise offer for ${args.companyName}: ${inr(args.totalPaise)}.${args.offerExpiresAt ? ` Accept and pay by ${day(args.offerExpiresAt)}.` : ''}\n\nSign up or sign in with ${args.email} to accept it: ${args.signupUrl}`,
  };
};

/** An offer ends in a day (or less) */
export const offerExpiringEmail = (args: {
  kind: QuoteKindName;
  name: string;
  companyName: string;
  totalPaise: number;
  expiresAt: Date | string;
  url: string;
  /** Accepted already: only the payment is left */
  accepted: boolean;
}): EmailTemplate => {
  const kind = KIND_NAME[args.kind];
  return {
    subject: `Your ${kind} offer ends ${day(args.expiresAt)}`,
    html: emailLayout(
      `
    ${iconCircle('&#9200;', '#fff7ed')}
    ${heading('Your offer ends soon')}
    ${subtitle(`${esc(kind)} · ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph(`Your custom ${esc(kind)} offer (${inr(args.totalPaise)}) ends on <strong>${esc(day(args.expiresAt))}</strong>. ${args.accepted ? 'You accepted it: complete the payment before then to start.' : 'Accept and pay before then to start.'}`)}
    ${button(args.accepted ? 'Complete the payment' : 'Review and accept', args.url)}
    ${smallText("Need more time, or a change? Reply to this email and we'll help.")}
    ${signature()}
  `,
      `Your offer ends ${day(args.expiresAt)}.`
    ),
    text: `Your ${kind} offer for ${args.companyName} (${inr(args.totalPaise)}) ends on ${day(args.expiresAt)}. ${args.accepted ? 'Complete the payment' : 'Accept and pay'} before then: ${args.url}`,
  };
};

/** An offer ended unpaid */
export const offerExpiredEmail = (args: {
  kind: QuoteKindName;
  name: string;
  companyName: string;
  url: string;
}): EmailTemplate => {
  const kind = KIND_NAME[args.kind];
  return {
    subject: `Your ${kind} offer has ended`,
    html: emailLayout(
      `
    ${iconCircle('&#8987;', '#f1f5f9')}
    ${heading('Your offer has ended')}
    ${subtitle(`${esc(kind)} · ${esc(args.companyName)}`)}
    ${greeting(esc(args.name))}
    ${paragraph("The custom offer on your quote ended before it was paid. Still hiring? Ask us for a new offer and we'll send one.")}
    ${button('Open your quote', args.url)}
    ${signature()}
  `,
      `Your ${kind} offer has ended.`
    ),
    text: `Your ${kind} offer for ${args.companyName} ended before it was paid. Ask us for a new one: ${args.url}`,
  };
};

// ── To Hire Adda's team ───────────────────────────────────────────────

/** A new Assisted Hiring quote (the CV Enterprise one is billing quoteReceivedEmail) */
export const assistedHiringQuoteStaffEmail = (args: {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  roles: QuoteEmailRole[];
  timeline?: string | null;
  respondBy?: Date | null;
  reviewUrl: string;
}): EmailTemplate => {
  const vacancies = args.roles.reduce((n, r) => n + r.vacancies, 0);
  return {
    subject: `[QUOTE] New Assisted Hiring lead: ${args.companyName} (${args.roles.length} ${args.roles.length === 1 ? 'role' : 'roles'}, ${vacancies} ${vacancies === 1 ? 'vacancy' : 'vacancies'})`,
    html: emailLayout(
      `
    ${iconCircle('&#128231;', '#eff6ff')}
    ${heading('New Assisted Hiring quote')}
    ${infoBox([
      { label: 'Company', value: esc(args.companyName) },
      { label: 'Contact', value: esc(args.contactPerson) },
      { label: 'Email', value: esc(args.email) },
      { label: 'Phone', value: esc(args.phone) },
      ...(args.timeline ? [{ label: 'Hiring', value: esc(args.timeline) }] : []),
      ...(args.respondBy ? [{ label: 'Respond by', value: esc(day(args.respondBy)) }] : []),
    ])}
    ${roleTable(args.roles, false)}
    ${button('Open the quote', args.reviewUrl)}
    ${signature()}
  `,
      `${args.companyName}: ${args.roles.length} roles.`
    ),
    text: `[QUOTE] Assisted Hiring: ${args.companyName} (${args.contactPerson}, ${args.email}, ${args.phone}).\n\n${rolesText(args.roles, false)}\n\nReview: ${args.reviewUrl}`,
  };
};
