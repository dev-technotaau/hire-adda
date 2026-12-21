import net from 'net';
import { currentRequest } from '../audit/context';
import { env } from '../config/env';
import { AppError } from '../middleware/error';

/**
 * Mailbox sign-ins and the mail server's fail2ban (21 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Everything in the cluster reaches the mail server from one address,
 * 172.16.1.1 (the Docker bridge in front of it). fail2ban bans an address
 * after 6 failed sign-ins in a week, so a few wrong passwords sent from here
 * would ban the whole cluster for a week: app email, the support inbox,
 * webmail and the alerts all stop (2 Dec, and 18 to 21 Dec 2026).
 *
 * Three rules for the staff mailbox (the one-on-one webmail):
 *  - Say who is signing in. Dovecot trusts 172.16.1.1
 *    (login_trusted_networks, infra/mail/config/dovecot.cf) to name the real
 *    client in an IMAP ID sent before signing in, so a staff member's typing
 *    mistakes count against their own address, never the cluster's. Only a
 *    request has someone behind it: a background connection names no one.
 *  - On our own mail server, only IMAP checks a password. An SMTP sign-in
 *    can't name anyone, so its failures always count against the cluster.
 *    There IMAP and SMTP are one mailbox with one password: sending signs in
 *    exactly as IMAP does, and only after IMAP has accepted the password.
 *  - Never repeat a refused password, IMAP or SMTP. Signing in again with it
 *    can only fail again. The refusal stands until the account is saved
 *    again (evictImap) or the backend restarts.
 */

/** The names an account can give our own mail server (infra/mail/DNS-RECORDS.md). */
const PUBLIC_MAIL_HOST = 'mail.hireadda.in';
/** The cluster service the app's own mail goes through (also IMAP_HOST in production). */
const CLUSTER_MAIL_SERVICE = 'mailserver-external';

export function isOwnMailServer(host: string | null | undefined): boolean {
  const h = (host ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  if (h === PUBLIC_MAIL_HOST) return true;
  if (h === CLUSTER_MAIL_SERVICE || h.startsWith(`${CLUSTER_MAIL_SERVICE}.`)) return true;
  const systemHost = (env.IMAP_HOST ?? '').trim().toLowerCase();
  return systemHost !== '' && h === systemHost;
}

/** Both of the account's servers are ours: its SMTP sign-in is its IMAP sign-in. */
export function onOwnMailServer(a: { imapHost: string; smtpHost: string }): boolean {
  return isOwnMailServer(a.imapHost) && isOwnMailServer(a.smtpHost);
}

/**
 * Our server for one of IMAP and SMTP and another for the other: then the SMTP
 * password would be a separate one, checked only by an SMTP sign-in on our server.
 */
export function assertOneServerKind(a: { imapHost: string; smtpHost: string }): void {
  if (isOwnMailServer(a.imapHost) !== isOwnMailServer(a.smtpHost)) {
    throw new AppError(
      `Use ${PUBLIC_MAIL_HOST} for both IMAP and SMTP, or for neither.`,
      400,
      'EMAIL_ACCOUNT_SERVERS_SPLIT'
    );
  }
}

/**
 * Never a visitor's address: private networks (the cluster and the Docker bridge
 * in front of the mail server among them), loopback, link-local, carrier NAT
 * and "unspecified". Naming one of these would at best mean nothing, and at
 * worst name the cluster itself.
 */
const NOT_A_VISITOR = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  NOT_A_VISITOR.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  NOT_A_VISITOR.addSubnet(address, prefix, 'ipv6');
}

/** The public address of the person whose request is being served, or null. */
export function requesterAddress(): string | null {
  const ip = currentRequest()?.ip;
  if (!ip) return null;
  const plain = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
  const family = net.isIP(plain);
  if (!family) return null;
  return NOT_A_VISITOR.check(plain, family === 4 ? 'ipv4' : 'ipv6') ? null : plain;
}

/** IMAP ID fields naming the person signing in (imapflow's `clientInfo`), when there is one. */
export function originatingClientInfo(): { 'x-originating-ip': string } | undefined {
  const ip = requesterAddress();
  return ip ? { 'x-originating-ip': ip } : undefined;
}

/**
 * The mail server refused the user name or password. Not a network fault or a
 * timeout, and not "[UNAVAILABLE]", Dovecot's "try again later" when its sign-in
 * service is busy.
 */
export function isSignInRefused(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { authenticationFailed?: unknown; serverResponseCode?: unknown };
  return e.authenticationFailed === true && e.serverResponseCode !== 'UNAVAILABLE';
}

/**
 * nodemailer's error for a refused SMTP sign-in (535 and the like, or no
 * credentials at all). A 4xx answer means "try again later", not a wrong password.
 */
export function isSmtpSignInRefused(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; responseCode?: unknown };
  if (e.code !== 'EAUTH') return false;
  return !(typeof e.responseCode === 'number' && e.responseCode < 500);
}

/** Accounts whose IMAP password the mail server refused, in this process. */
const REFUSED = new Set<string>();
/** Accounts whose SMTP password the mail server refused, in this process. */
const SMTP_REFUSED = new Set<string>();

export function markSignInRefused(accountId: string): void {
  REFUSED.add(accountId);
}

export function signInRefused(accountId: string): boolean {
  return REFUSED.has(accountId);
}

export function markSmtpRefused(accountId: string): void {
  SMTP_REFUSED.add(accountId);
}

export function smtpRefused(accountId: string): boolean {
  return SMTP_REFUSED.has(accountId);
}

/** The account was saved again (new details, perhaps a new password) or deleted. */
export function clearSignInRefusal(accountId: string): void {
  REFUSED.delete(accountId);
  SMTP_REFUSED.delete(accountId);
}

export function signInRefusedError(): AppError {
  return new AppError(
    "The mail server refused this mailbox's password. Update it in the account settings, then try again.",
    409,
    'EMAIL_ACCOUNT_SIGN_IN_REFUSED'
  );
}

export function smtpSignInRefusedError(): AppError {
  return new AppError(
    "The mail server refused this mailbox's SMTP password. Update it in the account settings, then try again.",
    409,
    'EMAIL_ACCOUNT_SMTP_SIGN_IN_REFUSED'
  );
}
