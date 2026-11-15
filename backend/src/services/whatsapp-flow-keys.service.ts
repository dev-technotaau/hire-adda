/**
 * The Flows encryption key ring.
 *
 * Endpoint-backed Flows are encrypted to a public key Meta holds for each number
 * (`/{phone_number_id}/whatsapp_business_encryption`). The key used to be made
 * and uploaded by hand, with the private half in WA_FLOW_PRIVATE_KEY; nothing
 * checked that Meta still held the matching key, and replacing it meant a
 * redeploy and a window in which every form failed to open.
 *
 * Here keys are made, uploaded, checked and rotated from the console:
 *  - a key is generated (RSA-2048), its private half encrypted at rest with the
 *    field-encryption key, and its public half uploaded to Meta;
 *  - rotation uploads a new key and keeps the previous one able to decrypt for a
 *    grace period, because a form already open on a phone was encrypted to it;
 *  - a daily check asks Meta which key it holds and whether its signature is
 *    valid, and retires keys past their grace period (wiping the private half).
 *
 * Decryption tries every live key on the ring and then the environment key, so
 * an install that still uses WA_FLOW_PRIVATE_KEY keeps working unchanged.
 */
import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { encryptField, tryDecryptField } from '../utils/encryption';
import { channelWithToken } from './whatsapp-channel.service';
import { graphRequest } from './whatsapp-graph';
import { decryptFlowRequest } from './whatsapp-flow-data.service';

/** How long a replaced key can still decrypt (forms already open on phones) */
export const FLOW_KEY_GRACE_DAYS = 7;
const RING_CACHE_MS = 60_000;

export type FlowKeyStatus = 'PENDING' | 'ACTIVE' | 'PREVIOUS' | 'RETIRED';

/** What Meta holds compared with what we hold */
export type FlowKeyHealth =
  /** Meta holds our active key and its signature is valid */
  | 'VALID'
  /** Meta holds the key from WA_FLOW_PRIVATE_KEY (uploaded by hand) */
  | 'VALID_ENV'
  /** Meta reports the signature does not match: re-upload */
  | 'MISMATCH'
  /** Meta holds a key we cannot decrypt with */
  | 'UNKNOWN_KEY'
  /** Meta holds no key for the number */
  | 'MISSING'
  /** The check itself failed */
  | 'ERROR';

export interface WaFlowKeyInfo {
  id: string;
  fingerprint: string;
  status: FlowKeyStatus;
  createdBy: string | null;
  createdAt: string;
  activatedAt: string | null;
  retireAt: string | null;
}

export interface WaFlowKeyState {
  channelId: string;
  health: FlowKeyHealth | null;
  checkedAt: string | null;
  /** Fingerprint of the key Meta holds, when it holds one */
  metaFingerprint: string | null;
  /** Whether WA_FLOW_PRIVATE_KEY is set (the fallback key) */
  envKeyConfigured: boolean;
  keys: WaFlowKeyInfo[];
  error?: string;
}

function normalizePem(pem: string): string {
  return pem.replace(/\\n/g, '\n').replace(/\r/g, '').trim();
}

/** SHA-256 of the DER public key, as colon-separated hex pairs (first 16 bytes) */
export function publicKeyFingerprint(publicKeyPem: string): string {
  const der = crypto
    .createPublicKey(normalizePem(publicKeyPem))
    .export({ type: 'spki', format: 'der' });
  const hex = crypto.createHash('sha256').update(der).digest('hex');
  return (hex.slice(0, 32).match(/.{2}/g) ?? []).join(':');
}

function envPrivateKey(): crypto.KeyObject | null {
  const pem = env.WA_FLOW_PRIVATE_KEY;
  if (!pem) return null;
  try {
    return crypto.createPrivateKey({
      key: normalizePem(pem),
      ...(env.WA_FLOW_KEY_PASSPHRASE ? { passphrase: env.WA_FLOW_KEY_PASSPHRASE } : {}),
    });
  } catch {
    return null;
  }
}

function envFingerprint(): string | null {
  const key = envPrivateKey();
  if (!key) return null;
  const pub = crypto.createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString();
  return publicKeyFingerprint(pub);
}

function toInfo(k: {
  id: string;
  fingerprint: string;
  status: string;
  createdBy: string | null;
  createdAt: Date;
  activatedAt: Date | null;
  retireAt: Date | null;
}): WaFlowKeyInfo {
  return {
    id: k.id,
    fingerprint: k.fingerprint,
    status: k.status as FlowKeyStatus,
    createdBy: k.createdBy,
    createdAt: k.createdAt.toISOString(),
    activatedAt: k.activatedAt?.toISOString() ?? null,
    retireAt: k.retireAt?.toISOString() ?? null,
  };
}

// ── The decryption ring ──────────────────────────────────────────────────────

let ring: { at: number; keys: crypto.KeyObject[] } | null = null;

export function invalidateFlowKeyRing(): void {
  ring = null;
}

async function loadRing(): Promise<crypto.KeyObject[]> {
  if (ring && Date.now() - ring.at < RING_CACHE_MS) return ring.keys;
  const rows = await prisma.waFlowKey.findMany({
    where: {
      OR: [
        { status: { in: ['ACTIVE', 'PENDING'] } },
        { status: 'PREVIOUS', retireAt: { gt: new Date() } },
      ],
    },
    // Active first: the key nearly every request is encrypted to
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
  });
  const keys: crypto.KeyObject[] = [];
  for (const row of rows) {
    const plain = tryDecryptField(row.privateKeyEnc);
    if (!plain.ok) {
      logger.error(`Flow key ${row.fingerprint} could not be decrypted: ${plain.error.message}`);
      continue;
    }
    try {
      keys.push(crypto.createPrivateKey(plain.value));
    } catch (e) {
      logger.error(`Flow key ${row.fingerprint} is not a valid key: ${(e as Error).message}`);
    }
  }
  ring = { at: Date.now(), keys };
  return keys;
}

export type FlowEnvelope = Parameters<typeof decryptFlowRequest>[0];
export type DecryptedFlow = ReturnType<typeof decryptFlowRequest>;

function tryKeys(body: FlowEnvelope, keys: crypto.KeyObject[]): DecryptedFlow | null {
  for (const key of keys) {
    try {
      return decryptFlowRequest(body, key);
    } catch {
      // not this key
    }
  }
  return null;
}

/**
 * Decrypt a Flow request with whichever live key it was encrypted to: the ring
 * first, then WA_FLOW_PRIVATE_KEY. A miss on a cached ring re-reads it once, in
 * case another process just rotated.
 */
export async function decryptFlowRequestWithRing(body: FlowEnvelope): Promise<DecryptedFlow> {
  const envKey = envPrivateKey();
  const cachedAt = ring?.at ?? null;
  const keys = await loadRing();
  const hit = tryKeys(body, envKey ? [...keys, envKey] : keys);
  if (hit) return hit;
  if (cachedAt !== null) {
    invalidateFlowKeyRing();
    const fresh = tryKeys(body, await loadRing());
    if (fresh) return fresh;
  }
  if (!keys.length && !envKey) {
    throw new AppError(
      'Flow data-exchange is not configured — create a key in WhatsApp settings',
      503,
      'WA_FLOW_KEY_MISSING'
    );
  }
  throw new AppError('No Flow key could decrypt the request', 421, 'WA_FLOW_DECRYPT_FAILED');
}

// ── Meta's copy ──────────────────────────────────────────────────────────────

async function uploadPublicKey(phoneNumberId: string, token: string, publicKeyPem: string) {
  await graphRequest({
    method: 'POST',
    path: `${phoneNumberId}/whatsapp_business_encryption`,
    token,
    body: { business_public_key: publicKeyPem },
    errorCode: 'WA_FLOW_KEY_UPLOAD_FAILED',
  });
}

/**
 * Ask Meta which key it holds for the number, and compare it with ours.
 * Stored on the channel so the settings page and the daily check agree.
 */
export async function checkFlowKey(channelId?: string): Promise<WaFlowKeyState> {
  const { channel, token } = await channelWithToken(channelId);
  let health: FlowKeyHealth;
  let metaFingerprint: string | null = null;
  let error: string | undefined;
  try {
    const res = await graphRequest({
      path: `${channel.phoneNumberId}/whatsapp_business_encryption`,
      token,
    });
    const row = Array.isArray(res?.data) ? res.data[0] : res;
    const pem = typeof row?.business_public_key === 'string' ? row.business_public_key : '';
    const signature = String(row?.business_public_key_signature_status ?? '').toUpperCase();
    if (!pem) {
      health = 'MISSING';
    } else {
      metaFingerprint = publicKeyFingerprint(pem);
      const active = await prisma.waFlowKey.findFirst({
        where: { channelId: channel.id, status: 'ACTIVE' },
        select: { fingerprint: true },
      });
      if (signature === 'MISMATCH') health = 'MISMATCH';
      else if (active?.fingerprint === metaFingerprint) health = 'VALID';
      else if (envFingerprint() === metaFingerprint) health = 'VALID_ENV';
      else health = 'UNKNOWN_KEY';
    }
  } catch (e) {
    health = 'ERROR';
    error = (e as Error).message;
  }
  const checkedAt = new Date();
  await prisma.waChannel.update({
    where: { id: channel.id },
    data: { flowKeyStatus: health, flowKeyCheckedAt: checkedAt },
  });
  const keys = await prisma.waFlowKey.findMany({
    where: { channelId: channel.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return {
    channelId: channel.id,
    health,
    checkedAt: checkedAt.toISOString(),
    metaFingerprint,
    envKeyConfigured: !!env.WA_FLOW_PRIVATE_KEY,
    keys: keys.map(toInfo),
    ...(error ? { error } : {}),
  };
}

/** The last check and the key list, without asking Meta. */
export async function getFlowKeyState(channelId?: string): Promise<WaFlowKeyState> {
  const { channel } = await channelWithToken(channelId);
  const keys = await prisma.waFlowKey.findMany({
    where: { channelId: channel.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return {
    channelId: channel.id,
    health: (channel.flowKeyStatus as FlowKeyHealth | null) ?? null,
    checkedAt: channel.flowKeyCheckedAt?.toISOString() ?? null,
    metaFingerprint: null,
    envKeyConfigured: !!env.WA_FLOW_PRIVATE_KEY,
    keys: keys.map(toInfo),
  };
}

/**
 * Make a new key, upload it to Meta, and make it the active one. The key it
 * replaces keeps decrypting for FLOW_KEY_GRACE_DAYS.
 *
 * The new row is written (PENDING, already able to decrypt) BEFORE the upload:
 * if the upload succeeds but our write after it did not, Meta would be
 * encrypting to a key nobody holds.
 */
export async function rotateFlowKey(
  channelId: string | undefined,
  createdBy: string | null
): Promise<WaFlowKeyState> {
  const { channel, token } = await channelWithToken(channelId);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const pending = await prisma.waFlowKey.create({
    data: {
      channelId: channel.id,
      publicKeyPem: publicKey,
      privateKeyEnc: encryptField(privateKey),
      fingerprint: publicKeyFingerprint(publicKey),
      status: 'PENDING',
      createdBy,
    },
  });
  invalidateFlowKeyRing();

  try {
    await uploadPublicKey(channel.phoneNumberId, token, publicKey);
  } catch (e) {
    await prisma.waFlowKey.update({
      where: { id: pending.id },
      data: { status: 'RETIRED', privateKeyEnc: '', retireAt: new Date() },
    });
    invalidateFlowKeyRing();
    throw e;
  }

  const now = new Date();
  const retireAt = new Date(now.getTime() + FLOW_KEY_GRACE_DAYS * 86_400_000);
  await prisma.$transaction([
    prisma.waFlowKey.updateMany({
      where: { channelId: channel.id, status: 'ACTIVE' },
      data: { status: 'PREVIOUS', retireAt },
    }),
    prisma.waFlowKey.update({
      where: { id: pending.id },
      data: { status: 'ACTIVE', activatedAt: now },
    }),
  ]);
  invalidateFlowKeyRing();
  return checkFlowKey(channel.id);
}

/** Upload the active key again (Meta reports a mismatch, or lost it). */
export async function reuploadFlowKey(channelId?: string): Promise<WaFlowKeyState> {
  const { channel, token } = await channelWithToken(channelId);
  const active = await prisma.waFlowKey.findFirst({
    where: { channelId: channel.id, status: 'ACTIVE' },
  });
  if (!active) {
    throw new AppError('This number has no key yet — create one', 404, 'WA_FLOW_KEY_MISSING');
  }
  await uploadPublicKey(channel.phoneNumberId, token, active.publicKeyPem);
  return checkFlowKey(channel.id);
}

/** End a previous key's grace period now (its private half is wiped). */
export async function retireFlowKey(channelId: string | undefined, keyId: string) {
  const { channel } = await channelWithToken(channelId);
  const key = await prisma.waFlowKey.findFirst({ where: { id: keyId, channelId: channel.id } });
  if (!key) throw new AppError('Key not found', 404, 'WA_FLOW_KEY_NOT_FOUND');
  if (key.status === 'ACTIVE') {
    throw new AppError(
      'The active key cannot be retired — rotate to a new key first',
      409,
      'WA_FLOW_KEY_ACTIVE'
    );
  }
  await prisma.waFlowKey.update({
    where: { id: key.id },
    data: { status: 'RETIRED', privateKeyEnc: '', retireAt: key.retireAt ?? new Date() },
  });
  invalidateFlowKeyRing();
  return getFlowKeyState(channel.id);
}

/**
 * Daily: retire keys past their grace period, then check every active number
 * that uses Flows keys (one on the ring, or the environment key).
 */
export async function runFlowKeyMaintenance(): Promise<{ retired: number; checked: number }> {
  const expired = await prisma.waFlowKey.updateMany({
    where: { status: 'PREVIOUS', retireAt: { lte: new Date() } },
    data: { status: 'RETIRED', privateKeyEnc: '' },
  });
  // A PENDING row older than a day is an upload that never finished
  await prisma.waFlowKey.updateMany({
    where: { status: 'PENDING', createdAt: { lt: new Date(Date.now() - 86_400_000) } },
    data: { status: 'RETIRED', privateKeyEnc: '' },
  });
  if (expired.count) invalidateFlowKeyRing();

  const channels = await prisma.waChannel.findMany({
    where: { isActive: true },
    select: { id: true },
  });
  const withKeys = new Set(
    (
      await prisma.waFlowKey.findMany({
        where: { status: 'ACTIVE' },
        select: { channelId: true },
      })
    ).map((k) => k.channelId)
  );
  let checked = 0;
  for (const c of channels) {
    if (!withKeys.has(c.id) && !env.WA_FLOW_PRIVATE_KEY) continue;
    const state = await checkFlowKey(c.id).catch(() => null);
    if (!state) continue;
    checked += 1;
    if (
      state.health === 'MISMATCH' ||
      state.health === 'UNKNOWN_KEY' ||
      state.health === 'MISSING'
    ) {
      logger.warn(
        `WhatsApp Flows key for channel ${c.id}: ${state.health} — forms on this number cannot be answered`
      );
    }
  }
  return { retired: expired.count, checked };
}
