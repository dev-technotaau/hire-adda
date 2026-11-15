import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { ipAllowed } from '../utils/ip-allow-list';
import type { WaApiKey } from '@prisma/client';

/**
 * Keys a website or CRM reports conversions with
 * (POST /api/v1/whatsapp/ingest/conversions).
 *
 * There used to be one key, WA_CONVERSION_API_KEY, in the server's environment:
 * changing it meant a redeploy, two systems had to share it, a leaked one could
 * not be told apart from the real caller, and nobody could see whether it was
 * still in use. A key here has a name, can be limited to the caller's
 * addresses, says when and from where it was last used, and is revoked with a
 * click; a replacement is made before the old one is revoked, so nothing stops.
 * The environment key keeps working beside them.
 *
 * Only the SHA-256 of a key is stored; the key itself is shown once, when it
 * is made.
 */

const KEY_PREFIX = 'wack_';
/** How much of a key is kept in the clear, to recognise it by */
const SHOWN_PREFIX_LENGTH = KEY_PREFIX.length + 8;
/** A key's last use is written at most this often (a busy CRM posts constantly) */
const TOUCH_EVERY_MS = 60_000;

/** What a key may do */
export const API_KEY_SCOPES = ['conversions', 'send'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

const cleanScopes = (scopes: string[] | undefined): string[] | undefined =>
  scopes === undefined
    ? undefined
    : [
        ...new Set(
          scopes.filter((s): s is ApiKeyScope => (API_KEY_SCOPES as readonly string[]).includes(s))
        ),
      ];

export function hashApiKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/** A key as the console shows it: never its hash. */
export type WaApiKeyView = Omit<WaApiKey, 'keyHash'> & { conversions: number };

function view(row: WaApiKey & { _count?: { conversions: number } }): WaApiKeyView {
  const {
    keyHash: _hash,
    _count,
    ...rest
  } = row as WaApiKey & {
    _count?: { conversions: number };
  };
  return { ...rest, conversions: _count?.conversions ?? 0 };
}

/** Make a key. The returned `key` is the only time it can be read. */
export async function createApiKey(input: {
  name: string;
  allowedIps?: string[];
  createdBy?: string | null;
  scopes?: string[];
  sendPerMinute?: number | null;
}): Promise<{ key: string; record: WaApiKeyView }> {
  const scopes = cleanScopes(input.scopes) ?? ['conversions'];
  if (scopes.length === 0) {
    throw new AppError('A key needs something it may do', 400, 'WA_API_KEY_SCOPES');
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const key = `${KEY_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
    try {
      const row = await prisma.waApiKey.create({
        data: {
          name: input.name.trim(),
          prefix: key.slice(0, SHOWN_PREFIX_LENGTH),
          keyHash: hashApiKey(key),
          allowedIps: [...new Set((input.allowedIps ?? []).map((ip) => ip.trim()))],
          createdBy: input.createdBy ?? null,
          scopes,
          sendPerMinute: input.sendPerMinute ?? null,
        },
      });
      activeKeysCache = null;
      return { key, record: view(row) };
    } catch (err) {
      // Two keys sharing their first 8 characters: draw again
      if ((err as { code?: string })?.code === 'P2002') continue;
      throw err;
    }
  }
  throw new Error('Could not make a unique conversion key');
}

/** Every key, newest first, with how many conversions it has reported. */
export async function listApiKeys(): Promise<WaApiKeyView[]> {
  const rows = await prisma.waApiKey.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { conversions: true } } },
  });
  return rows.map(view);
}

/** Rename a key, or change the addresses it may be used from. */
export async function updateApiKey(
  id: string,
  patch: { name?: string; allowedIps?: string[]; scopes?: string[]; sendPerMinute?: number | null }
): Promise<WaApiKeyView> {
  const scopes = cleanScopes(patch.scopes);
  if (scopes !== undefined && scopes.length === 0) {
    throw new AppError('A key needs something it may do', 400, 'WA_API_KEY_SCOPES');
  }
  const existing = await prisma.waApiKey.findUnique({ where: { id } });
  if (!existing) throw new AppError('Key not found', 404, 'WA_CONVERSION_KEY_NOT_FOUND');
  const row = await prisma.waApiKey.update({
    where: { id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.allowedIps !== undefined
        ? { allowedIps: [...new Set(patch.allowedIps.map((ip) => ip.trim()))] }
        : {}),
      ...(scopes !== undefined ? { scopes } : {}),
      ...(patch.sendPerMinute !== undefined ? { sendPerMinute: patch.sendPerMinute } : {}),
    },
  });
  return view(row);
}

/** Revoke a key: from now on it is refused. Revoking twice keeps the first date. */
export async function revokeApiKey(id: string, by: string | null): Promise<WaApiKeyView> {
  const existing = await prisma.waApiKey.findUnique({ where: { id } });
  if (!existing) throw new AppError('Key not found', 404, 'WA_CONVERSION_KEY_NOT_FOUND');
  const row = existing.revokedAt
    ? existing
    : await prisma.waApiKey.update({
        where: { id },
        data: { revokedAt: new Date(), revokedBy: by },
      });
  activeKeysCache = null;
  return view(row);
}

let activeKeysCache: { at: number; any: boolean } | null = null;

/** Whether any key could be accepted (cached briefly: the ingest asks on every refusal). */
export async function hasActiveApiKeys(): Promise<boolean> {
  if (activeKeysCache && Date.now() - activeKeysCache.at < 30_000) return activeKeysCache.any;
  const any = (await prisma.waApiKey.count({ where: { revokedAt: null } })) > 0;
  activeKeysCache = { at: Date.now(), any };
  return any;
}

export type ApiKeyCheck =
  | {
      ok: true;
      key: { id: string; name: string; prefix: string; sendPerMinute: number | null };
    }
  | { ok: false; reason: 'unknown' | 'revoked' | 'ip' | 'scope' };

/**
 * Check a presented key. Found by its hash (the lookup is on the hash, so its
 * timing says nothing about the key); refused when revoked or used from an
 * address the key is not allowed. Its last use is noted, at most once a minute.
 */
export async function verifyApiKey(
  presented: string,
  ip: string | null | undefined,
  /** What the caller wants to do with it (a key made for conversions can't send) */
  scope: ApiKeyScope = 'conversions'
): Promise<ApiKeyCheck> {
  if (!presented.startsWith(KEY_PREFIX)) return { ok: false, reason: 'unknown' };
  const row = await prisma.waApiKey.findUnique({ where: { keyHash: hashApiKey(presented) } });
  if (!row) return { ok: false, reason: 'unknown' };
  if (row.revokedAt) return { ok: false, reason: 'revoked' };
  if (!ipAllowed(ip, row.allowedIps)) return { ok: false, reason: 'ip' };
  if (!(row.scopes ?? ['conversions']).includes(scope)) return { ok: false, reason: 'scope' };
  void prisma.waApiKey
    .updateMany({
      where: {
        id: row.id,
        OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(Date.now() - TOUCH_EVERY_MS) } }],
      },
      data: { lastUsedAt: new Date(), lastUsedIp: ip ?? null },
    })
    .catch(() => {});
  return {
    ok: true,
    key: { id: row.id, name: row.name, prefix: row.prefix, sendPerMinute: row.sendPerMinute },
  };
}
