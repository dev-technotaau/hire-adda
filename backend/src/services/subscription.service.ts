/**
 * Subscription service — Razorpay Subscriptions API.
 *
 *   - Vendor Connect (VENDOR_CONNECT @ ₹499 every 15 days since 22 Nov 2026;
 *     ₹199 a month before) is a true subscription. Its cycle is CUSTOM: a
 *     plan's `validityDays` long (isRecurringPlan, mapPeriodForRazorpay).
 *   - One-time plans get the `autoRenew` toggle handled here too: when ON,
 *     a Razorpay subscription is created on the same plan after the order
 *     completes (Phase 4) and runs from the next cycle.
 *
 *   - We auto-create the Razorpay Plan on first use if `Plan.razorpayPlanId`
 *     is null — keeps deployment friction low (no manual Razorpay dashboard
 *     work required for new subscription plans).
 *
 * Webhook is the source of truth for state transitions; this service only
 * issues the API calls and persists the local mirror.
 */
import { prisma } from '../config/prisma';
import {
  EntitlementStatus,
  PlanBillingCycle,
  PlanStatus,
  SubscriptionStatus,
  SubscriptionRenewalMode,
  type Plan,
  type Subscription,
  type Prisma,
} from '@prisma/client';
import { getRazorpayClient, withRazorpaySpan } from '../config/razorpay';
import { env } from '../config/env';
import { AppError, NotFoundError, ConflictError, BadRequestError } from '../exceptions';
import logger from '../config/logger';
import { assertAccountStays } from '../account-deletion/terms';
import { resolveGstBuyer, withSubscriptionGst } from './gst-buyer';

// =====================================================================
// Helpers
// =====================================================================

/**
 * How long a checkout stays payable. Razorpay needs a subscription before its
 * payment page can open, so starting checkout creates one (CREATED); this is
 * how long its payment link lives if nobody pays.
 */
const CHECKOUT_TTL_MS = 24 * 60 * 60 * 1000;
/** An unpaid checkout is handed out again only while it has this long left. */
const CHECKOUT_REUSE_MARGIN_MS = 15 * 60 * 1000;

/**
 * The subscription `actorId` may act on: their own, or anyone's when an admin
 * acts on a customer's behalf.
 */
async function findActionableSubscription(args: {
  subscriptionId: string;
  actorId: string;
  asAdmin?: boolean;
}): Promise<Subscription> {
  const sub = await prisma.subscription.findFirst({
    where: args.asAdmin
      ? { id: args.subscriptionId }
      : { id: args.subscriptionId, userId: args.actorId },
  });
  if (!sub) throw new NotFoundError('Subscription not found');
  return sub;
}

type RecurringCycle =
  | typeof PlanBillingCycle.MONTHLY
  | typeof PlanBillingCycle.QUARTERLY
  | typeof PlanBillingCycle.HALF_YEARLY
  | typeof PlanBillingCycle.YEARLY
  | typeof PlanBillingCycle.CUSTOM;

/**
 * The shortest custom cycle: Razorpay's daily plans need an interval of at
 * least 7 days.
 */
export const MIN_CUSTOM_CYCLE_DAYS = 7;

/** Map our `PlanBillingCycle` → Razorpay subscription `period`. */
function mapPeriodForRazorpay(plan: Plan & { billingCycle: RecurringCycle }): {
  period: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
} {
  switch (plan.billingCycle) {
    case PlanBillingCycle.MONTHLY:
      return { period: 'monthly', interval: 1 };
    case PlanBillingCycle.QUARTERLY:
      return { period: 'monthly', interval: 3 };
    case PlanBillingCycle.HALF_YEARLY:
      return { period: 'monthly', interval: 6 };
    case PlanBillingCycle.YEARLY:
      return { period: 'yearly', interval: 1 };
    case PlanBillingCycle.CUSTOM:
      // Every `validityDays` days (22 Nov 2026: Vendor Connect, every 15)
      return { period: 'daily', interval: plan.validityDays ?? 30 };
  }
}

const RECURRING_CYCLES: ReadonlySet<PlanBillingCycle> = new Set([
  PlanBillingCycle.MONTHLY,
  PlanBillingCycle.QUARTERLY,
  PlanBillingCycle.HALF_YEARLY,
  PlanBillingCycle.YEARLY,
]);

/**
 * A plan Razorpay bills on a schedule: monthly to yearly, or (22 Nov 2026)
 * CUSTOM with a cycle of `validityDays` days, at least a week. A CUSTOM plan
 * sold by quote (CV Enterprise) has no cycle and isn't one.
 */
export function isRecurringPlan(
  plan: Pick<Plan, 'billingCycle' | 'validityDays' | 'requiresQuote'>
): plan is Plan & { billingCycle: RecurringCycle } {
  if (RECURRING_CYCLES.has(plan.billingCycle)) return true;
  return (
    plan.billingCycle === PlanBillingCycle.CUSTOM &&
    !plan.requiresQuote &&
    (plan.validityDays ?? 0) >= MIN_CUSTOM_CYCLE_DAYS
  );
}

/** Subscription plan_id on Razorpay — auto-create if missing. */
async function ensureRazorpayPlanId(plan: Plan): Promise<string> {
  if (plan.razorpayPlanId) return plan.razorpayPlanId;
  const client = getRazorpayClient();
  if (!client) {
    throw new AppError('Razorpay not configured', 503, 'RAZORPAY_NOT_CONFIGURED');
  }
  if (!isRecurringPlan(plan)) {
    throw new BadRequestError(`Plan ${plan.code} is not a recurring plan`);
  }
  // After narrowing, billingCycle is RecurringCycle.
  const { period, interval } = mapPeriodForRazorpay(plan);
  const created = (await withRazorpaySpan(
    'plans.create',
    async () =>
      client.plans.create({
        period,
        interval,
        item: {
          name: plan.name,
          description: plan.shortDescription ?? plan.name,
          amount: plan.basePricePaise,
          currency: plan.currency,
        },
        notes: { hireAddaPlanCode: plan.code },
      }),
    { plan: plan.code }
  )) as { id: string };
  if (!created?.id) {
    throw new AppError('Razorpay plans.create returned no id', 502, 'RAZORPAY_BAD_RESPONSE');
  }
  await prisma.plan.update({
    where: { id: plan.id },
    data: { razorpayPlanId: created.id },
  });
  logger.info('Razorpay Plan created and persisted', {
    planCode: plan.code,
    razorpayPlanId: created.id,
  });
  return created.id;
}

/**
 * Defensive snapshot of plan fields written into `Subscription.planSnapshot`.
 * Same convention as Order.planSnapshot for upgrades and refunds.
 */
function snapshotPlan(plan: Plan): Prisma.InputJsonValue {
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    slug: plan.slug,
    category: plan.category,
    billingCycle: plan.billingCycle,
    basePricePaise: plan.basePricePaise,
    currency: plan.currency,
    gstRatePercent: plan.gstRatePercent,
    gstInclusive: plan.gstInclusive,
    hsnCode: plan.hsnCode,
    validityDays: plan.validityDays,
    razorpayPlanId: plan.razorpayPlanId,
  } as Prisma.InputJsonValue;
}

// =====================================================================
// Create subscription
// =====================================================================

export interface CreateSubscriptionInput {
  userId: string;
  planCode: string;
  /** Total billing cycles; null or left out: a year's worth (12 monthly, 24 for a 15-day cycle) */
  totalCount?: number | null;
  /** ISO timestamp when the first charge should occur (defaults to now). */
  startAt?: Date | null;
  /** Whether to charge upfront via the hosted page. Default true. */
  customerNotify?: boolean;
  /** Phone / email for Razorpay's notify_info. */
  notifyEmail?: string;
  notifyPhone?: string;
  /** Coupon code (Phase 6 hooks in) */
  couponCode?: string;
  metadata?: Record<string, string | number>;
  /**
   * A saved billing address with the buyer's GSTIN: every cycle's invoice
   * carries it, so the business can claim input tax credit (23 Nov 2026)
   */
  billingAddressId?: string | null;
}

export interface CreatedSubscription {
  subscription: Subscription;
  razorpay: {
    keyId: string;
    subscriptionId: string;
    shortUrl: string | null;
    /** Total amount per cycle (snapshot for client display). */
    amountPerCyclePaise: number;
    currency: string;
  };
  plan: Plan;
}

export async function createSubscription(
  input: CreateSubscriptionInput
): Promise<CreatedSubscription> {
  await assertAccountStays(input.userId, 'buy a plan');
  const plan = await prisma.plan.findUnique({ where: { code: input.planCode } });
  if (!plan) throw new NotFoundError(`Plan ${input.planCode} not found`);
  if (plan.status !== PlanStatus.ACTIVE) {
    throw new BadRequestError(`Plan ${input.planCode} is not active`);
  }
  if (!isRecurringPlan(plan)) {
    throw new BadRequestError(`Plan ${input.planCode} is not a subscription plan`);
  }
  if (plan.requiresQuote) {
    throw new BadRequestError(`Plan ${input.planCode} requires a quote`);
  }

  // No double-active subscriptions on the same plan
  const existing = await prisma.subscription.findFirst({
    where: {
      userId: input.userId,
      planId: plan.id,
      status: {
        in: [
          SubscriptionStatus.ACTIVE,
          SubscriptionStatus.AUTHENTICATED,
          SubscriptionStatus.PAUSED,
          SubscriptionStatus.PENDING_CANCEL,
        ],
      },
    },
  });
  if (existing) {
    throw new ConflictError(`You already have an active subscription on ${plan.code}`);
  }

  // 12 cycles by default (a year of a monthly plan); a custom cycle gets a
  // year's worth too (22 Nov 2026: 24 for Vendor Connect's 15 days), not 12,
  // which would end it after six months
  const defaultCount =
    plan.billingCycle === PlanBillingCycle.CUSTOM && plan.validityDays
      ? Math.max(1, Math.round(365 / plan.validityDays))
      : 12;
  // Null or left out (the controller sends null): the default, as before
  const totalCount = input.totalCount ?? defaultCount;

  // "Get a GST invoice" (23 Nov 2026): checked before Razorpay is asked for
  // anything, and kept on the subscription for its renewal invoices
  const gstBuyer = input.billingAddressId
    ? await resolveGstBuyer(input.userId, input.billingAddressId)
    : null;

  // A checkout on this plan that's still open: send the user back to the same
  // Razorpay page instead of opening a second subscription, since each one is a
  // separately payable link.
  if (!input.startAt) {
    const openCheckout = await prisma.subscription.findFirst({
      where: {
        userId: input.userId,
        planId: plan.id,
        status: SubscriptionStatus.CREATED,
        totalCount,
        razorpaySubscriptionId: { not: null },
        shortUrl: { not: null },
        createdAt: { gt: new Date(Date.now() - CHECKOUT_TTL_MS + CHECKOUT_REUSE_MARGIN_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (openCheckout) {
      // GST details given this time go on the subscription it reuses
      const reused = gstBuyer
        ? await prisma.subscription.update({
            where: { id: openCheckout.id },
            data: { metadata: withSubscriptionGst(openCheckout.metadata, gstBuyer) },
          })
        : openCheckout;
      return {
        subscription: reused,
        razorpay: {
          keyId: env.RAZORPAY_KEY_ID!,
          subscriptionId: openCheckout.razorpaySubscriptionId!,
          shortUrl: openCheckout.shortUrl,
          amountPerCyclePaise: plan.basePricePaise,
          currency: plan.currency,
        },
        plan,
      };
    }
  }

  const client = getRazorpayClient();
  if (!client) {
    throw new AppError('Razorpay not configured', 503, 'RAZORPAY_NOT_CONFIGURED');
  }

  const razorpayPlanId = await ensureRazorpayPlanId(plan);

  const razorpaySub = (await withRazorpaySpan(
    'subscriptions.create',
    async () =>
      client.subscriptions.create({
        plan_id: razorpayPlanId,
        customer_notify: input.customerNotify === false ? 0 : 1,
        total_count: totalCount,
        // The payment link closes if nobody pays in time (see CHECKOUT_TTL_MS).
        ...(input.startAt
          ? { start_at: Math.floor(input.startAt.getTime() / 1000) }
          : { expire_by: Math.floor((Date.now() + CHECKOUT_TTL_MS) / 1000) }),
        notes: {
          userId: input.userId,
          planCode: plan.code,
          ...(input.metadata ?? {}),
        },
        ...(input.notifyEmail || input.notifyPhone
          ? {
              notify_info: {
                ...(input.notifyEmail ? { notify_email: input.notifyEmail } : {}),
                ...(input.notifyPhone ? { notify_phone: input.notifyPhone } : {}),
              },
            }
          : {}),
      }),
    { plan: plan.code }
  )) as unknown as {
    id: string;
    short_url?: string;
    current_start?: number;
    current_end?: number;
    next_charge_at?: number | null;
    total_count?: number;
    paid_count?: number;
    /** Razorpay returns this as a string, not a number. */
    remaining_count?: string | number;
  };

  if (!razorpaySub?.id) {
    throw new AppError(
      'Razorpay subscriptions.create returned no id',
      502,
      'RAZORPAY_BAD_RESPONSE'
    );
  }

  const subscription = await prisma.subscription.create({
    data: {
      userId: input.userId,
      planId: plan.id,
      planSnapshot: snapshotPlan(plan),
      razorpaySubscriptionId: razorpaySub.id,
      status: SubscriptionStatus.CREATED,
      renewalMode: SubscriptionRenewalMode.AUTO_RENEW,
      autoRenew: true,
      cancelAtCycleEnd: false,
      currentStart: razorpaySub.current_start ? new Date(razorpaySub.current_start * 1000) : null,
      currentEnd: razorpaySub.current_end ? new Date(razorpaySub.current_end * 1000) : null,
      nextChargeAt: razorpaySub.next_charge_at ? new Date(razorpaySub.next_charge_at * 1000) : null,
      totalCount: razorpaySub.total_count ?? totalCount,
      paidCount: razorpaySub.paid_count ?? 0,
      remainingCount:
        typeof razorpaySub.remaining_count === 'string'
          ? parseInt(razorpaySub.remaining_count, 10) || (totalCount ?? null)
          : (razorpaySub.remaining_count ?? totalCount ?? null),
      shortUrl: razorpaySub.short_url ?? null,
      metadata: gstBuyer
        ? withSubscriptionGst(input.metadata, gstBuyer)
        : ((input.metadata ?? null) as Prisma.InputJsonValue),
    },
  });

  logger.info('Subscription created', {
    subscriptionId: subscription.id,
    razorpaySubscriptionId: razorpaySub.id,
    plan: plan.code,
    userId: input.userId,
  });

  return {
    subscription,
    razorpay: {
      keyId: env.RAZORPAY_KEY_ID!,
      subscriptionId: razorpaySub.id,
      shortUrl: razorpaySub.short_url ?? null,
      amountPerCyclePaise: plan.basePricePaise,
      currency: plan.currency,
    },
    plan,
  };
}

// =====================================================================
// Lifecycle actions
// =====================================================================

export async function cancelSubscription(args: {
  subscriptionId: string;
  /** The subscriber, or the admin when `asAdmin` is set. */
  userId: string;
  /** An admin acting on a customer's subscription: no ownership check. */
  asAdmin?: boolean;
  cancelImmediately?: boolean;
  reason?: string;
}): Promise<Subscription> {
  const sub = await findActionableSubscription({
    subscriptionId: args.subscriptionId,
    actorId: args.userId,
    asAdmin: args.asAdmin,
  });
  if (
    sub.status === SubscriptionStatus.CANCELLED ||
    sub.status === SubscriptionStatus.COMPLETED ||
    sub.status === SubscriptionStatus.EXPIRED
  ) {
    throw new BadRequestError('Subscription is already terminated');
  }
  // Razorpay can only defer a cancellation to the end of a running cycle; an
  // unpaid checkout or a paused/halted subscription has none.
  const immediate = args.cancelImmediately === true;
  if (!immediate && sub.status !== SubscriptionStatus.ACTIVE) {
    throw new BadRequestError(
      sub.status === SubscriptionStatus.PENDING_CANCEL
        ? 'This subscription is already set to cancel at the end of the cycle'
        : 'Only an active subscription can be cancelled at the end of its cycle; cancel it now instead'
    );
  }

  const client = getRazorpayClient();
  if (!client) {
    throw new AppError('Razorpay not configured', 503, 'RAZORPAY_NOT_CONFIGURED');
  }
  if (!sub.razorpaySubscriptionId) {
    throw new AppError(
      'Subscription has no Razorpay id — cannot cancel',
      500,
      'SUBSCRIPTION_NOT_LINKED'
    );
  }

  const cancelAtRazorpay = () =>
    withRazorpaySpan(
      'subscriptions.cancel',
      // The SDK's flag is cancel-at-cycle-end: false cancels now.
      async () => client.subscriptions.cancel(sub.razorpaySubscriptionId!, !immediate),
      { subscriptionId: sub.razorpaySubscriptionId ?? '', immediate }
    );
  if (sub.status === SubscriptionStatus.CREATED) {
    // An unpaid checkout: closing it here matters more than Razorpay agreeing.
    // If its link is paid anyway, the webhooks bring the subscription back.
    await cancelAtRazorpay().catch((err) =>
      logger.warn('Razorpay did not cancel an unpaid checkout; closing it here anyway', {
        subscriptionId: sub.id,
        err: err instanceof Error ? err.message : err,
      })
    );
  } else {
    await cancelAtRazorpay();
  }

  const updated = await prisma.subscription.update({
    where: { id: sub.id },
    data: immediate
      ? {
          status: SubscriptionStatus.CANCELLED,
          autoRenew: false,
          cancelAtCycleEnd: false,
          cancelledAt: new Date(),
          cancelledBy: args.userId,
          cancelReason: args.reason ?? null,
          endedAt: new Date(),
        }
      : {
          // Soft cancel — runs until current_end, then Razorpay sends subscription.cancelled
          status: SubscriptionStatus.PENDING_CANCEL,
          autoRenew: false,
          cancelAtCycleEnd: true,
          cancelledBy: args.userId,
          cancelReason: args.reason ?? null,
        },
  });

  // Cancelling now ends access now; at cycle end, the current cycle's
  // entitlement simply runs out.
  if (immediate) {
    const { revokeEntitlement } = await import('./entitlement.service');
    const entitlements = await prisma.entitlement.findMany({
      where: { sourceSubscriptionId: sub.id, status: EntitlementStatus.ACTIVE },
      select: { id: true },
    });
    for (const ent of entitlements) {
      await revokeEntitlement({
        entitlementId: ent.id,
        reason: 'Subscription cancelled immediately',
        revokedBy: args.userId,
      });
    }
  }

  // Audit log
  void (async () => {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: 'BILLING_SUBSCRIPTION_CANCELLED',
      entity: 'Subscription',
      entityId: sub.id,
      performedBy: args.userId,
      details: {
        razorpaySubscriptionId: sub.razorpaySubscriptionId,
        immediate,
        reason: args.reason ?? null,
        previousStatus: sub.status,
        ...(args.asAdmin ? { byAdmin: true, subscriberId: sub.userId } : {}),
      },
    });
  })();

  return updated;
}

export async function pauseSubscription(args: {
  subscriptionId: string;
  /** The subscriber, or the admin when `asAdmin` is set. */
  userId: string;
  /** An admin acting on a customer's subscription: no ownership check. */
  asAdmin?: boolean;
  reason?: string;
}): Promise<Subscription> {
  const sub = await findActionableSubscription({
    subscriptionId: args.subscriptionId,
    actorId: args.userId,
    asAdmin: args.asAdmin,
  });
  if (sub.status !== SubscriptionStatus.ACTIVE) {
    throw new BadRequestError('Only active subscriptions can be paused');
  }
  const client = getRazorpayClient();
  if (!client) {
    throw new AppError('Razorpay not configured', 503, 'RAZORPAY_NOT_CONFIGURED');
  }

  await withRazorpaySpan(
    'subscriptions.pause',
    async () => client.subscriptions.pause(sub.razorpaySubscriptionId!, { pause_at: 'now' }),
    { subscriptionId: sub.razorpaySubscriptionId ?? '' }
  );

  return prisma.subscription.update({
    where: { id: sub.id },
    data: {
      status: SubscriptionStatus.PAUSED,
      pausedAt: new Date(),
      pausedBy: args.userId,
      pauseReason: args.reason ?? null,
    },
  });
}

export async function resumeSubscription(args: {
  subscriptionId: string;
  /** The subscriber, or the admin when `asAdmin` is set. */
  userId: string;
  /** An admin acting on a customer's subscription: no ownership check. */
  asAdmin?: boolean;
}): Promise<Subscription> {
  const sub = await findActionableSubscription({
    subscriptionId: args.subscriptionId,
    actorId: args.userId,
    asAdmin: args.asAdmin,
  });
  if (sub.status !== SubscriptionStatus.PAUSED) {
    throw new BadRequestError('Only paused subscriptions can be resumed');
  }
  await assertAccountStays(sub.userId, 'resume this plan');
  const client = getRazorpayClient();
  if (!client) {
    throw new AppError('Razorpay not configured', 503, 'RAZORPAY_NOT_CONFIGURED');
  }

  await withRazorpaySpan(
    'subscriptions.resume',
    async () => client.subscriptions.resume(sub.razorpaySubscriptionId!, { resume_at: 'now' }),
    { subscriptionId: sub.razorpaySubscriptionId ?? '' }
  );

  return prisma.subscription.update({
    where: { id: sub.id },
    data: {
      status: SubscriptionStatus.ACTIVE,
      pausedAt: null,
      pauseReason: null,
    },
  });
}

/**
 * Toggle auto-renew. Works for true subscriptions (Razorpay subscription)
 * and one-time plans (we just flip the boolean flag — Phase 10 cron uses
 * it to decide whether to spin up a follow-up subscription on expiry).
 */
export async function toggleAutoRenew(args: {
  subscriptionId: string;
  userId: string;
  autoRenew: boolean;
  reason?: string;
}): Promise<Subscription> {
  const sub = await prisma.subscription.findFirst({
    where: { id: args.subscriptionId, userId: args.userId },
  });
  if (!sub) throw new NotFoundError('Subscription not found');
  if (args.autoRenew) await assertAccountStays(args.userId, 'turn auto-renew on');

  // If turning auto-renew OFF on an active Razorpay subscription, treat as soft-cancel.
  if (
    !args.autoRenew &&
    sub.razorpaySubscriptionId &&
    (sub.status === SubscriptionStatus.ACTIVE || sub.status === SubscriptionStatus.AUTHENTICATED)
  ) {
    return cancelSubscription({
      subscriptionId: sub.id,
      userId: args.userId,
      reason: args.reason ?? 'Auto-renew disabled',
      cancelImmediately: false,
    });
  }

  return prisma.subscription.update({
    where: { id: sub.id },
    data: {
      autoRenew: args.autoRenew,
      renewalMode: args.autoRenew
        ? SubscriptionRenewalMode.AUTO_RENEW
        : SubscriptionRenewalMode.MANUAL,
      cancelAtCycleEnd: !args.autoRenew && !!sub.razorpaySubscriptionId,
      cancelReason: args.autoRenew ? null : (args.reason ?? null),
    },
  });
}

// =====================================================================
// Unpaid checkouts
// =====================================================================

/**
 * Close checkouts nobody paid within CHECKOUT_TTL_MS: they move to EXPIRED and
 * leave the customer's subscription list. Checkouts carry Razorpay's
 * `expire_by`, so their link has usually closed already; older ones never
 * expire there, so they're cancelled. Each one is checked with Razorpay
 * first, because a checkout paid there whose webhook never reached us must
 * not be closed. Runs hourly from the scheduler.
 */
export async function expireAbandonedCheckouts(now = new Date()): Promise<{ expired: number }> {
  const stale = await prisma.subscription.findMany({
    where: {
      status: SubscriptionStatus.CREATED,
      createdAt: { lt: new Date(now.getTime() - CHECKOUT_TTL_MS) },
    },
    orderBy: { createdAt: 'asc' },
    take: 100,
  });
  if (stale.length === 0) return { expired: 0 };

  const client = getRazorpayClient();
  let expired = 0;
  const closedNow: Array<{ id: string; userId: string | null; razorpayStatus: string | null }> = [];
  for (const sub of stale) {
    let razorpayStatus: string | null = null;
    if (client && sub.razorpaySubscriptionId) {
      try {
        const remote = (await withRazorpaySpan(
          'subscriptions.fetch',
          async () => client.subscriptions.fetch(sub.razorpaySubscriptionId!),
          { subscriptionId: sub.razorpaySubscriptionId ?? '' }
        )) as { status?: string };
        razorpayStatus = remote.status ?? null;
      } catch (err) {
        logger.warn('Unpaid checkout sweep: Razorpay lookup failed, will retry next run', {
          subscriptionId: sub.id,
          err: err instanceof Error ? err.message : err,
        });
        continue;
      }
      if (razorpayStatus && !['created', 'expired', 'cancelled'].includes(razorpayStatus)) {
        logger.error('Unpaid checkout sweep: paid at Razorpay but never confirmed here', {
          subscriptionId: sub.id,
          razorpaySubscriptionId: sub.razorpaySubscriptionId,
          razorpayStatus,
        });
        continue;
      }
    }

    // Guarded on CREATED so a webhook that lands mid-sweep wins.
    const closed = await prisma.subscription.updateMany({
      where: { id: sub.id, status: SubscriptionStatus.CREATED },
      data: { status: SubscriptionStatus.EXPIRED, autoRenew: false, endedAt: now },
    });
    if (closed.count === 0) continue;
    expired += 1;
    closedNow.push({ id: sub.id, userId: sub.userId, razorpayStatus });

    if (client && razorpayStatus === 'created') {
      try {
        await withRazorpaySpan(
          'subscriptions.cancel',
          async () => client.subscriptions.cancel(sub.razorpaySubscriptionId!, false),
          { subscriptionId: sub.razorpaySubscriptionId ?? '', immediate: true }
        );
      } catch (err) {
        logger.warn('Unpaid checkout sweep: Razorpay did not cancel the payment link', {
          subscriptionId: sub.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  }

  if (expired > 0) logger.info(`Closed ${expired} unpaid subscription checkout(s)`);
  if (closedNow.length > 0) {
    const { recordSystemChanges, changed } = await import('../audit/system-changes');
    await recordSystemChanges(
      'BILLING_SUBSCRIPTION_CHECKOUT_EXPIRED',
      'Subscription',
      closedNow.map((c) => ({
        entityId: c.id,
        subjectId: c.userId,
        changes: changed('status', SubscriptionStatus.CREATED, SubscriptionStatus.EXPIRED),
        details: { razorpayStatus: c.razorpayStatus },
      })),
      'Its checkout was never paid'
    );
  }
  return { expired };
}

// =====================================================================
// Read APIs
// =====================================================================

export async function listSubscriptionsForUser(userId: string): Promise<Subscription[]> {
  return prisma.subscription.findMany({
    where: {
      userId,
      // A checkout that was never paid and is now closed was never a
      // subscription the customer had.
      NOT: {
        status: { in: [SubscriptionStatus.EXPIRED, SubscriptionStatus.CANCELLED] },
        paidCount: 0,
        currentStart: null,
      },
    },
    orderBy: { createdAt: 'desc' },
    include: {
      plan: {
        select: {
          code: true,
          name: true,
          slug: true,
          category: true,
          basePricePaise: true,
          currency: true,
        },
      },
    },
  });
}

export async function getSubscriptionForUser(
  subscriptionId: string,
  userId: string
): Promise<Subscription> {
  const sub = await prisma.subscription.findFirst({
    where: { id: subscriptionId, userId },
    include: {
      plan: true,
      payments: { orderBy: { createdAt: 'desc' }, take: 20 },
      events: { orderBy: { happenedAt: 'desc' }, take: 20 },
      mandate: true,
    },
  });
  if (!sub) throw new NotFoundError('Subscription not found');
  return sub;
}
