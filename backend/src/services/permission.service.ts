import type { PermissionEffect, Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { AuditService } from './audit.service';
import {
  ALL_PERMISSION_KEYS,
  GRANTABLE_PERMISSION_KEYS,
  PERMISSION_REGISTRY_VERSION,
  PERMISSION_TREE,
  ancestorsOf,
  expandKeys,
  getPermission,
  isGrantablePermission,
  isKnownPermission,
} from '../config/permissions';

/**
 * Admin permission resolution.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * ── The resolution rule ────────────────────────────────────────────────
 * An admin's effective grants are the union of their direct grants and the
 * grants of every role they hold. To answer "can they do X?" we find the
 * LONGEST grant key that is a prefix of X, and take its effect.
 *
 *   ALLOW email
 *   DENY  email.settings
 *   → email.campaigns.send  ⇒ longest match is `email`          ⇒ ALLOW
 *   → email.settings.edit   ⇒ longest match is `email.settings` ⇒ DENY
 *
 * Ties are broken in this order:
 *   1. DENY beats ALLOW at equal specificity — a deny is a deliberate
 *      carve-out and must not be silently outvoted by a broad allow.
 *   2. Direct grants beat role grants at equal specificity — the
 *      super-admin's per-admin override is the more specific intent.
 *
 * The rule is prefix-only, never expansion. That matters: when a new
 * sub-permission ships, every admin holding the parent branch picks it up
 * without a backfill. The inverse safety property is that a DENY on a
 * branch likewise covers everything added beneath it later.
 *
 * ── SUPER_ADMIN ────────────────────────────────────────────────────────
 * Authorised by role, never by grant. `getEffectivePermissions` short-
 * circuits and `can()` returns true unconditionally. There is deliberately
 * no way to grant, deny or revoke a super-admin's access through this
 * system — otherwise a bad row could lock the platform owner out.
 *
 * ── Caching ────────────────────────────────────────────────────────────
 * Resolution is on the hot path of every admin request, so the compiled
 * grant list is cached in Redis for 5 minutes under a key that includes
 * the registry version (a deploy that changes the tree invalidates every
 * cached entry for free). Every mutation calls `invalidate()`.
 *
 * Redis is optional in this codebase (`redis` can be a stub), so all cache
 * paths degrade to a direct DB read rather than failing.
 */

export type { PermissionEffect };

/** One resolved grant, with provenance for the "why?" view. */
export interface ResolvedGrant {
  permissionKey: string;
  effect: PermissionEffect;
  /** Where it came from — a direct grant or a named role. */
  source: 'direct' | 'role';
  /** Role name when `source === 'role'`. */
  roleName?: string;
  roleId?: string;
  expiresAt?: string | null;
  reason?: string | null;
}

export interface EffectivePermissions {
  /** SUPER_ADMIN holds every permission implicitly. */
  isSuperAdmin: boolean;
  /** The compiled grant list used for checks. */
  grants: ResolvedGrant[];
  /**
   * Convenience projection: every ALLOW key with no overriding DENY,
   * fully expanded to leaves. Used by the frontend for nav gating so the
   * client never has to re-implement prefix resolution.
   */
  allowed: string[];
  roles: { id: string; name: string; slug: string; color: string | null }[];
  registryVersion: string;
}

const CACHE_TTL_SECONDS = 300;
const cacheKey = (adminId: string) => `admin_perms:${PERMISSION_REGISTRY_VERSION}:${adminId}`;

// ───────────────────────────────────────────────────────────────────────
// Matching
// ───────────────────────────────────────────────────────────────────────

/**
 * Does `grantKey` cover `wanted`?
 *
 * Exact match, or `grantKey` is a proper dot-boundary ancestor. The
 * boundary check is what stops `email` from matching `emailer.send` — a
 * naive `startsWith` would grant an unrelated domain.
 */
function covers(grantKey: string, wanted: string): boolean {
  return wanted === grantKey || wanted.startsWith(`${grantKey}.`);
}

/** Specificity = segment count. `a.b.c` (3) beats `a.b` (2). */
function specificity(key: string): number {
  let n = 1;
  for (let i = 0; i < key.length; i++) if (key.charCodeAt(i) === 46 /* '.' */) n++;
  return n;
}

/**
 * Apply the resolution rule to a compiled grant list.
 * Exported so the middleware, the API and the "simulate" preview all share
 * one implementation — a second copy is how permission systems drift into
 * "the UI says yes but the server says no".
 */
export function resolve(grants: ResolvedGrant[], wanted: string): boolean {
  let bestDepth = -1;
  let bestEffect: PermissionEffect | null = null;
  let bestIsDirect = false;

  for (const g of grants) {
    // A time-boxed grant must stop authorising the moment it lapses.
    // `liveWindow()` filters expired rows at LOAD time, but the compiled
    // list is cached for 5 minutes — so a grant that expired mid-window
    // kept working until the cache turned over. Re-checking here is a no-op
    // on a fresh list and closes that tail for every caller: the
    // middleware, `can()`, `projectAllowed()` and the explain preview.
    if (g.expiresAt && Date.parse(g.expiresAt) <= Date.now()) continue;

    if (!covers(g.permissionKey, wanted)) continue;
    const depth = specificity(g.permissionKey);
    const isDirect = g.source === 'direct';

    if (depth > bestDepth) {
      bestDepth = depth;
      bestEffect = g.effect;
      bestIsDirect = isDirect;
      continue;
    }
    if (depth < bestDepth) continue;

    // ── Equal specificity ──
    // 1. DENY wins outright.
    if (g.effect === 'DENY' && bestEffect === 'ALLOW') {
      bestEffect = 'DENY';
      bestIsDirect = isDirect;
      continue;
    }
    if (g.effect === 'ALLOW' && bestEffect === 'DENY') continue;
    // 2. Same effect — prefer the direct grant so provenance is accurate.
    if (isDirect && !bestIsDirect) bestIsDirect = true;
  }

  return bestEffect === 'ALLOW';
}

/** Expand a grant list into the flat allow-set the frontend consumes. */
function projectAllowed(grants: ResolvedGrant[]): string[] {
  const allowKeys = grants.filter((g) => g.effect === 'ALLOW').map((g) => g.permissionKey);
  const candidates = expandKeys(allowKeys);
  const out: string[] = [];
  for (const key of candidates) if (resolve(grants, key)) out.push(key);
  return out.sort();
}

// ───────────────────────────────────────────────────────────────────────
// Loading
// ───────────────────────────────────────────────────────────────────────

/** `expiresAt` null (never expires) or still in the future. */
function liveWindow() {
  return { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] };
}

async function loadFromDb(adminId: string): Promise<Omit<EffectivePermissions, 'isSuperAdmin'>> {
  const [direct, assignments] = await Promise.all([
    prisma.adminPermissionGrant.findMany({
      where: { adminId, ...liveWindow() },
      // Stable ordering so React Query's structural sharing preserves object
      // identity across refetches. The grant editor reseeds on identity
      // change, and unstable row order made it reseed spuriously.
      orderBy: { permissionKey: 'asc' },
      select: {
        permissionKey: true,
        effect: true,
        expiresAt: true,
        reason: true,
      },
    }),
    prisma.adminRoleAssignment.findMany({
      where: { adminId, ...liveWindow() },
      select: {
        expiresAt: true,
        role: {
          select: {
            id: true,
            name: true,
            slug: true,
            color: true,
            permissions: { select: { permissionKey: true, effect: true } },
          },
        },
      },
    }),
  ]);

  const grants: ResolvedGrant[] = [];

  for (const a of assignments) {
    for (const p of a.role.permissions) {
      // A stale key (registry node deleted in a later deploy) is dropped
      // rather than trusted — an unknown string must never authorise.
      if (!isKnownPermission(p.permissionKey)) continue;
      grants.push({
        permissionKey: p.permissionKey,
        effect: p.effect,
        source: 'role',
        roleName: a.role.name,
        roleId: a.role.id,
        expiresAt: a.expiresAt?.toISOString() ?? null,
      });
    }
  }

  for (const g of direct) {
    if (!isKnownPermission(g.permissionKey)) continue;
    grants.push({
      permissionKey: g.permissionKey,
      effect: g.effect,
      source: 'direct',
      expiresAt: g.expiresAt?.toISOString() ?? null,
      reason: g.reason,
    });
  }

  return {
    grants,
    allowed: projectAllowed(grants),
    roles: assignments.map((a) => ({
      id: a.role.id,
      name: a.role.name,
      slug: a.role.slug,
      color: a.role.color,
    })),
    registryVersion: PERMISSION_REGISTRY_VERSION,
  };
}

/**
 * Effective permissions for a user. Cached; safe to call per-request.
 * `role` is passed in (the auth middleware already has it) to avoid a
 * second User lookup on every admin request.
 */
export async function getEffectivePermissions(
  adminId: string,
  role: string
): Promise<EffectivePermissions> {
  if (role === 'SUPER_ADMIN') {
    return {
      isSuperAdmin: true,
      grants: [],
      // Super-admins bypass every check, so the projection is only used
      // for UI rendering — hand it the full registry.
      allowed: ALL_PERMISSION_KEYS,
      roles: [],
      registryVersion: PERMISSION_REGISTRY_VERSION,
    };
  }

  if (redis) {
    try {
      const cached = await redis.get(cacheKey(adminId));
      if (cached) {
        return {
          isSuperAdmin: false,
          ...(JSON.parse(cached) as Omit<EffectivePermissions, 'isSuperAdmin'>),
        };
      }
    } catch (err) {
      logger.debug('Permission cache read failed:', (err as Error).message);
    }
  }

  const fresh = await loadFromDb(adminId);

  if (redis) {
    try {
      await redis.set(cacheKey(adminId), JSON.stringify(fresh), 'EX', CACHE_TTL_SECONDS);
    } catch (err) {
      logger.debug('Permission cache write failed:', (err as Error).message);
    }
  }

  return { isSuperAdmin: false, ...fresh };
}

/** Drop the cached grant list for one admin. Call after every mutation. */
export async function invalidate(adminId: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.del(cacheKey(adminId));
  } catch (err) {
    logger.debug('Permission cache invalidation failed:', (err as Error).message);
  }
}

/** Drop cached grants for every admin holding a role (used on role edits). */
export async function invalidateRole(roleId: string): Promise<void> {
  const assignments = await prisma.adminRoleAssignment.findMany({
    where: { roleId },
    select: { adminId: true },
  });
  await Promise.all(assignments.map((a) => invalidate(a.adminId)));
}

/** The single authorisation question. */
export async function can(userId: string, role: string, permissionKey: string): Promise<boolean> {
  if (role === 'SUPER_ADMIN') return true;
  if (role !== 'ADMIN') return false;
  const effective = await getEffectivePermissions(userId, role);
  return resolve(effective.grants, permissionKey);
}

// ───────────────────────────────────────────────────────────────────────
// Mutation
// ───────────────────────────────────────────────────────────────────────

/**
 * Reject anything that isn't a real, admin-grantable key.
 *
 * This is the chokepoint that keeps `users.admins.*` and
 * `admin_control.*` out of every admin's grant list — no admin may mint a
 * peer or widen their own access, so those subtrees are refused here
 * regardless of who is asking.
 */
export function assertGrantable(permissionKey: string): void {
  if (!isKnownPermission(permissionKey)) {
    throw new AppError(`Unknown permission: "${permissionKey}"`, 400, 'UNKNOWN_PERMISSION');
  }
  if (!isGrantablePermission(permissionKey)) {
    throw new AppError(
      `"${getPermission(permissionKey)!.label}" is reserved for super-admins and cannot be granted.`,
      400,
      'PERMISSION_NOT_GRANTABLE'
    );
  }
}

async function assertIsAdmin(adminId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: adminId },
    select: { role: true },
  });
  if (!user) throw new AppError('Admin not found', 404, 'NOT_FOUND');
  if (user.role !== 'ADMIN') {
    throw new AppError(
      user.role === 'SUPER_ADMIN'
        ? 'Super-admins hold every permission by role and cannot be granted individual permissions.'
        : 'Permissions can only be granted to admin accounts.',
      400,
      'NOT_AN_ADMIN'
    );
  }
}

export interface GrantInput {
  permissionKey: string;
  effect?: PermissionEffect;
  expiresAt?: Date | null;
  reason?: string | null;
}

/**
 * Replace an admin's ENTIRE direct grant set in one transaction.
 *
 * The editor is a tree of checkboxes, so a whole-set replace is both the
 * natural fit and the safe one: a partial patch stream can interleave with
 * a concurrent edit and leave a half-applied permission set, which is the
 * one outcome an access-control system must never produce.
 */
export async function setDirectGrants(
  adminId: string,
  grants: GrantInput[],
  grantedBy: string
): Promise<ResolvedGrant[]> {
  await assertIsAdmin(adminId);

  const seen = new Set<string>();
  for (const g of grants) {
    assertGrantable(g.permissionKey);
    if (seen.has(g.permissionKey)) {
      throw new AppError(
        `Duplicate permission in payload: "${g.permissionKey}"`,
        400,
        'DUPLICATE_PERMISSION'
      );
    }
    seen.add(g.permissionKey);
  }

  await prisma.$transaction([
    prisma.adminPermissionGrant.deleteMany({ where: { adminId } }),
    prisma.adminPermissionGrant.createMany({
      data: grants.map((g) => ({
        adminId,
        permissionKey: g.permissionKey,
        effect: g.effect ?? 'ALLOW',
        expiresAt: g.expiresAt ?? null,
        reason: g.reason ?? null,
        grantedBy,
      })),
    }),
  ]);

  await invalidate(adminId);
  const effective = await loadFromDb(adminId);
  return effective.grants;
}

/** Add or update a single grant without touching the rest. */
export async function upsertGrant(
  adminId: string,
  input: GrantInput,
  grantedBy: string
): Promise<void> {
  await assertIsAdmin(adminId);
  assertGrantable(input.permissionKey);

  await prisma.adminPermissionGrant.upsert({
    where: { adminId_permissionKey: { adminId, permissionKey: input.permissionKey } },
    create: {
      adminId,
      permissionKey: input.permissionKey,
      effect: input.effect ?? 'ALLOW',
      expiresAt: input.expiresAt ?? null,
      reason: input.reason ?? null,
      grantedBy,
    },
    update: {
      effect: input.effect ?? 'ALLOW',
      expiresAt: input.expiresAt ?? null,
      reason: input.reason ?? null,
      grantedBy,
    },
  });

  await invalidate(adminId);
}

export async function revokeGrant(adminId: string, permissionKey: string): Promise<void> {
  await prisma.adminPermissionGrant.deleteMany({ where: { adminId, permissionKey } });
  await invalidate(adminId);
}

export async function revokeAllGrants(adminId: string): Promise<void> {
  await prisma.$transaction([
    prisma.adminPermissionGrant.deleteMany({ where: { adminId } }),
    prisma.adminRoleAssignment.deleteMany({ where: { adminId } }),
  ]);
  await invalidate(adminId);
}

// ───────────────────────────────────────────────────────────────────────
// Roles
// ───────────────────────────────────────────────────────────────────────

export interface RoleInput {
  name: string;
  description?: string | null;
  color?: string | null;
  permissions: { permissionKey: string; effect?: PermissionEffect }[];
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export async function createRole(input: RoleInput, createdBy: string) {
  for (const p of input.permissions) assertGrantable(p.permissionKey);

  const slug = slugify(input.name);
  if (!slug) {
    throw new AppError(
      'Role name must contain at least one letter or digit',
      400,
      'INVALID_ROLE_NAME'
    );
  }

  return prisma.adminRole.create({
    data: {
      name: input.name.trim(),
      slug,
      description: input.description ?? null,
      color: input.color ?? 'blue',
      createdBy,
      permissions: {
        create: input.permissions.map((p) => ({
          permissionKey: p.permissionKey,
          effect: p.effect ?? 'ALLOW',
        })),
      },
    },
    include: { permissions: true, _count: { select: { assignments: true } } },
  });
}

export async function updateRole(roleId: string, input: Partial<RoleInput>) {
  const existing = await prisma.adminRole.findUnique({ where: { id: roleId } });
  if (!existing) throw new AppError('Role not found', 404, 'NOT_FOUND');

  if (input.permissions) {
    for (const p of input.permissions) assertGrantable(p.permissionKey);
  }

  const data: Prisma.AdminRoleUpdateInput = {};
  if (input.name !== undefined) {
    data.name = input.name.trim();
    // ── A SYSTEM role's slug is its identity, and must never move ──
    // `ensureSystemRoles()` reconciles the baseline roles on every boot by
    // looking each one up by slug and CREATING it when absent. Re-slugging
    // "Support Agent" to `tier-1-support` therefore made the original row
    // invisible to that lookup, so the next process start silently minted a
    // second, empty "Support Agent" — leaving two roles with the same
    // apparent name, one of which held all the real assignments.
    // Renaming stays allowed (it is just a display label); only the slug is
    // pinned.
    if (!existing.isSystem) data.slug = slugify(input.name);
  }
  if (input.description !== undefined) data.description = input.description;
  if (input.color !== undefined) data.color = input.color;

  const updated = await prisma.$transaction(async (tx) => {
    if (input.permissions) {
      await tx.adminRolePermission.deleteMany({ where: { roleId } });
      await tx.adminRolePermission.createMany({
        data: input.permissions.map((p) => ({
          roleId,
          permissionKey: p.permissionKey,
          effect: p.effect ?? 'ALLOW',
        })),
      });
    }
    return tx.adminRole.update({
      where: { id: roleId },
      data,
      include: { permissions: true, _count: { select: { assignments: true } } },
    });
  });

  // Roles are live-linked, so a permission edit changes what every holder
  // can do right now — their caches must go with it.
  await invalidateRole(roleId);
  return updated;
}

export async function deleteRole(roleId: string): Promise<void> {
  const role = await prisma.adminRole.findUnique({
    where: { id: roleId },
    select: { isSystem: true },
  });
  if (!role) throw new AppError('Role not found', 404, 'NOT_FOUND');
  if (role.isSystem) {
    throw new AppError(
      'System roles ship with the platform and cannot be deleted. Clone it instead.',
      400,
      'SYSTEM_ROLE'
    );
  }
  await invalidateRole(roleId);
  await prisma.adminRole.delete({ where: { id: roleId } });
}

export async function listRoles() {
  return prisma.adminRole.findMany({
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    include: {
      permissions: { select: { permissionKey: true, effect: true } },
      _count: { select: { assignments: true } },
    },
  });
}

export async function assignRole(
  roleId: string,
  adminId: string,
  assignedBy: string,
  expiresAt?: Date | null
) {
  await assertIsAdmin(adminId);
  const assignment = await prisma.adminRoleAssignment.upsert({
    where: { roleId_adminId: { roleId, adminId } },
    create: { roleId, adminId, assignedBy, expiresAt: expiresAt ?? null },
    update: { assignedBy, expiresAt: expiresAt ?? null },
  });
  await invalidate(adminId);
  return assignment;
}

export async function unassignRole(roleId: string, adminId: string): Promise<void> {
  await prisma.adminRoleAssignment.deleteMany({ where: { roleId, adminId } });
  await invalidate(adminId);
}

/** Replace the full role set on one admin. */
export async function setRoles(
  adminId: string,
  roleIds: string[],
  assignedBy: string
): Promise<void> {
  await assertIsAdmin(adminId);
  await prisma.$transaction([
    prisma.adminRoleAssignment.deleteMany({ where: { adminId } }),
    prisma.adminRoleAssignment.createMany({
      data: roleIds.map((roleId) => ({ roleId, adminId, assignedBy })),
      skipDuplicates: true,
    }),
  ]);
  await invalidate(adminId);
}

// ───────────────────────────────────────────────────────────────────────
// Introspection (control centre)
// ───────────────────────────────────────────────────────────────────────

/** The registry, for the tree editor. */
export function getRegistry() {
  return {
    tree: PERMISSION_TREE,
    version: PERMISSION_REGISTRY_VERSION,
    grantableCount: GRANTABLE_PERMISSION_KEYS.length,
    totalCount: ALL_PERMISSION_KEYS.length,
  };
}

/**
 * The access matrix: every admin × their effective allow-set. Powers the
 * control centre's "who can do what" grid and the reverse lookup ("which
 * admins hold billing.refunds.process?").
 */
export async function getAccessMatrix() {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      avatar: true,
      isActive: true,
      isSuspended: true,
      lastActiveAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const rows = await Promise.all(
    admins.map(async (admin) => {
      const effective = await loadFromDb(admin.id);
      return {
        admin,
        roles: effective.roles,
        allowed: effective.allowed,
        directGrantCount: effective.grants.filter((g) => g.source === 'direct').length,
        denyCount: effective.grants.filter((g) => g.effect === 'DENY').length,
      };
    })
  );

  return rows;
}

/** Which admins hold a given permission — the reverse of the matrix. */
export async function getHolders(permissionKey: string) {
  if (!isKnownPermission(permissionKey)) {
    throw new AppError(`Unknown permission: "${permissionKey}"`, 400, 'UNKNOWN_PERMISSION');
  }
  const matrix = await getAccessMatrix();
  return matrix
    .filter((row) => row.allowed.includes(permissionKey))
    .map((row) => ({ admin: row.admin, roles: row.roles }));
}

/**
 * Explain a decision: which grant actually decided it, and why. Backs the
 * "why can/can't this admin do X?" popover — an access-control system that
 * cannot explain itself gets worked around instead of used.
 */
export async function explain(adminId: string, permissionKey: string) {
  if (!isKnownPermission(permissionKey)) {
    throw new AppError(`Unknown permission: "${permissionKey}"`, 400, 'UNKNOWN_PERMISSION');
  }
  const { grants } = await loadFromDb(adminId);
  const matching = grants
    .filter((g) => covers(g.permissionKey, permissionKey))
    .sort((a, b) => specificity(b.permissionKey) - specificity(a.permissionKey));

  const allowed = resolve(grants, permissionKey);
  const decisive = matching.find(
    (g) =>
      specificity(g.permissionKey) ===
        (matching[0] ? specificity(matching[0].permissionKey) : -1) &&
      g.effect === (allowed ? 'ALLOW' : 'DENY')
  );

  return {
    permissionKey,
    allowed,
    /** The grant that won, or null when nothing matched (implicit deny). */
    decisive: decisive ?? null,
    /** Every grant that touched this key, most specific first. */
    considered: matching,
    /** Ancestor keys a super-admin could grant to widen this in one step. */
    ancestors: ancestorsOf(permissionKey),
  };
}

/**
 * Sweep expired grants and role assignments.
 *
 * Purely hygienic — resolution already filters on the live window, so an
 * un-swept expired row authorises nothing. This just stops the tables
 * accumulating dead rows and keeps the control-centre counts honest.
 */
export async function sweepExpired(): Promise<{ grants: number; assignments: number }> {
  const now = new Date();
  const [grants, assignments] = await prisma.$transaction([
    prisma.adminPermissionGrant.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.adminRoleAssignment.deleteMany({ where: { expiresAt: { lt: now } } }),
  ]);
  if (grants.count || assignments.count) {
    logger.info(
      `PBAC sweep: removed ${grants.count} expired grant(s), ${assignments.count} expired role assignment(s)`
    );
  }
  return { grants: grants.count, assignments: assignments.count };
}

// ───────────────────────────────────────────────────────────────────────
// System roles
// ───────────────────────────────────────────────────────────────────────

/**
 * The baseline roles that ship with the product.
 *
 * These exist so a fresh install is USABLE on day one: a super-admin adding
 * their first help-desk hire should not have to reason about 400 permission
 * keys to get a working account. Each is a coherent job description, not a
 * grab-bag.
 *
 * They are `isSystem` (undeletable, cloneable). What a deploy may change on
 * an existing one is deliberately small (`ensureSystemRoles`): keys added to
 * a definition here are added to the role once, keys an operator removed
 * are never put back, and nothing is ever taken away. A description is
 * replaced only while it still reads as one we shipped.
 *
 * Settings and platform behaviour stay out of every role
 * (`platform.system_config.edit` and each area's own settings), as do full
 * exports of users and jobs: grants a human should make consciously. The one
 * role that moves money is Billing Operations: working refunds is its job,
 * and its description says so.
 */
interface SystemRoleSpec {
  name: string;
  slug: string;
  description: string;
  /** Descriptions shipped before: replaced while the role still has one */
  previousDescriptions?: string[];
  color: string;
  keys: string[];
}

/** Assisted Hiring work that every specialist does. */
const ASSISTED_HIRING_WORK = [
  'assisted_hiring.view',
  'assisted_hiring.claim',
  'assisted_hiring.edit',
  'assisted_hiring.workflow.schedule_call',
  'assisted_hiring.workflow.start',
  'assisted_hiring.workflow.deliver',
  'assisted_hiring.workflow.complete',
  'assisted_hiring.workflow.extend',
  'assisted_hiring.profiles',
  'assisted_hiring.notes',
  'assisted_hiring.messages',
  'assisted_hiring.job_post',
  // The off-platform CV library is a source for the shortlist
  'resume_watermark.off_platform.view',
  // Posting the role for the company, then finishing it on the edit page
  'jobs.listing.view',
  'jobs.authoring.create',
  'jobs.authoring.edit',
];

const SYSTEM_ROLES: SystemRoleSpec[] = [
  {
    name: 'Support Agent',
    slug: 'support-agent',
    description:
      'Front-line help desk: read users, work tickets and contact messages, no destructive or credential powers.',
    color: 'blue',
    keys: [
      'users.candidates.account.view',
      'users.candidates.activity.applications',
      'users.employers.account.view',
      'users.employers.activity.jobs',
      'support.tickets.view',
      'support.tickets.view_all',
      'support.tickets.reply',
      'support.tickets.notes',
      'support.tickets.assign',
      'support.tickets.status',
      'support.tickets.close',
      'support.contact.view',
      'jobs.listing.view',
      'analytics.overview',
    ],
  },
  {
    name: 'Content Moderator',
    slug: 'content-moderator',
    description:
      'Polices job posts, reviews, flagged content, the suggestion lists, verifications and company claims and integrity cases, with the uploaded documents. Can approve, reject and flag, merge suggestion spellings, and delete reviews, but not restrict or remove accounts.',
    previousDescriptions: [
      'Polices job posts, reviews and flagged content. Can approve, reject and flag — and delete reviews, but not accounts.',
      'Polices job posts, reviews, flagged content, verifications and company claims and integrity cases, with the uploaded documents. Can approve, reject and flag, and delete reviews, but not restrict or remove accounts.',
    ],
    color: 'amber',
    keys: [
      'jobs.listing.view',
      'jobs.moderation',
      'moderation',
      'reviews',
      'verifications.candidate',
      'verifications.employer',
      // Approving a verification means reading what was uploaded
      'verifications.documents.view',
      'curated_listings',
      'analytics.overview',
      // What people add to the suggestion lists: review, merge, tidy (11 Nov 2026)
      'suggestions.view',
      'suggestions.review',
      'suggestions.edit',
      // The company trust queues; holds, restrictions and the blocklist are
      // Company Trust & Safety's
      'company_claims.view',
      'company_claims.documents',
      'company_claims.decide',
      'company_integrity.view',
      'company_integrity.decide',
    ],
  },
  {
    name: 'Growth / Marketing',
    slug: 'growth-marketing',
    description:
      'Runs the WhatsApp and Email campaign systems end to end, including sending. No settings or deliverability configuration.',
    color: 'violet',
    keys: [
      'whatsapp.inbox',
      'whatsapp.contacts',
      'whatsapp.templates',
      'whatsapp.campaigns',
      'whatsapp.segments',
      'whatsapp.automation',
      'whatsapp.groups',
      'whatsapp.analytics',
      'email.inbox',
      'email.contacts',
      'email.sets',
      'email.segments',
      'email.templates',
      'email.campaigns',
      'email.automation',
      'email.analytics',
      'email.bulk_jobs',
      'analytics.overview',
    ],
  },
  {
    name: 'Billing Operations',
    slug: 'billing-operations',
    description:
      'Reads the financial centre and works refunds (approving one sends the money back), disputes and quotes. Cannot edit the plan catalogue or billing settings.',
    previousDescriptions: [
      'Reads the financial centre and works refunds, disputes and quotes. Cannot edit the plan catalogue or billing settings.',
    ],
    color: 'emerald',
    keys: [
      'billing.dashboard',
      'billing.orders',
      'billing.transactions',
      'billing.subscriptions.view',
      'billing.invoices',
      'billing.refunds',
      'billing.settlements',
      'billing.disputes',
      'billing.quotes',
      'billing.coupons.view',
      'billing.plans.view',
      'billing.ledger.view',
      'billing.audit',
    ],
  },
  {
    name: 'Read Only Auditor',
    slug: 'read-only-auditor',
    description:
      'Sees every queue, record, setting and log, and changes nothing. Leaves out personal details an audit does not need: identity and claim documents, CVs, contact details and contact lists, private mailboxes and sign-in sessions.',
    previousDescriptions: [
      'Sees everything that can be seen and changes nothing. Useful for compliance reviews and onboarding.',
    ],
    color: 'slate',
    keys: [
      'users.candidates.account.view',
      'users.candidates.activity.applications',
      'users.candidates.activity.verifications',
      'users.candidates.activity.audit',
      'users.employers.account.view',
      'users.employers.company.view',
      'users.employers.activity.jobs',
      'users.employers.activity.verifications',
      'users.employers.activity.audit',
      'jobs.listing.view',
      'jobs.applications.view',
      'jobs.applications.stats',
      'verifications.candidate.view',
      'verifications.employer.view',
      'moderation.keywords.view',
      'reviews.view',
      'reviews.reports.view',
      'support.tickets.view',
      'support.tickets.view_all',
      'support.contact.view',
      'support.macros.view',
      'support.automation.view',
      'support.settings.view',
      'support.enquiries.view',
      'support.analytics',
      'whatsapp.inbox.view',
      'whatsapp.templates.view',
      'whatsapp.templates.analytics',
      'whatsapp.campaigns.view',
      'whatsapp.campaigns.analytics',
      'whatsapp.segments.view',
      'whatsapp.groups.view',
      'whatsapp.suppression.view',
      'whatsapp.channels.view',
      'whatsapp.analytics.view',
      'whatsapp.settings.view',
      'email.inbox.view',
      'email.sets.view',
      'email.segments.view',
      'email.templates.view',
      'email.templates.versions',
      'email.templates.preview',
      'email.campaigns.view',
      'email.campaigns.analytics',
      'email.senders.view',
      'email.suppression.view',
      'email.unsubscribes.view',
      'email.analytics.view',
      'email.bulk_jobs.view',
      'email.settings.view',
      'billing.dashboard',
      'billing.orders.view',
      'billing.transactions.view',
      'billing.subscriptions.view',
      'billing.invoices.view',
      'billing.refunds.view',
      'billing.settlements.view',
      'billing.disputes.view',
      'billing.plans.view',
      'billing.coupons.view',
      'billing.coupons.analytics',
      'billing.quotes.view',
      'billing.fraud.view',
      'billing.entitlements.view',
      'billing.ledger.view',
      'billing.webhooks.view',
      'billing.audit',
      'billing.settings.view',
      'vendors.view',
      'vendors.reviews.view',
      'vendors.analytics',
      'assisted_hiring.view',
      'curated_listings.view',
      'suggestions.view',
      // Companies' webhook URLs and API keys, not what deliveries sent (11 Nov 2026)
      'integrations.view',
      'resume_watermark.config.view',
      'follows.view',
      'follows.stats',
      'teams.view',
      'company_claims.view',
      'company_integrity.view',
      'analytics',
      'reports.view',
      'reports.jobs_monitor.view',
      'platform.audit_logs.view',
      'platform.feature_flags.view',
      'platform.system_config.view',
      'platform.email_templates.view',
      'platform.email_templates.preview',
      'external_jobs.overview.view',
      'external_jobs.routes.view',
      'external_jobs.sources.view',
      'external_jobs.boards.view',
      'external_jobs.schedules.view',
      'external_jobs.runs.view',
      'external_jobs.warehouse.view',
      'external_jobs.review.view',
      'external_jobs.duplicates.view',
      'external_jobs.jobs.view',
      'external_jobs.changes.view',
      'external_jobs.notices.view',
      'external_jobs.companies.view',
      'external_jobs.rules.view',
      'external_jobs.government.view',
      'external_jobs.reports.view',
      'external_jobs.applicants.view',
      'external_jobs.analytics.view',
      'external_jobs.settings.view',
      'resume_insights.view',
      // The community feed (30 Nov 2026). Reporters' emails need `resolve`.
      'community.posts.view',
      'community.reports.view',
      'community.insights.view',
      'community.settings.view',
    ],
  },
  {
    name: 'Assisted Hiring Specialist',
    slug: 'assisted-hiring-specialist',
    description:
      'Works Assisted Hiring requests: takes them, books the requirement call, builds and delivers the shortlist, posts the job for the company and messages it. Cannot assign others, cancel a request, open one without an order or change settings.',
    color: 'cyan',
    keys: ASSISTED_HIRING_WORK,
  },
  {
    name: 'Assisted Hiring Manager',
    slug: 'assisted-hiring-manager',
    description:
      'Runs the Assisted Hiring desk: everything a specialist does, plus assigning requests, cancelling them and opening one for a company without an order. Settings stay a separate grant.',
    color: 'cyan',
    keys: [
      ...ASSISTED_HIRING_WORK,
      'assisted_hiring.assign',
      'assisted_hiring.workflow',
      'assisted_hiring.create',
    ],
  },
  {
    name: 'Company Trust & Safety',
    slug: 'company-trust-safety',
    description:
      'Company claims and integrity: reviews claims and employer verifications with their documents, works duplicate and impersonation cases, holds or restricts companies and keeps the blocklist. Integrity settings and suspending accounts stay separate grants.',
    color: 'rose',
    keys: [
      'company_claims',
      'company_integrity.view',
      'company_integrity.decide',
      'company_integrity.restrict',
      'company_integrity.blocklist',
      'verifications.employer',
      'verifications.documents.view',
      'users.employers.account.view',
      'users.employers.company.view',
      'teams.view',
      'jobs.listing.view',
    ],
  },
  {
    name: 'Hiring Enquiries',
    slug: 'hiring-enquiries',
    description:
      'Answers hiring enquiries from employers (HE-…): reads them, replies, assigns and closes them, and looks up the employer and their company.',
    color: 'blue',
    keys: ['support.enquiries', 'users.employers.account.view', 'users.employers.company.view'],
  },
  {
    name: 'External Jobs Operator',
    slug: 'external-jobs-operator',
    description:
      'Runs the external jobs pipeline day to day: sources, routes, boards, schedules and runs, the warehouse, review and duplicates, live jobs, changes, notices, companies, rules, government notices and reports. Deleting, pausing routes, hiding sources, licences, confirming suspect runs, bulk actions, exports, merges and recording opt-outs stay separate grants; the engine, credentials, purge, the notice template and settings stay with super-admins.',
    color: 'violet',
    keys: [
      'external_jobs.overview.view',
      'external_jobs.routes.view',
      'external_jobs.routes.create',
      'external_jobs.routes.edit',
      'external_jobs.sources.view',
      'external_jobs.sources.create',
      'external_jobs.sources.edit',
      'external_jobs.sources.run',
      'external_jobs.sources.lifecycle.pause',
      'external_jobs.boards.view',
      'external_jobs.boards.edit',
      'external_jobs.boards.approve',
      'external_jobs.schedules.view',
      'external_jobs.schedules.edit',
      'external_jobs.runs.view',
      'external_jobs.runs.retry',
      'external_jobs.warehouse.view',
      'external_jobs.warehouse.edit',
      'external_jobs.warehouse.publish',
      'external_jobs.review.view',
      'external_jobs.review.decide',
      'external_jobs.duplicates.view',
      'external_jobs.duplicates.decide',
      'external_jobs.jobs.view',
      'external_jobs.jobs.hide',
      'external_jobs.jobs.pin',
      'external_jobs.jobs.override',
      'external_jobs.jobs.recheck',
      'external_jobs.changes.view',
      'external_jobs.changes.revert',
      'external_jobs.notices.view',
      'external_jobs.notices.send',
      'external_jobs.companies.view',
      'external_jobs.companies.edit',
      'external_jobs.companies.claims',
      'external_jobs.rules.view',
      'external_jobs.rules.edit',
      'external_jobs.government.view',
      'external_jobs.government.edit',
      'external_jobs.reports.view',
      'external_jobs.applicants.view',
      'external_jobs.reports.resolve',
      'external_jobs.analytics.view',
      'external_jobs.settings.view',
    ],
  },
  {
    name: 'Resume Watermark Operator',
    slug: 'resume-watermark-operator',
    description:
      'Watermarks CVs: views on-platform resumes and keeps the off-platform CV library, and downloads watermarked copies one at a time. Bulk downloads, deleting and the configuration stay separate grants.',
    color: 'slate',
    keys: [
      'resume_watermark.config.view',
      'resume_watermark.on_platform.view',
      'resume_watermark.on_platform.download',
      'resume_watermark.off_platform.view',
      'resume_watermark.off_platform.create',
      'resume_watermark.off_platform.edit',
      'resume_watermark.off_platform.upload',
      'resume_watermark.off_platform.download',
    ],
  },
  {
    name: 'Employer Teams Support',
    slug: 'employer-teams-support',
    description:
      "Helps companies with their teams and integrations: sees members, invitations and requests to join, and changes a member's role, suspends or reactivates them when asked; sees their webhook URLs and API keys, switches a misbehaving URL off and revokes a key. Removing members, changing a company's owner and reading what a webhook sent stay separate grants.",
    previousDescriptions: [
      "Helps companies with their teams: sees members, invitations and requests to join, and changes a member's role, suspends or reactivates them when asked. Removing members and changing a company's owner stay separate grants.",
    ],
    color: 'blue',
    keys: [
      'teams.view',
      'teams.manage',
      'users.employers.account.view',
      'users.employers.company.view',
      // Companies' webhook URLs and API keys (11 Nov 2026)
      'integrations.view',
      'integrations.manage',
    ],
  },
  {
    name: 'Reports & Analytics',
    slug: 'reports-analytics',
    description:
      'Reads every analytics dashboard and builds, previews and generates reports (they can include personal details when asked), and follows export jobs and can cancel them. The full user and job exports stay separate grants.',
    color: 'emerald',
    keys: [
      'analytics',
      'reports.view',
      'reports.preview',
      'reports.generate',
      'reports.exports.analytics',
      'reports.jobs_monitor',
      // The resume builder and parsing dashboard (9 Nov 2026)
      'resume_insights.view',
    ],
  },
  {
    // 9 Nov 2026: the team's candidate data, offline and into Assisted Hiring
    name: 'Candidate Data Specialist',
    slug: 'candidate-data-specialist',
    description:
      "Looks after Hire Adda's candidate data: searches candidates, opens their profiles, contact details and CVs, exports the candidates and fields chosen (CSV, Excel, JSON, PDF and CV bundles) for the team, adds candidates to Assisted Hiring shortlists, and reads and exports the resume builder and parsing statistics. Changing or deleting accounts, credentials and settings stay separate grants.",
    color: 'violet',
    keys: [
      'candidate_data.view',
      'candidate_data.export',
      'candidate_data.private',
      'candidate_data.cvs',
      'users.candidates.account.view',
      'users.candidates.profile.view',
      'users.candidates.profile.resume',
      'users.candidates.profile.contact',
      'users.candidates.activity.applications',
      'resume_watermark.on_platform.view',
      'resume_watermark.on_platform.download',
      'resume_watermark.on_platform.bulk_download',
      'resume_watermark.off_platform.view',
      'resume_watermark.off_platform.download',
      'resume_watermark.off_platform.bulk_download',
      'assisted_hiring.view',
      'assisted_hiring.profiles.add',
      'assisted_hiring.notes',
      'resume_insights.view',
      'resume_insights.export',
    ],
  },
  {
    // 30 Nov 2026 (docs/community-feed/PLAN.md D16)
    name: 'Community Manager',
    slug: 'community-manager',
    description:
      'Runs the public community feed: writes, schedules, publishes, edits and deletes posts, posts in bulk, manages saved publishers, handles reports and requests to remove details, and reads its insights and settings. Changing its settings, such as switching the page on or off, stays a separate grant, and only super admins can override the checks on posts that ask for money or ID.',
    color: 'blue',
    keys: [
      'community.posts.view',
      'community.posts.create',
      'community.posts.edit',
      'community.posts.publish',
      'community.posts.delete',
      'community.posts.export',
      'community.bulk',
      'community.publishers.manage',
      'community.reports.view',
      'community.reports.resolve',
      'community.insights.view',
      'community.settings.view',
    ],
  },
];

/**
 * What each of the first five roles was created with, before definitions
 * could grow (27 Oct 2026). A role with no record of what it was given
 * counts these as given, so a key an operator removed doesn't come back.
 */
const ORIGINAL_ROLE_KEYS: Record<string, string[]> = {
  'support-agent': [
    'users.candidates.account.view',
    'users.candidates.activity.applications',
    'users.employers.account.view',
    'users.employers.activity.jobs',
    'support.tickets.view',
    'support.tickets.view_all',
    'support.tickets.reply',
    'support.tickets.notes',
    'support.tickets.assign',
    'support.tickets.status',
    'support.tickets.close',
    'support.contact.view',
    'jobs.listing.view',
    'analytics.overview',
  ],
  'content-moderator': [
    'jobs.listing.view',
    'jobs.moderation',
    'moderation',
    'reviews',
    'verifications.candidate',
    'verifications.employer',
    'curated_listings',
    'analytics.overview',
  ],
  'growth-marketing': [
    'whatsapp.inbox',
    'whatsapp.contacts',
    'whatsapp.templates',
    'whatsapp.campaigns',
    'whatsapp.segments',
    'whatsapp.automation',
    'whatsapp.analytics',
    'email.inbox',
    'email.contacts',
    'email.sets',
    'email.segments',
    'email.templates',
    'email.campaigns',
    'email.automation',
    'email.analytics',
    'email.bulk_jobs',
    'analytics.overview',
  ],
  'billing-operations': [
    'billing.dashboard',
    'billing.orders',
    'billing.transactions',
    'billing.subscriptions.view',
    'billing.invoices',
    'billing.refunds',
    'billing.settlements',
    'billing.disputes',
    'billing.quotes',
    'billing.coupons.view',
    'billing.plans.view',
    'billing.ledger.view',
    'billing.audit',
  ],
  'read-only-auditor': [
    'users.candidates.account.view',
    'users.employers.account.view',
    'jobs.listing.view',
    'jobs.applications.view',
    'jobs.applications.stats',
    'verifications.candidate.view',
    'verifications.employer.view',
    'moderation.keywords.view',
    'reviews.view',
    'support.tickets.view',
    'support.tickets.view_all',
    'support.analytics',
    'whatsapp.inbox.view',
    'whatsapp.analytics.view',
    'email.inbox.view',
    'email.analytics.view',
    'billing.dashboard',
    'billing.audit',
    'vendors.view',
    'teams.view',
    'follows.view',
    'follows.stats',
    'analytics',
    'platform.audit_logs.view',
  ],
};

/** SystemConfig: the definition keys each system role has been given, by slug. */
const SYSTEM_ROLES_APPLIED_KEY = 'pbac.system_roles.applied';
const SYSTEM_ROLES_LOCK = 'pbac_system_roles';

const isKeyLists = (v: unknown): v is Record<string, string[]> =>
  Boolean(v) &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.values(v as object).every((x) => Array.isArray(x));

interface SystemRoleChange {
  roleId: string;
  name: string;
  created: boolean;
  added: string[];
  describedAgain: boolean;
}

/**
 * Create the missing system roles and give existing ones what their
 * definition gained since. Add-only and operator-safe:
 *  · a definition key is added once: SystemConfig records what each role
 *    was given, so a key an operator removed is never put back;
 *  · nothing is ever removed, and keys an operator added stay;
 *  · a description is replaced only while it is still one we shipped;
 *  · a new role whose name a custom role already uses gets " (built-in)",
 *    and a custom role holding a built-in slug is left alone.
 * Runs on every boot under an advisory lock, so replicas starting together
 * apply it once. Each change is audited (by the system) and the holders'
 * permission caches dropped. Returns the number of roles created.
 */
export async function ensureSystemRoles(createdBy = 'system'): Promise<number> {
  const changes: SystemRoleChange[] = [];

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${SYSTEM_ROLES_LOCK}))`;
      const record = await tx.systemConfig.findUnique({ where: { key: SYSTEM_ROLES_APPLIED_KEY } });
      const stored = record?.value;
      const applied: Record<string, string[]> = isKeyLists(stored) ? { ...stored } : {};
      let recordChanged = false;

      for (const spec of SYSTEM_ROLES) {
        // A key that vanished from the registry in a later refactor must not
        // block the whole role.
        const keys = spec.keys.filter(isGrantablePermission);
        if (keys.length < spec.keys.length) {
          logger.warn(
            `System role "${spec.name}": ${spec.keys.length - keys.length} permission key(s) are no longer in the registry and were skipped.`
          );
        }

        const existing = await tx.adminRole.findUnique({
          where: { slug: spec.slug },
          include: { permissions: { select: { permissionKey: true } } },
        });

        if (!existing) {
          let name = spec.name;
          if (await tx.adminRole.findUnique({ where: { name } })) {
            name = `${spec.name} (built-in)`;
            if (await tx.adminRole.findUnique({ where: { name } })) {
              logger.warn(`System role "${spec.name}": its name is taken, so it was not created.`);
              continue;
            }
          }
          const role = await tx.adminRole.create({
            data: {
              name,
              slug: spec.slug,
              description: spec.description,
              color: spec.color,
              isSystem: true,
              createdBy,
              permissions: { create: keys.map((permissionKey) => ({ permissionKey })) },
            },
          });
          applied[spec.slug] = keys;
          recordChanged = true;
          changes.push({
            roleId: role.id,
            name,
            created: true,
            added: keys,
            describedAgain: false,
          });
          continue;
        }

        if (!existing.isSystem) {
          logger.warn(
            `System role "${spec.name}": the custom role "${existing.name}" holds its slug, so it was left alone.`
          );
          continue;
        }

        const given = new Set(applied[spec.slug] ?? ORIGINAL_ROLE_KEYS[spec.slug] ?? keys);
        const held = new Set(existing.permissions.map((p) => p.permissionKey));
        const added = keys.filter((k) => !given.has(k) && !held.has(k));
        if (added.length) {
          await tx.adminRolePermission.createMany({
            data: added.map((permissionKey) => ({ roleId: existing.id, permissionKey })),
            skipDuplicates: true,
          });
        }
        const describedAgain =
          existing.description !== spec.description &&
          Boolean(spec.previousDescriptions?.includes(existing.description ?? ''));
        if (describedAgain) {
          await tx.adminRole.update({
            where: { id: existing.id },
            data: { description: spec.description },
          });
        }

        const nowGiven = [...new Set([...given, ...keys])];
        if (applied[spec.slug]?.length !== nowGiven.length) {
          applied[spec.slug] = nowGiven;
          recordChanged = true;
        }
        if (added.length || describedAgain) {
          changes.push({
            roleId: existing.id,
            name: existing.name,
            created: false,
            added,
            describedAgain,
          });
        }
      }

      if (recordChanged) {
        await tx.systemConfig.upsert({
          where: { key: SYSTEM_ROLES_APPLIED_KEY },
          create: { key: SYSTEM_ROLES_APPLIED_KEY, value: applied },
          update: { value: applied },
        });
      }
    },
    { timeout: 30_000 }
  );

  for (const change of changes) {
    // Roles are live-linked: holders' caches go with the change
    if (!change.created) await invalidateRole(change.roleId);
    await AuditService.log({
      action: change.created ? 'ADMIN_ROLE_CREATE' : 'ADMIN_ROLE_UPDATE',
      entity: 'AdminRole',
      entityId: change.roleId,
      performedBy: null,
      details: {
        source: 'built-in role definitions',
        name: change.name,
        ...(change.created ? { permissions: change.added } : { added: change.added }),
        ...(change.describedAgain ? { description: 'updated to the current built-in text' } : {}),
      },
    });
    logger.info(
      change.created
        ? `PBAC: created the system role "${change.name}" (${change.added.length} permission(s))`
        : `PBAC: system role "${change.name}" gained ${change.added.length} permission(s)${change.describedAgain ? ' and its new description' : ''}`
    );
  }
  return changes.filter((c) => c.created).length;
}

export const permissionService = {
  ensureSystemRoles,
  getEffectivePermissions,
  can,
  resolve,
  invalidate,
  invalidateRole,
  setDirectGrants,
  upsertGrant,
  revokeGrant,
  revokeAllGrants,
  assertGrantable,
  createRole,
  updateRole,
  deleteRole,
  listRoles,
  assignRole,
  unassignRole,
  setRoles,
  getRegistry,
  getAccessMatrix,
  getHolders,
  explain,
  sweepExpired,
};
