/**
 * What an audit entry never keeps (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Two lists, matched on the lower-cased key at any depth:
 * - credentials (passwords, tokens, one-time codes, keys and secrets) are
 *   redacted from every entry, whoever writes it: request bodies, details a
 *   service passes, and before/after changes;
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

function redactWith(value: unknown, keys: (key: string) => boolean, depth: number): unknown {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (depth > 12) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => redactWith(item, keys, depth + 1));
  if (value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    out[key] = keys(key.toLowerCase()) ? REDACTED : redactWith(inner, keys, depth + 1);
  }
  return out;
}

/** Credentials out, at any depth: for everything an entry keeps. */
export function redactCredentials<T>(value: T): T {
  return redactWith(value, (key) => CREDENTIAL_KEYS.has(key), 0) as T;
}

/**
 * A request body as the audit trail keeps it: credentials and free text out,
 * plus any keys a route names (`audit(…, { redact: ['code'] })` for a body
 * whose `code` is a one-time code).
 */
export function redactRequestBody<T>(value: T, extra: string[] = []): T {
  const more = new Set(extra.map((key) => key.toLowerCase()));
  return redactWith(
    value,
    (key) => CREDENTIAL_KEYS.has(key) || FREE_TEXT_KEYS.has(key) || more.has(key),
    0
  ) as T;
}
