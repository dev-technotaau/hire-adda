import { getDomain } from 'tldts';

/**
 * Whose address is this? Splits work email from personal and throwaway
 * mail, so the help desk can show the sender's company and the hiring
 * enquiry pipeline can score a lead.
 */

/** Personal mail providers (exact registrable domains). */
const FREE_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.in',
  'yahoo.co.uk',
  'ymail.com',
  'rocketmail.com',
  'outlook.com',
  'outlook.in',
  'hotmail.com',
  'hotmail.co.in',
  'hotmail.co.uk',
  'live.com',
  'live.in',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'zoho.com',
  'zohomail.in',
  'zohomail.com',
  'rediffmail.com',
  'rediff.com',
  'yandex.com',
  'yandex.ru',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'mail.com',
  'inbox.com',
  'tutanota.com',
  'tuta.io',
  'fastmail.com',
  'hey.com',
  'mail.ru',
  'qq.com',
  '163.com',
  '126.com',
  'sify.com',
  'indiatimes.com',
  'hushmail.com',
]);

/** Providers that hand out throwaway inboxes. */
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.info',
  'sharklasers.com',
  'yopmail.com',
  '10minutemail.com',
  'temp-mail.org',
  'tempmail.com',
  'throwawaymail.com',
  'trashmail.com',
  'getnada.com',
  'maildrop.cc',
  'dispostable.com',
  'emailondeck.com',
  'mintemail.com',
  'fakeinbox.com',
  'mohmal.com',
]);

/** Country variants of the big providers ("yahoo.fr", "outlook.de", …). */
const FREE_MAIL_LABEL =
  /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|aol|proton|protonmail|zoho|zohomail|rediffmail|yandex|gmx|tutanota|fastmail)\./i;

/** The registrable domain of an email address ("ops.acme.co.in" → "acme.co.in"). */
export function emailDomainOf(email: string | null | undefined): string | null {
  const at = (email ?? '').trim().toLowerCase().lastIndexOf('@');
  if (at < 1) return null;
  const host = (email ?? '')
    .trim()
    .toLowerCase()
    .slice(at + 1);
  if (!host || !host.includes('.')) return null;
  return (getDomain(host) ?? host).toLowerCase();
}

export function isFreeMailDomain(domain: string | null | undefined): boolean {
  if (!domain) return false;
  const d = domain.toLowerCase();
  return FREE_MAIL_DOMAINS.has(d) || FREE_MAIL_LABEL.test(d);
}

export function isDisposableDomain(domain: string | null | undefined): boolean {
  return !!domain && DISPOSABLE_DOMAINS.has(domain.toLowerCase());
}

/**
 * The company domain behind a work address, or null for personal and
 * throwaway mail.
 */
export function officialDomainOf(email: string | null | undefined): string | null {
  const domain = emailDomainOf(email);
  if (!domain || isFreeMailDomain(domain) || isDisposableDomain(domain)) return null;
  return domain;
}
