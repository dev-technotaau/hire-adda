import { GstInvoiceRequestStatus, type Prisma, SubscriptionStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import type { KeptBuyer } from '../services/invoice.service';

/**
 * Autopay for an account that is being deleted: Razorpay keeps charging a
 * subscription until it is told to stop, whatever becomes of the account
 * here. So it is told when the deletion is asked for, and again before the
 * account goes.
 */

/** Subscriptions Razorpay could still charge by itself. */
const CHARGEABLE: SubscriptionStatus[] = [
  SubscriptionStatus.CREATED,
  SubscriptionStatus.AUTHENTICATED,
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.HALTED,
];

const REASON = 'The account is being deleted';

/**
 * `paused` too, only when the account goes: a paused one isn't charged, and
 * ending it would end the time already paid for, which they keep if they
 * keep the account.
 */
export function chargeableSubscriptions(userId: string, { paused = false } = {}) {
  return prisma.subscription.findMany({
    where: {
      userId,
      status: { in: paused ? [...CHARGEABLE, SubscriptionStatus.PAUSED] : CHARGEABLE },
      razorpaySubscriptionId: { not: null },
      cancelAtCycleEnd: false,
    },
    select: { id: true, status: true, razorpaySubscriptionId: true },
  });
}

const ENDED: Record<string, SubscriptionStatus> = {
  cancelled: SubscriptionStatus.CANCELLED,
  completed: SubscriptionStatus.COMPLETED,
  expired: SubscriptionStatus.EXPIRED,
};

/**
 * Razorpay refuses to cancel one that has ended there already (we missed its
 * message): it can't charge any more, so ours is closed to match, or it would
 * hold the deletion up for good.
 */
async function endedAtRazorpay(sub: {
  id: string;
  razorpaySubscriptionId: string | null;
}): Promise<boolean> {
  const { getRazorpayClient } = await import('../config/razorpay');
  const client = getRazorpayClient();
  if (!client || !sub.razorpaySubscriptionId) return false;
  const there = await client.subscriptions.fetch(sub.razorpaySubscriptionId).catch(() => null);
  const status = there ? ENDED[String(there.status)] : undefined;
  if (!status) return false;
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { status, autoRenew: false, endedAt: new Date() },
  });
  return true;
}

/**
 * Stop every charge to come. An active plan runs to the end of what was paid
 * for (they may keep the account); `now` ends it, when the account goes.
 * Returns how many couldn't be stopped, for the caller to try again.
 */
export async function stopAutopay(
  userId: string,
  { now = false }: { now?: boolean } = {}
): Promise<{ stopped: number; failed: number }> {
  const [live] = await Promise.all([
    chargeableSubscriptions(userId, { paused: now }),
    // Nothing nudges them to renew a plan bought once
    prisma.entitlement.updateMany({
      where: { userId, autoRenew: true },
      data: { autoRenew: false },
    }),
  ]);
  if (live.length === 0) return { stopped: 0, failed: 0 };
  const { cancelSubscription } = await import('../services/subscription.service');
  let failed = 0;
  for (const sub of live) {
    try {
      await cancelSubscription({
        subscriptionId: sub.id,
        userId,
        // Only a running cycle can be let run out (subscription.service)
        cancelImmediately: now || sub.status !== SubscriptionStatus.ACTIVE,
        reason: REASON,
      });
    } catch (err) {
      if (await endedAtRazorpay(sub)) continue;
      failed++;
      logger.error('Autopay of an account being deleted was not stopped; tried again', {
        userId,
        subscriptionId: sub.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { stopped: live.length - failed, failed };
}

const ADDRESS = {
  select: {
    line1: true,
    line2: true,
    city: true,
    stateName: true,
    pincode: true,
    country: true,
  },
} as const;
type Address = Omit<KeptBuyer, 'name'>;
const addressOf = (a: Address | null | undefined): Address => ({
  line1: a?.line1 ?? null,
  line2: a?.line2 ?? null,
  city: a?.city ?? null,
  stateName: a?.stateName ?? null,
  pincode: a?.pincode ?? null,
  country: a?.country ?? null,
});

/**
 * The account's invoices keep who they were made out to: the name and the
 * billing address, which the law has an invoice show and which go with the
 * account. The email and mobile number don't stay. One that is waiting to be
 * made again with a GSTIN keeps the address it was asked for with too
 * (`gstBuyer`, read by gst-invoice.service.ts). Safe to run again.
 */
export async function keepInvoiceBuyers(userId: string): Promise<void> {
  const invoices = await prisma.invoice.findMany({
    where: { userId },
    select: {
      id: true,
      buyerLegalName: true,
      metadata: true,
      billingAddress: ADDRESS,
      gstRequests: {
        where: { status: GstInvoiceRequestStatus.PENDING },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { legalName: true, billingAddress: ADDRESS },
      },
      user: { select: { firstName: true, lastName: true, email: true } },
    },
  });
  for (const invoice of invoices) {
    const metadata = (invoice.metadata ?? {}) as Record<string, unknown>;
    if (metadata.buyer) continue;
    const [asked] = invoice.gstRequests;
    const buyer: KeptBuyer = {
      name:
        invoice.buyerLegalName ||
        [invoice.user?.firstName, invoice.user?.lastName].filter(Boolean).join(' ').trim() ||
        // With no name anywhere, the email is who the invoice was made out to
        invoice.user?.email ||
        'Deleted account',
      ...addressOf(invoice.billingAddress),
    };
    const gstBuyer: KeptBuyer | null = asked?.billingAddress
      ? { name: asked.legalName, ...addressOf(asked.billingAddress) }
      : null;
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        metadata: {
          ...metadata,
          buyer,
          ...(gstBuyer ? { gstBuyer } : {}),
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }
}
