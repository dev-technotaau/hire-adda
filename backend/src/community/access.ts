import type { Request } from 'express';
import type { CommunityPost } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { permissionDenied } from '../middleware/require-permission';
import { getEffectivePermissions, resolve } from '../services/permission.service';

/**
 * Who may do what (docs/community-feed/PLAN.md 6.10).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Routes check a permission first, as everywhere in the panel. What depends
 * on the post itself (whose it is, whether it's live) is checked again here,
 * by the code that changes it and while it's locked. So a post that changes
 * hands or goes live in between, or one of many in a bulk action, is judged
 * as it is at that moment.
 */

export const COMMUNITY_KEYS = [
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
  'community.settings.edit',
] as const;

export type CommunityKey = (typeof COMMUNITY_KEYS)[number];

/** A staff member doing something, and what they may do. */
export interface Actor {
  id: string;
  role: string;
  can(key: CommunityKey): boolean;
}

/** The staff member a request is from. Their permissions are read once. */
export async function actorOf(req: Request): Promise<Actor> {
  if (!req.user) throw new AppError('Not authorized. Please log in.', 401);
  const { id, role } = req.user;
  const effective = req.adminPermissions ?? (await getEffectivePermissions(id, role));
  req.adminPermissions = effective;
  return {
    id,
    role,
    can: (key) => role === 'SUPER_ADMIN' || (role === 'ADMIN' && resolve(effective.grants, key)),
  };
}

/**
 * Someone a background job works for (a Bulk Post batch, a due post), with
 * what they may do now. Null when they've left or been stopped.
 */
export async function actorById(userId: string | null): Promise<Actor | null> {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true, isSuspended: true },
  });
  if (!user || !user.isActive || user.isSuspended) return null;
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') return null;
  const { grants } = await getEffectivePermissions(user.id, user.role);
  return {
    id: user.id,
    role: user.role,
    can: (key) => user.role === 'SUPER_ADMIN' || resolve(grants, key),
  };
}

/** Refuse, as the routes do, without this permission. */
export function assertMay(actor: Actor, key: CommunityKey): void {
  if (!actor.can(key)) throw permissionDenied([key]);
}

/** Their own posts with `create`; anyone's with `edit`. */
export const mayEdit = (actor: Actor, post: Pick<CommunityPost, 'createdById'>): boolean =>
  actor.can('community.posts.edit') ||
  (post.createdById === actor.id && actor.can('community.posts.create'));

export function assertMayEdit(actor: Actor, post: Pick<CommunityPost, 'createdById'>): void {
  if (!mayEdit(actor, post)) throw permissionDenied(['community.posts.edit']);
}

/** Every post with `view`; without it, only the ones they may change (their own drafts). */
export function assertMaySee(actor: Actor, post: Pick<CommunityPost, 'createdById'>): void {
  if (!actor.can('community.posts.view') && !mayEdit(actor, post)) {
    throw permissionDenied(['community.posts.view']);
  }
}

/** Changing a live or scheduled post changes what goes out, so it needs `publish` too. */
export function assertMayUpdate(
  actor: Actor,
  post: Pick<CommunityPost, 'createdById' | 'status'>
): void {
  assertMayEdit(actor, post);
  if (post.status === 'PUBLISHED' || post.status === 'SCHEDULED') {
    assertMay(actor, 'community.posts.publish');
  }
}
