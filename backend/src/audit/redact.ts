/**
 * What an audit entry never keeps (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Three lists, matched on the lower-cased key at any depth:
 * - credentials (passwords, tokens, one-time codes, keys and secrets) are
 *   redacted from every entry, whoever writes it: request bodies, details a
 *   service passes, and before/after changes;
 * - the numbers of a person's ID papers (PAN, passport, Aadhaar) keep their
 *   last four characters, in every entry too (26 Dec 2026): enough to see
 *   which one it was, not to use it. A PAN has a shape of its own, so it is
 *   found under any other key as well (a blocklist entry's value, a reason).
 *   Entries from before keep what they have: each is sealed, and changing one
 *   would read as tampering;
 * - free text (message bodies, notes, comments, answers) is redacted from
 *   request bodies only. The audit log records that an action happened and
 *   on what, never the verbatim content: WhatsApp chat bodies, internal
 *   notes and survey comments stay out of AuditLog (the audit viewer is open
 *   to admins below the SUPER_ADMIN who may read the data itself) and out of
 *   DPDP-erasure residue. A service that means to keep a short text (a
 *   reason, a decision note) names it under another key.
 */

export const REDACTED = '[REDACTED]';

export const CREDENTIAL_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'confirmpassword',
  'oldpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'mfatoken',
  'secret',
  'clientsecret',
  'client_secret',
  'apisecret',
  'apikey',
  'api_key',
  'privatekey',
  'private_key',
  'credentials',
  'authorization',
  'cookie',
  'mfacode',
  'otp',
  'otpcode',
  'backupcode',
  'backupcodes',
  'recoverycode',
  'totp',
  'pin',
  'creditcard',
  'cardnumber',
  'cvv',
  'ssn',
  'webhooksecret',
  'signingsecret',
]);

export const FREE_TEXT_KEYS = new Set([
  'text',
  'body',
  'bodytext',
  'bodyhtml',
  'html',
  'caption',
  'message',
  'csatcomment',
  'comment',
  'note',
  'answer',
  'question',
  'replytext',
  'welcomemessage',
  'awaymessage',
]);

/** The numbers on a person's ID papers. A GSTIN is public, so it stays. */
export const ID_NUMBER_KEYS = new Set([
  'pan',
  'pannumber',
  'aadhaar',
  'aadhaarnumber',
  'passport',
  'passportnumber',
]);

/** "ABCDE1234F" becomes "••••••234F"; masking it again changes nothing. */
function maskId(value: string): string {
  const id = value.trim();
  const shown = id.length > 6 ? 4 : 0;
  return `${'•'.repeat(id.length - shown)}${id.slice(id.length - shown)}`;
}

/** Five letters (the fourth says who holds it), four digits, a letter; not the one inside a GSTIN. */
const PAN = /\b[A-Z]{3}[ABCEFGHJKLPT][A-Z]\d{4}[A-Z]\b/gi;
const maskPans = (text: string): string => text.replace(PAN, maskId);

/** An ID number as a field holds it: the number, a list, or its before and after. */
function maskIds(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return maskId(value);
  if (typeof value === 'number' || typeof value === 'bigint') return maskId(String(value));
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  if (depth > 12) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => maskIds(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, maskIds(inner, depth + 1)])
  );
}

function redactWith(value: unknown, keys: (key: string) => boolean, depth: number): unknown {
  if (typeof value === 'string') return maskPans(value);
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (depth > 12) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => redactWith(item, keys, depth + 1));
  if (value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    const name = key.toLowerCase();
    if (keys(name)) out[key] = REDACTED;
    else if (ID_NUMBER_KEYS.has(name)) out[key] = maskIds(inner, depth + 1);
    else out[key] = redactWith(inner, keys, depth + 1);
  }
  return out;
}

/** Credentials out and ID numbers masked, at any depth: for everything an entry keeps. */
export function redactCredentials<T>(value: T): T {
  return redactWith(value, (key) => CREDENTIAL_KEYS.has(key), 0) as T;
}

/**
 * A request body as the audit trail keeps it: credentials and free text out,
 * ID numbers masked, and out too any keys a route names
 * (`audit(…, { redact: ['code'] })` for a body whose `code` is a one-time code).
 */
export function redactRequestBody<T>(value: T, extra: string[] = []): T {
  const more = new Set(extra.map((key) => key.toLowerCase()));
  return redactWith(
    value,
    (key) => CREDENTIAL_KEYS.has(key) || FREE_TEXT_KEYS.has(key) || more.has(key),
    0
  ) as T;
}
