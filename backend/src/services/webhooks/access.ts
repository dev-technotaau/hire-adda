import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import type { TeamPermission } from '../../config/team-permissions';
import { eventSpec, eventTeamPermission, isWhatsappEvent, teamPermissionLabel } from './catalog';

/**
 * Integrations show nobody more than their dashboard does (11 Nov 2026).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Webhooks and API keys need the Integrations permission (the routes), and
 * on top of it:
 *   - choosing an event or a key scope needs the team permission whose
 *     dashboard shows what it carries: an application event, or the
 *     applications:read scope, needs "See applicants" (catalog.ts
 *     `eventTeamPermission`, api-keys.ts `SCOPE_PERMISSION`);
 *   - a company's webhook URL sends as the person who last set its address
 *     or events (its `userId`), and an API key reads as the person who made
 *     it: only while they work in the company (an active account and a seat
 *     the company hasn't suspended and its plan covers), and only what their
 *     role covers then. Leaving the team, a suspended seat or a permission
 *     taken away holds it back within a minute (`personAccess` is cached that
 *     long). Someone with the access can take a URL over; a key is replaced.
 * The company's owner holds every permission.
 */

/** Why a person can't act for the company now */
export type AccessGap = 'NOT_ON_TEAM' | 'PAUSED' | 'ACCOUNT';

export interface PersonAccess {
  userId: string | null;
  name: string | null;
  /** Works in the company now, with an active account */
  active: boolean;
  gap: AccessGap | null;
  permissions: TeamPermission[];
}

const ACCESS_TTL_MS = 60_000;
const MAX_CACHED = 2_000;
const cache = new Map<string, { at: number; value: PersonAccess }>();

async function loadAccess(userId: string, companyId: string): Promise<PersonAccess> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true, isActive: true, isSuspended: true },
  });
  const name = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || null : null;
  const none = (gap: AccessGap): PersonAccess => ({
    userId,
    name,
    active: false,
    gap,
    permissions: [],
  });
  if (!user || !user.isActive || user.isSuspended) return none('ACCOUNT');
  const { getEmployerContext } = await import('../employer-context.service');
  const ctx = await getEmployerContext(userId);
  if (!ctx || ctx.companyId !== companyId) return none('NOT_ON_TEAM');
  // A suspended seat, or one the plan doesn't cover: the dashboard is closed to them too
  if (ctx.status !== 'ACTIVE') return none('PAUSED');
  return { userId, name, active: true, gap: null, permissions: ctx.permissions };
}

/** What a person may see in a company now (cached for a minute). */
export async function personAccess(
  userId: string | null | undefined,
  companyId: string
): Promise<PersonAccess> {
  if (!userId) return { userId: null, name: null, active: false, gap: 'ACCOUNT', permissions: [] };
  const key = `${companyId}:${userId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ACCESS_TTL_MS) return hit.value;
  const value = await loadAccess(userId, companyId);
  if (cache.size >= MAX_CACHED) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** The permissions these events need that `held` lacks, once each. */
export function missingForEvents(
  events: readonly string[],
  held: readonly TeamPermission[]
): TeamPermission[] {
  const out: TeamPermission[] = [];
  for (const event of events) {
    const need = eventTeamPermission(event);
    if (need && !held.includes(need) && !out.includes(need)) out.push(need);
  }
  return out;
}

/** The events among `events` that need one of `permissions`. */
export function eventsNeeding(
  events: readonly string[],
  permissions: readonly TeamPermission[]
): string[] {
  return events.filter((e) => {
    const need = eventTeamPermission(e);
    return Boolean(need && permissions.includes(need));
  });
}

/** "Application submitted, Application status changed" */
export function eventLabels(events: readonly string[]): string {
  return events.map((e) => eventSpec(e)?.label ?? e).join(', ');
}

/** `"See applicants"`, or `"See jobs" and "See applicants"` */
export function quotedPermissions(permissions: readonly TeamPermission[]): string {
  const names = permissions.map((p) => `"${teamPermissionLabel(p)}"`);
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The 403 the employer routes answer for a permission the role lacks (middleware/team-permission.ts). */
export function teamPermissionDenied(
  message: string,
  missing: readonly TeamPermission[]
): AppError {
  const err = new AppError(message, 403, 'TEAM_PERMISSION_DENIED') as AppError & {
    details?: unknown;
  };
  err.details = missing.map((permission) => ({ code: 'team_permission', permission }));
  return err;
}

/**
 * Why a URL or key can't do all it should as this person, as a clause:
 * "Ravi Kumar, who set this URL up, is no longer on the team". `role` is
 * what they did ("set this URL up", "made this key").
 */
export function describeGap(
  access: PersonAccess,
  missing: readonly TeamPermission[],
  role: string
): string {
  const who = access.name ? `${access.name}, who ${role},` : `The person who ${role}`;
  switch (access.gap) {
    case 'NOT_ON_TEAM':
      return `${who} is no longer on the team`;
    case 'PAUSED':
      return `${who} can't use the company account just now (their seat is suspended or not covered by the plan)`;
    case 'ACCOUNT':
      return `${who} no longer has an active Hire Adda account`;
    default:
      return `${who} doesn't have ${quotedPermissions(missing)}`;
  }
}

const NOTICE_EVERY_S = 7 * 86_400;

/**
 * Tell the company's owner and Integrations members that a URL or key is
 * held back (at most once a week for each one): the event that wasn't sent,
 * or the request that was refused, is when it shows.
 */
export async function noticeHeldBack(args: {
  companyId: string;
  kind: 'WEBHOOK' | 'API_KEY';
  id: string;
  label: string;
  problem: string;
}): Promise<void> {
  try {
    const first = await redis.set(
      `wh:held:${args.kind}:${args.id}`,
      '1',
      'EX',
      NOTICE_EVERY_S,
      'NX'
    );
    if (first !== 'OK') return;
    const { notifyIntegrationHeldBack } = await import('./notify');
    await notifyIntegrationHeldBack(args);
  } catch (err) {
    logger.warn('Held-back integration notice not sent', {
      id: args.id,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** A URL was taken over: the next problem with it is told again at once. */
export async function clearHeldNotice(kind: 'WEBHOOK' | 'API_KEY', id: string): Promise<void> {
  await redis.del(`wh:held:${kind}:${id}`).catch(() => undefined);
}

/**
 * Why a company URL holds this event back now (it sends as someone who
 * can't see it); null to send it. Tells the company the first time.
 */
export async function webhookHoldReason(
  endpoint: { id: string; url: string; userId: string; companyId: string; events: string[] },
  event: string
): Promise<string | null> {
  const access = await personAccess(endpoint.userId, endpoint.companyId);
  const need = eventTeamPermission(event);
  if (access.active && (!need || access.permissions.includes(need))) return null;
  void noticeHeldBack({
    companyId: endpoint.companyId,
    kind: 'WEBHOOK',
    id: endpoint.id,
    label: endpoint.url,
    problem: describeGap(
      access,
      missingForEvents(endpoint.events, access.permissions),
      'set this URL up'
    ),
  });
  return `Not sent: ${describeGap(access, need ? [need] : [], 'set this URL up')}. Someone on the team who can see this event can take the URL over in Settings → Webhooks & API, then send it again.`;
}

// ── Staff (platform) URLs ──────────────────────────────────────────────
//
// A URL with no company is Hire Adda's own. It sends as the admin who last set
// its address or events (its `userId`), and only while they are an active
// admin who still holds the permission its events need (13 Nov 2026):
//   - the WhatsApp events (customers' numbers and messages): `whatsapp.settings.webhooks`,
//     the WhatsApp → Webhooks page's permission. Anyone else who holds it can
//     take the URL over there;
//   - every other event (every company's): `integrations.manage`.
// Before, any admin could keep one through the self-service /webhooks routes
// with no permission at all, and it went on sending after they lost access.

/** The admin permission a staff URL needs to be sent `event`. */
export function staffEventPermission(event: string): string {
  return isWhatsappEvent(event) ? 'whatsapp.settings.webhooks' : 'integrations.manage';
}

/** What `staffEventPermission` asks for, as people read it. */
function staffPermissionText(permission: string): string {
  return permission === 'whatsapp.settings.webhooks'
    ? 'no longer manages WhatsApp webhooks'
    : 'no longer has the "Webhooks and API keys → Switch off and resend" permission';
}

export interface StaffAccess {
  userId: string | null;
  name: string | null;
  /** An active, unsuspended admin or super admin now */
  active: boolean;
  role: string | null;
}

const staffCache = new Map<string, { at: number; value: StaffAccess }>();

/** Whether a staff URL's admin is still an active admin (cached for a minute). */
export async function staffAccess(userId: string | null | undefined): Promise<StaffAccess> {
  if (!userId) return { userId: null, name: null, active: false, role: null };
  const hit = staffCache.get(userId);
  if (hit && Date.now() - hit.at < ACCESS_TTL_MS) return hit.value;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true, role: true, isActive: true, isSuspended: true },
  });
  const value: StaffAccess = {
    userId,
    name: user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || null : null,
    active: Boolean(
      user &&
      user.isActive &&
      !user.isSuspended &&
      (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN')
    ),
    role: user?.role ?? null,
  };
  if (staffCache.size >= MAX_CACHED) staffCache.clear();
  staffCache.set(userId, { at: Date.now(), value });
  return value;
}

/** Whether the staff URL's admin may be sent `event` now; the clause saying why not otherwise. */
async function staffGap(access: StaffAccess, event: string): Promise<string | null> {
  const who = access.name
    ? `${access.name}, who set this URL up,`
    : 'The admin who set this URL up';
  if (!access.active || !access.userId || !access.role) {
    return `${who} is no longer an active admin`;
  }
  const permission = staffEventPermission(event);
  // Cached by the permission service (5 minutes); a lookup that fails holds it back
  const { can } = await import('../permission.service');
  const allowed = await can(access.userId, access.role, permission).catch(() => false);
  return allowed ? null : `${who} ${staffPermissionText(permission)}`;
}

/** Why a staff URL holds this event back now; null to send it. */
export async function staffWebhookHoldReason(
  endpoint: { userId: string },
  event: string
): Promise<string | null> {
  const gap = await staffGap(await staffAccess(endpoint.userId), event);
  if (!gap) return null;
  return isWhatsappEvent(event)
    ? `Not sent: ${gap}. Anyone who manages WhatsApp webhooks can take the URL over on WhatsApp → Webhooks, then send it again.`
    : `Not sent: ${gap}.`;
}

/**
 * For WhatsApp → Webhooks: whom a URL sends as, whether it sends now, and
 * whether the person looking can take it over (everyone there holds the
 * permission, so anyone but its current admin).
 */
export async function staffAccessView(
  endpoint: { userId: string; events: string[] },
  viewerId: string
) {
  const access = await staffAccess(endpoint.userId);
  // Every WhatsApp event needs the same permission, so one answers for all
  const problem = endpoint.events.length ? await staffGap(access, endpoint.events[0]) : null;
  return {
    sendsAs: { id: endpoint.userId, name: access.name },
    ok: problem === null,
    heldBack: problem === null ? [] : [...endpoint.events],
    problem,
    canTakeOver: endpoint.userId !== viewerId,
  };
}
