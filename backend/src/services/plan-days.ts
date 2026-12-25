import { EntitlementStatus, PlanCategory, type Entitlement, type Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';

/**
 * Candidate Premium is time (23 Dec 2026): bought again while it runs, the new
 * days start when the running ones end, so none are lost; its credits can be
 * used at once. Before, both ran side by side and the days they shared were
 * paid for twice. The new one notes which it follows and for how many days
 * (`Entitlement.metadata`), so a refund of the first can take its days back.
 *
 * The employer plans stay as they were: bought again, they add credits for
 * their own period.
 */

const DAY_MS = 86_400_000;
const ADDS_UP: ReadonlySet<PlanCategory> = new Set([PlanCategory.CANDIDATE_PREMIUM]);

interface Behind {
  follows?: string;
  days?: number;
}
const behindOf = (ent: { metadata: unknown }): Behind => (ent.metadata as Behind | null) ?? {};

/** A held plan that runs on after its own end: the same plan was bought again and ends later. */
export function runsOn(
  ent: { planId: string; planCategory: string; validUntil: string },
  held: ReadonlyArray<{ planId: string; validUntil: string }>
): boolean {
  if (!ADDS_UP.has(ent.planCategory as PlanCategory)) return false;
  const ends = Date.parse(ent.validUntil);
  return held.some((o) => o.planId === ent.planId && Date.parse(o.validUntil) > ends);
}

/** The plan of the same kind that the days bought at `from` start after; null when they start now. */
export async function planToFollow(
  buyer: { userId: string; planId: string; category: PlanCategory; orderId: string },
  from: Date
): Promise<{ id: string; validUntil: Date } | null> {
  if (!ADDS_UP.has(buyer.category)) return null;
  return prisma.entitlement.findFirst({
    where: {
      userId: buyer.userId,
      planId: buyer.planId,
      status: EntitlementStatus.ACTIVE,
      validUntil: { gt: from },
      OR: [{ sourceOrderId: null }, { sourceOrderId: { not: buyer.orderId } }],
    },
    orderBy: { validUntil: 'desc' },
    select: { id: true, validUntil: true },
  });
}

/**
 * A plan was taken back (a refund): what waited behind it starts at its own
 * purchase, or after the plan before that one, and so on down the line. Else
 * buying one month, then three, and returning the one would keep its days.
 */
export async function takeBackDays(gone: Entitlement): Promise<void> {
  const { follows } = behindOf(gone);
  const before = follows
    ? await prisma.entitlement.findFirst({
        where: { id: follows, status: EntitlementStatus.ACTIVE },
        select: { id: true, validUntil: true },
      })
    : null;
  await settle(gone, gone.id, before);
}

async function settle(
  owner: Pick<Entitlement, 'userId' | 'planId'>,
  goneId: string,
  before: { id: string; validUntil: Date } | null
): Promise<void> {
  const waiting = await prisma.entitlement.findMany({
    where: {
      userId: owner.userId,
      planId: owner.planId,
      status: EntitlementStatus.ACTIVE,
      metadata: { path: ['follows'], equals: goneId },
    },
  });
  for (const ent of waiting) {
    const { follows: _follows, ...rest } = behindOf(ent);
    if (!(Number(rest.days) > 0)) continue;
    const startsAt = Math.max(ent.validFrom.getTime(), before?.validUntil.getTime() ?? 0);
    const validUntil = new Date(startsAt + Number(rest.days) * DAY_MS);
    await prisma.entitlement.update({
      where: { id: ent.id },
      data: {
        validUntil,
        metadata: { ...rest, ...(before ? { follows: before.id } : {}) } as Prisma.InputJsonValue,
      },
    });
    await settle(owner, ent.id, { id: ent.id, validUntil });
  }
}
