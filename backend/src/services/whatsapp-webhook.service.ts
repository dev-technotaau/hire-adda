import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { env } from '../config/env';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Verify Meta's `X-Hub-Signature-256` over the RAW request body using the App
 * Secret. Constant-time compare. Returns `false` when no App Secret is
 * configured (Phase 0 — webhook not yet activated) or on any mismatch.
 */
export function verifyWhatsappSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined
): boolean {
  const appSecret = env.META_WHATSAPP_APP_SECRET;
  if (!appSecret || !signatureHeader) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const got = Buffer.from(signatureHeader);
  const exp = Buffer.from(expected);
  if (got.length !== exp.length) return false;
  return crypto.timingSafeEqual(got, exp);
}

export type WaEventClass = {
  // 'message' / 'status' are the inbound-message + delivery-status paths; any
  // other recognized Meta webhook field (template/quality/account updates) is
  // classified by its raw `change.field` name so the audit row is meaningful.
  eventType: 'message' | 'status' | 'unknown' | (string & {});
  wamid: string | null;
};

/** Classify the webhook payload + extract a representative WAMID (best-effort). */
export function classifyWhatsappEvent(parsed: any): WaEventClass {
  try {
    const change = parsed?.entry?.[0]?.changes?.[0];
    const value = change?.value;
    if (Array.isArray(value?.messages) && value.messages.length > 0) {
      return { eventType: 'message', wamid: value.messages[0]?.id ?? null };
    }
    if (Array.isArray(value?.statuses) && value.statuses.length > 0) {
      return { eventType: 'status', wamid: value.statuses[0]?.id ?? null };
    }
    // Non-message/status webhooks (template status, phone-number quality,
    // account alerts/updates, …): classify by the field name so the
    // WaWebhookEvent.eventType log reflects what arrived instead of 'unknown'.
    if (typeof change?.field === 'string' && change.field) {
      return { eventType: change.field, wamid: null };
    }
  } catch {
    /* fall through to unknown */
  }
  return { eventType: 'unknown', wamid: null };
}

// Anyone can send a bad signature, and this route has no rate limit (Meta
// bursts callbacks), so audit stubs for unverified requests are capped per
// minute. wa_webhook_events_total still counts every attempt.
const UNVERIFIED_STUBS_PER_MINUTE = 30;

async function unverifiedStubAllowed(): Promise<boolean> {
  const key = `wa:webhook:unverified:${Math.floor(Date.now() / 60_000)}`;
  try {
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 120);
    return n <= UNVERIFIED_STUBS_PER_MINUTE;
  } catch {
    return false; // can't count, so don't write
  }
}

export type WhatsappIngestResult =
  | { id: string; signatureOk: true; eventType: string; wamid: string | null }
  | { id: string | null; signatureOk: false; eventType: 'unknown'; wamid: null };

/**
 * Verify-before-persist: write a row for audit, but only store the real
 * (attacker-controlled) payload + classification when the signature verifies.
 * On a bad/unconfigured signature we persist a minimal stub (eventType
 * 'unknown', wamid null, payload {}, signatureOk false) so we never durably
 * store unverified attacker input, and at most UNVERIFIED_STUBS_PER_MINUTE of
 * them (id null beyond that). Returns the row id + classification; the
 * Phase-1 inbound worker performs the real parse (contact/conversation/message
 * + media + status state machine) for verified events only.
 */
export async function ingestWhatsappWebhook(args: {
  rawBody: Buffer;
  signature: string | undefined;
  parsed: any;
}): Promise<WhatsappIngestResult> {
  if (!verifyWhatsappSignature(args.rawBody, args.signature)) {
    if (!(await unverifiedStubAllowed())) {
      return { id: null, signatureOk: false, eventType: 'unknown', wamid: null };
    }
    const stub = await prisma.waWebhookEvent.create({
      data: { eventType: 'unknown', wamid: null, payload: {}, signatureOk: false },
      select: { id: true },
    });
    return { id: stub.id, signatureOk: false, eventType: 'unknown', wamid: null };
  }

  const { eventType, wamid } = classifyWhatsappEvent(args.parsed);
  const row = await prisma.waWebhookEvent.create({
    data: { eventType, wamid, payload: args.parsed ?? {}, signatureOk: true },
    select: { id: true },
  });
  return { id: row.id, signatureOk: true, eventType, wamid };
}
