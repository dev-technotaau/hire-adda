import {
  BillingNotificationKind,
  EntitlementStatus,
  PlanCategory,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';

/**
 * One-time plans ending, and ended (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Subscriptions and one-time plans set to renew by themselves had renewal
 * reminders (jobs/billing-reminder.worker.ts). A one-time plan that doesn't
 * renew (CV Lite, CV Pro, an Enterprise offer, a paid job post plan,
 * Candidate Premium, or a paid or custom plan staff granted) ran out with
 * nothing said. Now:
 *   - reminders before it ends (`remindOneTimePlansEnding`, from the daily
 *     09:00 IST billing reminder run): 7 days ahead for a plan of 14 days or
 *     more, 3 days ahead for one of 6 or more, 1 day ahead for one of 2 or
 *     more, so a short plan isn't reminded the day it is bought. Each is
 *     sent once (BillingNotification), with the days actually left;
 *   - a notice when it ends (`announcePlansEnded`, from the hourly expiry
 *     sweep).
 * Nothing is sent when the plan was already bought again (another of it
 * runs on past this one; any Enterprise plan counts for an Enterprise
 * plan), nor when a scheduled switch to another plan matured (that sends
 * its own "complete your switch" notice). Free plans and Assisted Hiring (a
 * service with its own updates) get neither. A company's plan goes to its
 * owner and the members who look after billing (team-notify teamManagers).
 * Never throws.
 */

const DAY_MS = 86_400_000;

/** The plans these notices are about: paid or custom, not Assisted Hiring. */
const NOTICE_PLAN: Prisma.PlanWhereInput = {
  category: { not: PlanCategory.EMPLOYER_ASSISTED_HIRING },
  OR: [{ basePricePaise: { gt: 0 } }, { isCustom: true }],
};

/** One-time plans that don't renew by themselves. */
const ONE_TIME_ENTITLEMENT: Prisma.EntitlementWhereInput = {
  autoRenew: false,
  sourceSubscriptionId: null,
  plan: NOTICE_PLAN,
};

/** The reminder by days left, and the shortest plan it is sent for. */
const REMINDERS: Array<{ upTo: number; kind: BillingNotificationKind; minPlanDays: number }> = [
  { upTo: 1, kind: BillingNotificationKind.REMINDER_1, minPlanDays: 2 },
  { upTo: 3, kind: BillingNotificationKind.REMINDER_3, minPlanDays: 6 },
  { upTo: 7, kind: BillingNotificationKind.REMINDER_7, minPlanDays: 14 },
];

interface EndingPlan {
  id: string;
  userId: string;
  planId: string;
  validUntil: Date;
  plan: { name: string; code: string; category: PlanCategory };
}

const ENDING_SELECT = {
  id: true,
  userId: true,
  planId: true,
  validUntil: true,
  plan: { select: { name: true, code: true, category: true } },
} satisfies Prisma.EntitlementSelect;

/** Where to renew: a new quote for an Enterprise plan, else the plan's page (Buy again). */
export function renewPath(plan: { code: string; category: PlanCategory }): string {
  if (plan.category === PlanCategory.EMPLOYER_CV_ENTERPRISE_CUSTOM) return '/billing/quote';
  return `/billing/plans/${plan.category.toLowerCase()}/${encodeURIComponent(plan.code)}`;
}

/** Whether a plan was already bought again: another of it, active, runs on past `after`. */
async function boughtAgain(ent: EndingPlan, after: Date): Promise<boolean> {
  const n = await prisma.entitlement.count({
    where: {
      userId: ent.userId,
      id: { not: ent.id },
      status: EntitlementStatus.ACTIVE,
      validUntil: { gt: after },
      ...(ent.plan.category === PlanCategory.EMPLOYER_CV_ENTERPRISE_CUSTOM
        ? { plan: { category: PlanCategory.EMPLOYER_CV_ENTERPRISE_CUSTOM } }
        : { planId: ent.planId }),
    },
  });
  return n > 0;
}

/**
 * Who hears about a plan: its holder; for a company's plan, its owner and
 * the members who look after billing and can work there now.
 */
async function recipientsOf(userId: string): Promise<string[]> {
  const company = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!company) return [userId];
  const { teamManagers } = await import('./team-notify');
  return (await teamManagers(company.id, 'billing.manage')).map((p) => p.id);
}

const daysWord = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

const shortDate = (d: Date) =>
  d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

/** The 7/3/1-day reminders for one-time plans ending within a week. Returns how many were sent. */
export async function remindOneTimePlansEnding(now = new Date()): Promise<number> {
  let sent = 0;
  try {
    const ending: Array<EndingPlan & { validFrom: Date }> = await prisma.entitlement.findMany({
      where: {
        ...ONE_TIME_ENTITLEMENT,
        status: EntitlementStatus.ACTIVE,
        // Up to 7½ days: "7 days" when rounded
        validUntil: { gt: now, lte: new Date(now.getTime() + 7.5 * DAY_MS) },
      },
      select: { ...ENDING_SELECT, validFrom: true },
      orderBy: { validUntil: 'asc' },
      take: 1000,
    });
    if (ending.length === 0) return 0;
    const { sendBillingNotification } = await import('./billing-notification.service');
    for (const ent of ending) {
      try {
        const daysLeft = Math.max(
          1,
          Math.round((ent.validUntil.getTime() - now.getTime()) / DAY_MS)
        );
        const reminder = REMINDERS.find((r) => daysLeft <= r.upTo);
        if (!reminder) continue;
        const planDays = (ent.validUntil.getTime() - ent.validFrom.getTime()) / DAY_MS;
        if (planDays < reminder.minPlanDays) continue;
        if (await boughtAgain(ent, ent.validUntil)) continue;
        for (const userId of await recipientsOf(ent.userId)) {
          const res = await sendBillingNotification({
            userId,
            kind: reminder.kind,
            refType: 'ENTITLEMENT',
            refId: ent.id,
            title: `Your ${ent.plan.name} plan ends in ${daysWord(daysLeft)}`,
            message: `It ends on ${shortDate(ent.validUntil)} and doesn't renew by itself. Buy it again before then to keep using it without a break.`,
            link: renewPath(ent.plan),
            metadata: {
              entitlementId: ent.id,
              planName: ent.plan.name,
              planCode: ent.plan.code,
              validUntil: ent.validUntil.toISOString(),
              daysLeft,
              oneTime: true,
            },
          });
          if (res.sent) sent += 1;
        }
      } catch (err) {
        logger.warn('One-time plan reminder not sent', {
          entitlementId: ent.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  } catch (err) {
    logger.error('One-time plan reminders failed', {
      err: err instanceof Error ? err.message : err,
    });
  }
  return sent;
}

/**
 * The notice that a one-time plan ended (the expiry sweep, with the plans it
 * just expired). `skip`: plans whose scheduled switch matured.
 */
export async function announcePlansEnded(
  entitlementIds: readonly string[],
  opts: { skip?: ReadonlySet<string>; now?: Date } = {}
): Promise<number> {
  let sent = 0;
  try {
    const ids = entitlementIds.filter((id) => !opts.skip?.has(id));
    if (ids.length === 0) return 0;
    const now = opts.now ?? new Date();
    const ended: EndingPlan[] = await prisma.entitlement.findMany({
      where: { ...ONE_TIME_ENTITLEMENT, id: { in: ids } },
      select: ENDING_SELECT,
    });
    if (ended.length === 0) return 0;
    const { sendBillingNotification } = await import('./billing-notification.service');
    for (const ent of ended) {
      try {
        if (await boughtAgain(ent, now)) continue;
        for (const userId of await recipientsOf(ent.userId)) {
          const res = await sendBillingNotification({
            userId,
            kind: BillingNotificationKind.PLAN_EXPIRED,
            refType: 'ENTITLEMENT',
            refId: ent.id,
            title: `Your ${ent.plan.name} plan has ended`,
            message:
              'Its features and any credits left on it are no longer available. Buy it again to carry on.',
            link: renewPath(ent.plan),
            metadata: {
              entitlementId: ent.id,
              planName: ent.plan.name,
              planCode: ent.plan.code,
              validUntil: ent.validUntil.toISOString(),
              oneTime: true,
            },
          });
          if (res.sent) sent += 1;
        }
      } catch (err) {
        logger.warn('Plan ended notice not sent', {
          entitlementId: ent.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  } catch (err) {
    logger.error('Plan ended notices failed', {
      err: err instanceof Error ? err.message : err,
    });
  }
  return sent;
}
