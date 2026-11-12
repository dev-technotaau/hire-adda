import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { AppError } from '../../middleware/error';
import type { TeamPermission } from '../../config/team-permissions';
import { getWebhookSettings } from './settings';
import { companyHasIntegrations, PLAN_REQUIRED_MESSAGE } from './plan';
import { teamPermissionLabel } from './catalog';
import {
  describeGap,
  noticeHeldBack,
  personAccess,
  quotedPermissions,
  teamPermissionDenied,
  type PersonAccess,
} from './access';
import type { WebhookScope } from './endpoints';

/**
 * API keys for the read-only integrations API (11 Nov 2026).
 *
 * A key belongs to a company, reads what the company's dashboard shows
 * (its jobs, its applications with the candidates it may see) within its
 * scopes, and changes nothing. "ha_live_" and 40 random characters, shown
 * once; only its SHA-256 is kept. A company whose plan includes Webhooks &
 * API (plan.ts) may hold a few
 * (settings); each key has its own rate limit. Revoking is immediate.
 *
 * A key reads as the person who made it (access.ts): making one needs the
 * team permissions behind its scopes, and it reads only while that person
 * is on the team with them. Someone who leaves or loses "See applicants"
 * takes applications out of the keys they made.
 */

export const API_KEY_SCOPES = ['jobs:read', 'applications:read'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const SCOPE_LABELS: Record<ApiKeyScope, string> = {
  'jobs:read': 'Read jobs',
  'applications:read': 'Read applications, their candidates and CVs',
};

/** The team permission whose dashboard shows what a scope reads. */
export const SCOPE_PERMISSION: Record<ApiKeyScope, TeamPermission> = {
  'jobs:read': 'jobs.view',
  'applications:read': 'applications.view',
};

const isScope = (s: string): s is ApiKeyScope => (API_KEY_SCOPES as readonly string[]).includes(s);

/** The scopes among `scopes` whose permission `access` lacks (all of them when it's gone). */
function scopesBeyond(scopes: readonly string[], access: PersonAccess): string[] {
  if (!access.active) return [...scopes];
  return scopes.filter((s) => isScope(s) && !access.permissions.includes(SCOPE_PERMISSION[s]));
}

const KEY_PREFIX = 'ha_live_';

function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function companyScope(scope: WebhookScope): Extract<WebhookScope, { kind: 'company' }> {
  if (scope.kind !== 'company') {
    throw new AppError('API keys belong to a company.', 403, 'NO_COMPANY');
  }
  return scope;
}

export function apiKeyView(k: {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdById: string | null;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}) {
  const now = new Date();
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    scopes: k.scopes,
    createdById: k.createdById,
    lastUsedAt: k.lastUsedAt,
    expiresAt: k.expiresAt,
    revokedAt: k.revokedAt,
    createdAt: k.createdAt,
    state: k.revokedAt ? 'REVOKED' : k.expiresAt && k.expiresAt <= now ? 'EXPIRED' : 'ACTIVE',
  };
}

export const createApiKeySchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name the key').max(80),
    scopes: z.array(z.enum(API_KEY_SCOPES)).min(1, 'Choose what the key may read'),
    /** Days until it stops working; none: until revoked */
    expiresInDays: z.number().int().min(1).max(730).nullable().optional(),
  }),
});

/** For the settings: what an active key can't read now, and why. */
async function keyAccess(
  k: { createdById: string | null; scopes: string[] },
  companyId: string,
  active: boolean
) {
  if (!active) return null;
  const access = await personAccess(k.createdById, companyId);
  const heldBack = scopesBeyond(k.scopes, access);
  const missing = access.active
    ? [...new Set(heldBack.filter(isScope).map((s) => SCOPE_PERMISSION[s]))]
    : [];
  return {
    ok: heldBack.length === 0,
    /** Scopes it can't use now */
    heldBack,
    problem: heldBack.length ? describeGap(access, missing, 'made this key') : null,
  };
}

export async function listApiKeys(scope: WebhookScope) {
  const company = companyScope(scope);
  const { companyId } = company;
  const settings = await getWebhookSettings();
  const [keys, included] = await Promise.all([
    prisma.apiKey.findMany({ where: { companyId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    companyHasIntegrations(companyId),
  ]);
  const creators = await prisma.user.findMany({
    where: { id: { in: keys.map((k) => k.createdById).filter((x): x is string => Boolean(x)) } },
    select: { id: true, firstName: true, lastName: true },
  });
  const nameOf = new Map(
    creators.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || null])
  );
  const items = await Promise.all(
    keys.map(async (k) => {
      const view = apiKeyView(k);
      return {
        ...view,
        createdBy: k.createdById
          ? { id: k.createdById, name: nameOf.get(k.createdById) ?? null }
          : null,
        access: await keyAccess(k, companyId, view.state === 'ACTIVE'),
      };
    })
  );
  return {
    items,
    plan: { included },
    limits: {
      maxKeys: settings.apiKeys.maxPerCompany,
      active: keys.filter((k) => !k.revokedAt && (!k.expiresAt || k.expiresAt > new Date())).length,
      requestsPerMinute: settings.apiKeys.requestsPerMinute,
    },
    // What the person may give a key: what their own role shows them
    scopes: API_KEY_SCOPES.map((s) => ({
      value: s,
      label: SCOPE_LABELS[s],
      permissionLabel: teamPermissionLabel(SCOPE_PERMISSION[s]),
      allowed: company.permissions.includes(SCOPE_PERMISSION[s]),
    })),
  };
}

/** Make a key. The key is in the answer this once (named apiKey: the audit trail redacts it). */
export async function createApiKey(
  scope: WebhookScope,
  input: { name: string; scopes: ApiKeyScope[]; expiresInDays?: number | null }
) {
  const company = companyScope(scope);
  const { companyId } = company;
  // A key reads as its maker: only what their role shows them
  const scopes = [...new Set(input.scopes)];
  const missing = [...new Set(scopes.map((s) => SCOPE_PERMISSION[s]))].filter(
    (p) => !company.permissions.includes(p)
  );
  if (missing.length > 0) {
    const refused = scopes.filter((s) => missing.includes(SCOPE_PERMISSION[s]));
    throw teamPermissionDenied(
      `Your role at ${company.companyName} doesn't include ${quotedPermissions(missing)}, which the ${refused.join(
        ' and '
      )} scope${refused.length > 1 ? 's need' : ' needs'}. Ask the company's owner or an admin if you need it.`,
      missing
    );
  }
  if (!(await companyHasIntegrations(companyId))) {
    throw new AppError(PLAN_REQUIRED_MESSAGE, 402, 'PLAN_REQUIRED');
  }
  const settings = await getWebhookSettings();
  const active = await prisma.apiKey.count({
    where: {
      companyId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
  });
  if (active >= settings.apiKeys.maxPerCompany) {
    throw new AppError(
      `A company can have ${settings.apiKeys.maxPerCompany} active API keys. Revoke one first.`,
      409,
      'API_KEY_LIMIT'
    );
  }
  const secret = `${KEY_PREFIX}${crypto.randomBytes(30).toString('base64url')}`;
  const created = await prisma.apiKey.create({
    data: {
      companyId,
      name: input.name.trim(),
      prefix: secret.slice(0, KEY_PREFIX.length + 4),
      keyHash: hashKey(secret),
      scopes,
      createdById: scope.actorUserId,
      expiresAt: input.expiresInDays
        ? new Date(Date.now() + input.expiresInDays * 86_400_000)
        : null,
    },
  });
  const { personRef } = await import('./payloads');
  const actor = await personRef(scope.actorUserId);
  const { notifyApiKeyCreated } = await import('./notify');
  void notifyApiKeyCreated({
    companyId,
    keyName: created.name,
    prefix: created.prefix,
    scopes: created.scopes,
    createdByName: actor?.name ?? 'Someone on your team',
  });
  return { key: apiKeyView(created), apiKey: secret };
}

export async function revokeApiKey(scope: WebhookScope, id: string) {
  const { companyId } = companyScope(scope);
  const key = await prisma.apiKey.findFirst({ where: { id, companyId } });
  if (!key) throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
  if (key.revokedAt) return apiKeyView(key);
  const updated = await prisma.apiKey.update({
    where: { id },
    data: { revokedAt: new Date(), revokedById: scope.actorUserId },
  });
  return apiKeyView(updated);
}

// ── Using a key (routes/integrations.routes.ts) ────────────────────────

export interface ApiKeyContext {
  keyId: string;
  name: string;
  prefix: string;
  companyId: string;
  ownerUserId: string;
  scopes: string[];
  createdAt: Date;
  expiresAt: Date | null;
  /** Who made it: it reads as them */
  maker: PersonAccess;
}

/** The key from "Authorization: Bearer …" or "X-API-Key". */
export function presentedApiKey(
  headers: Record<string, string | string[] | undefined>
): string | null {
  const auth = headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  const key = headers['x-api-key'];
  return typeof key === 'string' && key.trim() ? key.trim() : null;
}

/** Who a key is: 401 for no key or an unknown, revoked or expired one; 402/403 for the company. */
export async function authenticateApiKey(raw: string | null): Promise<ApiKeyContext> {
  if (!raw || !raw.startsWith(KEY_PREFIX) || raw.length > 200) {
    throw new AppError(
      'Missing or malformed API key: send it as "Authorization: Bearer ha_live_…".',
      401,
      'API_KEY_INVALID'
    );
  }
  const hash = hashKey(raw);
  const key = await prisma.apiKey.findUnique({
    where: { keyHash: hash },
    include: { company: { select: { id: true, userId: true, integrityStatus: true } } },
  });
  if (!key || !crypto.timingSafeEqual(Buffer.from(key.keyHash), Buffer.from(hash))) {
    throw new AppError('Unknown API key', 401, 'API_KEY_INVALID');
  }
  if (key.revokedAt) throw new AppError('This API key was revoked', 401, 'API_KEY_REVOKED');
  if (key.expiresAt && key.expiresAt <= new Date()) {
    throw new AppError('This API key has expired', 401, 'API_KEY_EXPIRED');
  }
  if (!key.company.userId) {
    throw new AppError('This company has no owner on Hire Adda', 403, 'COMPANY_UNAVAILABLE');
  }
  if (key.company.integrityStatus === 'RESTRICTED') {
    throw new AppError('This company is restricted on Hire Adda', 403, 'COMPANY_RESTRICTED');
  }
  if (!(await companyHasIntegrations(key.companyId))) {
    throw new AppError(PLAN_REQUIRED_MESSAGE, 402, 'PLAN_REQUIRED');
  }
  const ctx: ApiKeyContext = {
    keyId: key.id,
    name: key.name,
    prefix: key.prefix,
    companyId: key.companyId,
    ownerUserId: key.company.userId,
    scopes: key.scopes,
    createdAt: key.createdAt,
    expiresAt: key.expiresAt,
    maker: await personAccess(key.createdById, key.companyId),
  };
  // Its maker left the team or can't use the company account: it reads nothing
  if (!ctx.maker.active) throw makerRefusal(ctx, []);
  return ctx;
}

/** 403 for a key whose maker can't (any longer) see what was asked; the company hears once a week. */
function makerRefusal(ctx: ApiKeyContext, missing: TeamPermission[]): AppError {
  void noticeHeldBack({
    companyId: ctx.companyId,
    kind: 'API_KEY',
    id: ctx.keyId,
    label: ctx.name,
    problem: describeGap(ctx.maker, missing, 'made this key'),
  });
  const why = !ctx.maker.active
    ? 'The person who made this key is no longer on the company’s team (or can’t use the company account just now), so the key reads nothing.'
    : `The person who made this key doesn’t have ${quotedPermissions(missing)} at the company, so the key can’t read this.`;
  return new AppError(
    `${why} Make a new key from an account with the access in Settings → Webhooks & API.`,
    403,
    'API_KEY_MAKER_ACCESS'
  );
}

/** The key's scopes it can use now (those its maker's role covers). */
export function usableScopes(ctx: ApiKeyContext): string[] {
  return ctx.scopes.filter((s) => !scopesBeyond([s], ctx.maker).length);
}

/** One request against the key's per-minute limit; 429 past it. */
export async function enforceApiKeyRate(
  ctx: ApiKeyContext
): Promise<{ limit: number; remaining: number }> {
  const settings = await getWebhookSettings();
  const limit = settings.apiKeys.requestsPerMinute;
  const bucket = `api:rl:${ctx.keyId}:${Math.floor(Date.now() / 60_000)}`;
  let n = 0;
  try {
    n = await redis.incr(bucket);
    if (n === 1) await redis.expire(bucket, 120);
  } catch {
    return { limit, remaining: limit };
  }
  if (n > limit) {
    throw new AppError(`Rate limit: ${limit} requests a minute per key`, 429, 'RATE_LIMITED');
  }
  return { limit, remaining: Math.max(0, limit - n) };
}

/** When and from where the key was last used (at most once every 5 minutes). */
export async function touchApiKey(ctx: ApiKeyContext, ip: string | undefined): Promise<void> {
  try {
    const first = await redis.set(`api:touch:${ctx.keyId}`, '1', 'EX', 300, 'NX');
    if (first !== 'OK') return;
    await prisma.apiKey.update({
      where: { id: ctx.keyId },
      data: { lastUsedAt: new Date(), lastUsedIp: ip ?? null },
    });
  } catch {
    /* best effort */
  }
}

/** 403 unless the key may read this, and its maker still may too. */
export function assertScope(ctx: ApiKeyContext, scope: ApiKeyScope): void {
  if (!ctx.scopes.includes(scope)) {
    throw new AppError(
      `This API key can't ${SCOPE_LABELS[scope].toLowerCase()} (scope ${scope}).`,
      403,
      'API_KEY_SCOPE'
    );
  }
  const need = SCOPE_PERMISSION[scope];
  if (!ctx.maker.active || !ctx.maker.permissions.includes(need)) {
    throw makerRefusal(ctx, ctx.maker.active ? [need] : []);
  }
}
