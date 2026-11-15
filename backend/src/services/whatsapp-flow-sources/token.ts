import crypto from 'crypto';
import { env } from '../../config/env';

/**
 * The token a dynamic form is sent with: `hfd1.<flowId>.<conversationId>.<issued>.<sig>`.
 *
 * A data-exchange request carries no phone number and no conversation, only the
 * token we sent with the form, so the token is how the endpoint knows WHICH form
 * and WHOSE. It has to be unforgeable: our public key is public, so anyone can
 * encrypt a request to the endpoint, and a token naming any conversation they
 * liked would read another customer's applications. The HMAC is what stops that.
 *
 * Keyed from CSRF_SECRET with its own label (as the campaign short links are):
 * no new secret to provision, and it can never be confused with a CSRF token.
 */

const PREFIX = 'hfd1';
const LABEL = 'wa-flow-token-v1';
/** Chars of the base64url HMAC kept: 132 bits, and a token that stays short. */
const SIG_LENGTH = 22;
/** Our ids are uuids; anything else in those positions is not one of ours. */
const ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * How long a form stays answerable after it is sent. The button stays in the
 * chat for good, so the token needs an end; a month covers a customer who comes
 * back to it, and after that the button says the form has expired.
 */
export const FLOW_TOKEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Issued-at times this far ahead of our clock are refused (clock skew allowance). */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

function key(): Buffer {
  return crypto.createHmac('sha256', env.CSRF_SECRET).update(LABEL).digest();
}

function sign(body: string): string {
  return crypto.createHmac('sha256', key()).update(body).digest('base64url').slice(0, SIG_LENGTH);
}

/** Mint the token for sending flow `flowId` (WaFlow.id) into one conversation. */
export function mintFlowToken(flowId: string, conversationId: string, now = Date.now()): string {
  const body = `${PREFIX}.${flowId}.${conversationId}.${now.toString(36)}`;
  return `${body}.${sign(body)}`;
}

export interface FlowTokenClaims {
  flowId: string;
  conversationId: string;
  issuedAt: number;
}

/**
 * Read one of our tokens back. Null for anything not minted by us, tampered with,
 * or (unless `ignoreAge`) older than FLOW_TOKEN_MAX_AGE_MS. `ignoreAge` is for
 * filing a finished form's answers: a form opened in time and finished a little
 * later still belongs to its flow.
 */
export function readFlowToken(
  token: unknown,
  opts: { now?: number; ignoreAge?: boolean } = {}
): FlowTokenClaims | null {
  if (typeof token !== 'string' || token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 5 || parts[0] !== PREFIX) return null;
  const [, flowId, conversationId, issued, sig] = parts;
  if (!ID.test(flowId) || !ID.test(conversationId) || !/^[0-9a-z]{1,12}$/.test(issued)) {
    return null;
  }
  const expected = Buffer.from(sign(parts.slice(0, 4).join('.')));
  const got = Buffer.from(sig);
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;

  const issuedAt = parseInt(issued, 36);
  const now = opts.now ?? Date.now();
  if (!Number.isFinite(issuedAt) || issuedAt > now + FUTURE_SKEW_MS) return null;
  if (!opts.ignoreAge && now - issuedAt > FLOW_TOKEN_MAX_AGE_MS) return null;
  return { flowId, conversationId, issuedAt };
}
