import { Prisma } from '@prisma/client';
import { AppError } from '../middleware/error';

/**
 * Which posts visitors can see: published, with an address and a place in
 * the feed, and not hidden after reports. Written twice, for the two ways
 * the database is asked (__tests__/feed.test.ts checks they say the same).
 */

export const visibleWhere = {
  status: 'PUBLISHED',
  slug: { not: null },
  feedAt: { not: null },
  hiddenByReportsAt: null,
} as const satisfies Prisma.CommunityPostWhereInput;

/** The same, in SQL, for a post `p` */
export const VISIBLE = Prisma.sql`p."status" = 'PUBLISHED' AND p."slug" IS NOT NULL
  AND p."feedAt" IS NOT NULL AND p."hiddenByReportsAt" IS NULL`;

/** Not closed, by staff or by its end date (`isClosed` in fresh.ts, in SQL) */
export const openAt = (now: Date): Prisma.Sql =>
  Prisma.sql`(p."closedAt" IS NULL AND (p."endsAt" IS NULL OR p."endsAt" > ${now}))`;

/** Nothing here says whether it ever existed: deleted, archived and hidden posts look the same. */
export const noSuchPost = (): AppError =>
  new AppError('This post is no longer available.', 404, 'COMMUNITY_POST_NOT_FOUND');

/** Something Settings has switched off: refused, not just hidden */
export const switchedOff = (message: string): AppError =>
  new AppError(message, 409, 'COMMUNITY_SWITCHED_OFF');
