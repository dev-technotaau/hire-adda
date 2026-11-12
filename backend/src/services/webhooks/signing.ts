import crypto from 'crypto';
import { decryptField, encryptField } from '../../utils/encryption';

/**
 * Webhook secrets and signatures (11 Nov 2026).
 *
 * A secret is made here ("whsec_" and 32 random bytes), shown to the company
 * once, and kept encrypted (utils/encryption, AES-256-GCM). Rows from before
 * v2 hold it in plain text; `secretOf` reads both.
 *
 * Every message carries
 *   X-HireAdda-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">
 * with one v1 per secret in use: during a rotation the old secret signs too,
 * until it expires. A receiver checks that one v1 matches and that t is
 * recent (5 minutes), so an old message can't be sent again. v1's header,
 * X-Webhook-Signature (the body alone, current secret), stays for receivers
 * written before v2.
 */

export const SIGNATURE_HEADER = 'X-HireAdda-Signature';
export const LEGACY_SIGNATURE_HEADER = 'X-Webhook-Signature';

export function newSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString('base64url')}`;
}

/** What is stored for a secret. */
export function sealSecret(secret: string): string {
  return encryptField(secret);
}

/** The secret from what is stored (encrypted, or plain text from before v2). */
export function secretOf(stored: string): string {
  return decryptField(stored);
}

/** The secret's last four characters, to tell secrets apart in the settings. */
export function secretHint(secret: string): string {
  return secret.slice(-4);
}

function hmac(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

/** The X-HireAdda-Signature value for `body`, signed at `t` with each secret. */
export function signatureHeader(body: string, t: number, secrets: string[]): string {
  const parts = [`t=${t}`];
  for (const secret of secrets) parts.push(`v1=${hmac(secret, `${t}.${body}`)}`);
  return parts.join(',');
}

/** v1's signature: the body alone. */
export function legacySignature(body: string, secret: string): string {
  return hmac(secret, body);
}

/**
 * Check a signature header the way a receiver should (used by the developer
 * page's examples and the tests): one v1 matches and t is within tolerance.
 */
export function verifySignatureHeader(
  header: string,
  body: string,
  secret: string,
  opts: { toleranceSeconds?: number; now?: number } = {}
): boolean {
  const parts = header.split(',').map((p) => p.trim());
  const t = Number(parts.find((p) => p.startsWith('t='))?.slice(2));
  if (!Number.isFinite(t)) return false;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (opts.toleranceSeconds ?? 300)) return false;
  const expected = Buffer.from(hmac(secret, `${t}.${body}`));
  return parts
    .filter((p) => p.startsWith('v1='))
    .some((p) => {
      const given = Buffer.from(p.slice(3));
      return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    });
}
