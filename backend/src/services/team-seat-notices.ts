import { EntitlementStatus, PlanCategory, TeamMemberStatus, TeamRole } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { effectivePermissions } from '../config/team-permissions';
import {
  MULTI_SEAT_FEATURE,
  membersCoveredBy,
  teamSeatAllowance,
  type SeatEntitlement,
  type TeamSeatAllowance,
} from './employer-context.service';
import { appUrl, displayName, sendTeamEmail, teamManagers, tellTeamUser } from './team-notify';

/**
 * Telling a team when its plan's seats change (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A member works while the company's plan covers their seat
 * (employer-context.service teamSeatAllowance). When the plan with team
 * seats ends, is cancelled or is replaced by one with fewer seats, the
 * members past the new limit can't work in the company until a plan covers
 * them again. That used to happen without a word to anyone. Now:
 *   - 7 days and 1 day before a plan with team seats ends, the owner and the
 *     members who look after billing hear who would lose access
 *     (`warnBeforeSeatsEnd`, from the hourly expiry sweep);
 *   - when it ends or shrinks, each member who lost access hears that it is
 *     paused and why, and the owner and billing members hear who
 *     (`announceSeatChange`, from the expiry sweep, revokes and grants);
 *   - when a plan covers them again, each of them hears their access is back.
 * Nothing about the seats is stored: before and after are worked out from
 * the plans that changed. Never throws.
 */

interface Member {
  seatId: string;
  userId: string;
  email: string;
  name: string;
  firstName: string | null;
  /** Looks after the company's billing: can renew the plan */
  canRenew: boolean;
}

type ChangedPlan = SeatEntitlement & { id: string; planName: string; planCategory: string };

const DAY_MS = 86_400_000;

const hasTeamSeats = (e: SeatEntitlement) =>
  e.features.some((f) => f.key === MULTI_SEAT_FEATURE && f.included);

const sameAllowance = (a: TeamSeatAllowance, b: TeamSeatAllowance) =>
  a.multiSeat === b.multiSeat && a.limit === b.limit;

const isCovered = (covered: Set<string> | 'ALL', seatId: string) =>
  covered === 'ALL' || covered.has(seatId);

/** Where the plan is renewed: a new quote for CV Enterprise, else the plans page. */
const renewUrl = (planCategory: string | null | undefined) =>
  appUrl(
    planCategory === PlanCategory.EMPLOYER_CV_ENTERPRISE_CUSTOM
      ? '/billing/quote'
      : '/billing/plans'
  );

async function changedPlans(ids: readonly string[]): Promise<ChangedPlan[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.entitlement.findMany({
    where: { id: { in: [...ids] } },
    select: {
      id: true,
      plan: {
        select: {
          name: true,
          category: true,
          features: { select: { key: true, included: true } },
        },
      },
      resources: { select: { unit: true, allocated: true, carriedForward: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    planName: r.plan.name,
    planCategory: r.plan.category,
    features: r.plan.features,
    resources: r.resources.map((x) => ({
      unit: x.unit,
      totalAllocated: x.allocated + x.carriedForward,
    })),
  }));
}

/** The company's working members (active seats, active accounts), not its owner. */
async function teamMembers(companyId: string, ownerUserId: string): Promise<Member[]> {
  const seats = await prisma.employerTeamMember.findMany({
    where: { companyId, status: TeamMemberStatus.ACTIVE, userId: { not: null } },
    select: {
      id: true,
      userId: true,
      role: true,
      permissionGrants: true,
      permissionRevokes: true,
      user: { select: { email: true, firstName: true, lastName: true, isActive: true } },
    },
  });
  const out: Member[] = [];
  for (const s of seats) {
    if (!s.userId || s.userId === ownerUserId || !s.user?.isActive) continue;
    const role = s.role === TeamRole.OWNER ? TeamRole.ADMIN : s.role;
    out.push({
      seatId: s.id,
      userId: s.userId,
      email: s.user.email,
      name: displayName(s.user),
      firstName: s.user.firstName,
      canRenew: effectivePermissions({ ...s, role }).includes('billing.manage'),
    });
  }
  return out;
}

async function tellLost(
  company: { id: string; companyName: string },
  lost: Member[],
  plan: { name: string; category: string } | null
): Promise<void> {
  const { teamAccessPausedEmail, teamSeatsEndedEmail } = await import('../templates/email/team');
  const url = renewUrl(plan?.category);
  for (const m of lost) {
    await tellTeamUser({
      userId: m.userId,
      title: `Your access to ${company.companyName} is paused`,
      message: `${company.companyName}'s plan no longer covers your seat (its plan with team seats ended or has fewer seats). Your seat and role are kept; your access comes back when the plan covers it again.`,
      link: m.canRenew ? '/billing/plans' : '/employer',
      type: 'WARNING',
      metadata: { companyId: company.id, reason: 'TEAM_SEAT_PAUSED' },
      push: true,
    });
    await sendTeamEmail(
      m.email,
      teamAccessPausedEmail({
        name: m.firstName ?? m.name,
        companyName: company.companyName,
        canRenew: m.canRenew,
        renewUrl: url,
      })
    );
  }
  // The owner and members who look after billing (and can still work there)
  const names = lost.map((m) => m.name);
  for (const person of await teamManagers(company.id, 'billing.manage')) {
    await tellTeamUser({
      userId: person.id,
      title: `${lost.length === 1 ? '1 member' : `${lost.length} members`} of your team lost access`,
      message: `${plan?.name ?? 'The plan with team seats'} no longer covers their seats: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}. Renew it to give them their access back.`,
      link: '/employer/team',
      type: 'WARNING',
      metadata: { companyId: company.id, reason: 'TEAM_SEATS_ENDED' },
      push: true,
    });
    await sendTeamEmail(
      person.email,
      teamSeatsEndedEmail({
        name: person.firstName ?? displayName(person),
        companyName: company.companyName,
        planName: plan?.name ?? 'The plan with team seats',
        members: names,
        renewUrl: url,
      })
    );
  }
}

async function tellBack(company: { id: string; companyName: string }, back: Member[]) {
  const { teamAccessRestoredEmail } = await import('../templates/email/team');
  for (const m of back) {
    await tellTeamUser({
      userId: m.userId,
      title: `Your access to ${company.companyName} is back`,
      message: `${company.companyName}'s plan covers your seat again: you can work in its jobs, applicants and plan.`,
      link: '/employer',
      type: 'SUCCESS',
      metadata: { companyId: company.id, reason: 'TEAM_SEAT_RESTORED' },
      push: true,
    });
    await sendTeamEmail(
      m.email,
      teamAccessRestoredEmail({
        name: m.firstName ?? m.name,
        companyName: company.companyName,
        dashboardUrl: appUrl('/employer'),
      })
    );
  }
}

/**
 * Plans changed for a company's owner: `endedIds` stopped (expired,
 * cancelled, replaced), `grantedIds` started. When one of them has team
 * seats, tell the members whose seat stopped or started being covered.
 */
export async function announceSeatChange(
  ownerUserId: string,
  change: { endedIds?: readonly string[]; grantedIds?: readonly string[] }
): Promise<void> {
  try {
    const grantedIds = new Set(change.grantedIds ?? []);
    const [ended, granted] = await Promise.all([
      changedPlans(change.endedIds ?? []),
      changedPlans([...grantedIds]),
    ]);
    // Only a plan with team seats changes who works
    if (![...ended, ...granted].some(hasTeamSeats)) return;
    const company = await prisma.companyProfile.findUnique({
      where: { userId: ownerUserId },
      select: { id: true, companyName: true },
    });
    if (!company) return;
    const { getActiveEntitlementsForUser } = await import('./entitlement.service');
    const current = await getActiveEntitlementsForUser(ownerUserId, { skipCache: true });
    const after = teamSeatAllowance(current.entitlements);
    const before = teamSeatAllowance([
      ...current.entitlements.filter((e) => !grantedIds.has(e.id)),
      ...ended,
    ]);
    if (sameAllowance(before, after)) return;
    const members = await teamMembers(company.id, ownerUserId);
    if (members.length === 0) return;
    const [was, now] = await Promise.all([
      membersCoveredBy(company.id, ownerUserId, before),
      membersCoveredBy(company.id, ownerUserId, after),
    ]);
    const lost = members.filter((m) => isCovered(was, m.seatId) && !isCovered(now, m.seatId));
    const back = members.filter((m) => !isCovered(was, m.seatId) && isCovered(now, m.seatId));
    const endedPlan = ended.find(hasTeamSeats) ?? null;
    if (lost.length > 0) {
      await tellLost(
        company,
        lost,
        endedPlan ? { name: endedPlan.planName, category: endedPlan.planCategory } : null
      );
    }
    if (back.length > 0) await tellBack(company, back);
    if (lost.length > 0 || back.length > 0) {
      logger.info('Team seats changed with the plan', {
        companyId: company.id,
        lost: lost.length,
        back: back.length,
      });
    }
  } catch (err) {
    logger.warn('Team seat change not announced', {
      ownerUserId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * The warning before a plan with team seats ends (7 days, then 1 day
 * ahead): who would lose access when it does, counting the plans that run
 * on past it (a renewal already bought). Once per plan and window.
 */
export async function warnBeforeSeatsEnd(now = new Date()): Promise<number> {
  let warned = 0;
  try {
    const ending = await prisma.entitlement.findMany({
      where: {
        status: EntitlementStatus.ACTIVE,
        validUntil: { gt: now, lte: new Date(now.getTime() + 7 * DAY_MS) },
        plan: { features: { some: { key: MULTI_SEAT_FEATURE, included: true } } },
      },
      select: {
        id: true,
        userId: true,
        validUntil: true,
        plan: { select: { name: true, category: true } },
      },
      orderBy: { validUntil: 'asc' },
      take: 500,
    });
    const { getActiveEntitlementsForUser } = await import('./entitlement.service');
    const { teamSeatsEndingEmail } = await import('../templates/email/team');
    for (const ent of ending) {
      try {
        const window = ent.validUntil.getTime() - now.getTime() <= DAY_MS ? 1 : 7;
        const first = await redis
          .set(`team:seats-ending:${ent.id}:${window}`, '1', 'EX', 9 * 86_400, 'NX')
          .catch(() => null);
        if (first !== 'OK') continue;
        const company = await prisma.companyProfile.findUnique({
          where: { userId: ent.userId },
          select: { id: true, companyName: true },
        });
        if (!company) continue;
        const current = await getActiveEntitlementsForUser(ent.userId, { skipCache: true });
        const today = teamSeatAllowance(current.entitlements);
        const later = teamSeatAllowance(
          current.entitlements.filter((e) => new Date(e.validUntil) > ent.validUntil)
        );
        if (sameAllowance(today, later)) continue;
        const members = await teamMembers(company.id, ent.userId);
        if (members.length === 0) continue;
        const [was, will] = await Promise.all([
          membersCoveredBy(company.id, ent.userId, today),
          membersCoveredBy(company.id, ent.userId, later),
        ]);
        const losing = members.filter(
          (m) => isCovered(was, m.seatId) && !isCovered(will, m.seatId)
        );
        if (losing.length === 0) continue;
        const names = losing.map((m) => m.name);
        const url = renewUrl(ent.plan.category);
        for (const person of await teamManagers(company.id, 'billing.manage')) {
          await tellTeamUser({
            userId: person.id,
            title: `Your team seats end on ${ent.validUntil.toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'long',
              timeZone: 'Asia/Kolkata',
            })}`,
            message: `When ${ent.plan.name} ends, ${losing.length === 1 ? '1 member' : `${losing.length} members`} of your team lose access until it's renewed. Renew before then to keep them working.`,
            link: '/billing/plans',
            type: 'WARNING',
            metadata: { companyId: company.id, entitlementId: ent.id, reason: 'TEAM_SEATS_ENDING' },
            push: true,
          });
          await sendTeamEmail(
            person.email,
            teamSeatsEndingEmail({
              name: person.firstName ?? displayName(person),
              companyName: company.companyName,
              planName: ent.plan.name,
              endsAt: ent.validUntil,
              members: names,
              renewUrl: url,
            })
          );
        }
        warned += 1;
      } catch (err) {
        logger.warn('Team seats ending warning not sent', {
          entitlementId: ent.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  } catch (err) {
    logger.warn('Team seats ending sweep failed', {
      err: err instanceof Error ? err.message : err,
    });
  }
  return warned;
}
