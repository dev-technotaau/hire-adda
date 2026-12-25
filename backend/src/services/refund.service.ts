/**
 * Refund engine.
 *
 *   - `initiateRefund({...})` — calls Razorpay refund API + persists Refund row
 *     (status = PENDING). Webhook `refund.processed` flips it to PROCESSED.
 *   - Webhook handlers: refund.created / processed / failed / speed_changed
 *   - On PROCESSED: release entitlement resources, reverse coupon redemption,
 *     update Order status (REFUNDED / PARTIALLY_REFUNDED), update Invoice
 *     refundedPaise, write BillingLedger entry, send notifications.
 *
 * Refund window: enforced via `env.BILLING_REFUND_WINDOW_DAYS` (= 2 days
 * per the user's decision).
 */
import { prisma } from '../config/prisma';
import {
  Prisma,
  RefundStatus,
  RefundReason,
  OrderStatus,
  PaymentStatus,
  InvoiceStatus,
  LedgerEntryType,
  PlanCategory,
  Role,
  type Refund,
  type Payment,
} from '@prisma/client';
import { getRazorpayClient, withRazorpaySpan } from '../config/razorpay';
import { restoreConsumedForRefund } from './entitlement.service';
import { reverseRedemption } from './coupon.service';
import { planNameOf } from './plan-terms';
import { workItem } from './staff-work-items';
import { env } from '../config/env';
import { AppError, NotFoundError, BadRequestError, ConflictError } from '../exceptions';
import { acquireLock, releaseLock } from '../utils/distributed-lock';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { billingRefundsTotal } from '../routes/metrics.routes';
import logger from '../config/logger';
import type { RazorpayWebhookPayload } from './razorpay-webhook.service';
import { billingBreadcrumb } from '../utils/sentry-billing';

// =====================================================================
// Initiate
// =====================================================================

export interface InitiateRefundArgs {
  /** Either paymentId (internal Payment.id) OR razorpayPaymentId. */
  paymentId?: string;
  razorpayPaymentId?: string;
  /** Amount in paise. Omit for full refund. */
  amountPaise?: number;
  reason: RefundReason;
  notes?: string;
  /** Razorpay refund speed: 'normal' (3-5 days, free) or 'optimum' (instant, fee). */
  speed?: 'normal' | 'optimum';
  initiatedBy?: string;
  /** Bypass refund window check (super-admin only). */
  bypassWindow?: boolean;
}

export interface InitiateRefundResult {
  refund: Refund;
  razorpayRefundId: string;
}

/**
 * Payments that still hold money to give back. A partial refund leaves its
 * payment PARTIALLY_REFUNDED, and the rest stays refundable.
 */
export const REFUNDABLE_PAYMENT_STATUSES: PaymentStatus[] = [
  PaymentStatus.CAPTURED,
  PaymentStatus.PARTIALLY_REFUNDED,
];

/** Longer than a Razorpay refund call takes; it frees itself if a pod dies holding it */
const REFUND_LOCK_SECONDS = 120;

export async function initiateRefund(args: InitiateRefundArgs): Promise<InitiateRefundResult> {
  const payment = await findPayment(args);
  if (!payment) throw new NotFoundError('Payment not found');
  if (!REFUNDABLE_PAYMENT_STATUSES.includes(payment.status)) {
    throw new BadRequestError(
      `Payment is ${payment.status} — only captured payments can be refunded`
    );
  }

  // Refund window guard (skip for super-admin via bypassWindow)
  if (!args.bypassWindow && payment.capturedAt) {
    const ageMs = Date.now() - payment.capturedAt.getTime();
    const windowMs = env.BILLING_REFUND_WINDOW_DAYS * 86_400_000;
    if (ageMs > windowMs) {
      throw new BadRequestError(
        `Refund window of ${env.BILLING_REFUND_WINDOW_DAYS} days has passed. Contact support for goodwill refunds.`
      );
    }
  }

  // `initiatedById` links to a user: anything else (the fraud engine passed
  // 'fraud-engine') failed the insert after Razorpay had already refunded.
  // Checked here, before any money moves.
  if (args.initiatedBy) {
    const actor = await prisma.user.findUnique({
      where: { id: args.initiatedBy },
      select: { id: true },
    });
    if (!actor) {
      throw new BadRequestError('initiatedBy must be the id of the user starting the refund');
    }
  }

  // One refund at a time per payment: two at once (two reviewers, or an
  // approval and a direct refund) both passed the balance check below before
  // either was saved, and partial amounts both went out. Another caller is
  // told to retry, and then sees this refund in the balance.
  const lockKey = `lock:refund-payment:${payment.id}`;
  const lock = await acquireLock(lockKey, REFUND_LOCK_SECONDS);
  if (!lock) {
    throw new ConflictError(
      'Another refund on this payment is being processed. Try again in a moment.'
    );
  }
  try {
    return await refundUnderLock(payment, args);
  } finally {
    await releaseLock(lockKey, lock);
  }
}

/** The balance check, Razorpay's refund and its record, while holding the payment's lock. */
async function refundUnderLock(
  payment: Payment,
  args: InitiateRefundArgs
): Promise<InitiateRefundResult> {
  // Check existing refunds total
  const existingRefunds = await prisma.refund.findMany({
    where: {
      paymentId: payment.id,
      status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSED] },
    },
  });
  const alreadyRefunded = existingRefunds.reduce((sum, r) => sum + r.amountPaise, 0);
  const refundable = payment.amountPaise - alreadyRefunded;
  if (refundable <= 0) {
    throw new BadRequestError('Payment is fully refunded');
  }

  const requestAmount = args.amountPaise ?? refundable;
  if (requestAmount > refundable) {
    throw new BadRequestError(
      `Refund amount ₹${requestAmount / 100} exceeds refundable balance ₹${refundable / 100}`
    );
  }

  const client = getRazorpayClient();
  if (!client) {
    throw new AppError('Razorpay not configured', 503, 'RAZORPAY_NOT_CONFIGURED');
  }

  const razorpayRefund = (await withRazorpaySpan(
    'payments.refund',
    async () =>
      client.payments.refund(payment.razorpayPaymentId, {
        amount: requestAmount,
        speed: args.speed ?? 'normal',
        notes: {
          reason: args.reason,
          ...(args.notes ? { reasonText: args.notes } : {}),
          ...(args.initiatedBy ? { initiatedBy: args.initiatedBy } : {}),
        },
      }),
    {
      paymentId: payment.razorpayPaymentId,
      amount: requestAmount,
      reason: args.reason,
    }
  )) as { id: string; status?: string; speed_processed?: string };

  if (!razorpayRefund?.id) {
    throw new AppError('Razorpay refund returned no id', 502, 'RAZORPAY_BAD_RESPONSE');
  }

  // Persist Refund row + ledger entry in transaction
  let refund: Refund;
  try {
    refund = await prisma.$transaction(async (tx) => {
      const created = await tx.refund.create({
        data: {
          paymentId: payment.id,
          orderId: payment.orderId,
          razorpayRefundId: razorpayRefund.id,
          amountPaise: requestAmount,
          reason: args.reason,
          notes: args.notes ?? null,
          status: RefundStatus.PENDING,
          initiatedById: args.initiatedBy ?? null,
          raw: razorpayRefund as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.order.updateMany({
        where: { id: payment.orderId, status: OrderStatus.PAID },
        data: { status: OrderStatus.REFUND_PENDING },
      });
      return created;
    });
  } catch (err) {
    // Razorpay's webhook can land before this write and record the refund
    // itself: take that row over. Failing here, after the money moved, left
    // the request open for a second approval.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    refund = await prisma.refund.update({
      where: { razorpayRefundId: razorpayRefund.id },
      data: {
        reason: args.reason,
        notes: args.notes ?? null,
        initiatedById: args.initiatedBy ?? null,
      },
    });
    await prisma.order.updateMany({
      where: { id: payment.orderId, status: OrderStatus.PAID },
      data: { status: OrderStatus.REFUND_PENDING },
    });
  }

  logger.info('Refund initiated', {
    refundId: refund.id,
    razorpayRefundId: razorpayRefund.id,
    paymentId: payment.id,
    amountPaise: requestAmount,
    reason: args.reason,
  });

  // Phase 14: Prometheus
  billingRefundsTotal.inc({ reason: args.reason, status: 'initiated' });

  // Audit log
  void (async () => {
    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: 'BILLING_REFUND_INITIATED',
      entity: 'Refund',
      entityId: refund.id,
      // null is the system: the column links to a user, so 'system' failed
      performedBy: args.initiatedBy ?? null,
      details: {
        paymentId: payment.id,
        amountPaise: requestAmount,
        reason: args.reason,
        razorpayRefundId: razorpayRefund.id,
      },
    });
  })();

  return { refund, razorpayRefundId: razorpayRefund.id };
}

async function findPayment(args: InitiateRefundArgs): Promise<Payment | null> {
  if (args.paymentId) {
    return prisma.payment.findUnique({ where: { id: args.paymentId } });
  }
  if (args.razorpayPaymentId) {
    return prisma.payment.findUnique({ where: { razorpayPaymentId: args.razorpayPaymentId } });
  }
  throw new BadRequestError('paymentId or razorpayPaymentId required');
}

// =====================================================================
// Webhook handler — refund.created / processed / failed / speed_changed
// =====================================================================

interface RazorpayRefundEntity {
  id: string;
  payment_id: string;
  amount: number;
  status?: 'pending' | 'processed' | 'failed';
  speed_processed?: string;
  speed_requested?: string;
  acquirer_data?: { rrn?: string };
  notes?: Record<string, string | number> | null;
  created_at?: number;
}

const RP_STATUS_MAP: Record<string, RefundStatus> = {
  created: RefundStatus.PENDING,
  pending: RefundStatus.PENDING,
  processed: RefundStatus.PROCESSED,
  failed: RefundStatus.FAILED,
};

export async function handleRefundEvent(
  event: string,
  payload: RazorpayWebhookPayload
): Promise<void> {
  const entity = payload.payload?.refund?.entity as RazorpayRefundEntity | undefined;
  if (!entity?.id) {
    logger.warn(`Refund event ${event} missing entity`);
    return;
  }

  // Find or create the local Refund row (handles refunds initiated from
  // Razorpay dashboard — not via our service).
  let refund = await prisma.refund.findUnique({ where: { razorpayRefundId: entity.id } });
  if (!refund) {
    const payment = await prisma.payment.findUnique({
      where: { razorpayPaymentId: entity.payment_id },
    });
    if (!payment) {
      logger.warn(`Refund webhook for unknown payment — ignoring`, {
        razorpayPaymentId: entity.payment_id,
      });
      return;
    }
    refund = await prisma.refund.create({
      data: {
        paymentId: payment.id,
        orderId: payment.orderId,
        razorpayRefundId: entity.id,
        amountPaise: entity.amount,
        reason: RefundReason.ADMIN_INITIATED,
        status: RefundStatus.PENDING,
        raw: entity as unknown as Prisma.InputJsonValue,
      },
    });
    logger.info('Refund row created from webhook (dashboard-initiated)', {
      refundId: refund.id,
    });
  }

  const newStatus = RP_STATUS_MAP[entity.status ?? ''] ?? refund.status;

  // Update raw + status. PROCESSED and FAILED are final at Razorpay, and its
  // webhooks can arrive out of order: a late refund.created after
  // refund.processed moved a paid-out refund back to PENDING. Only a refund
  // not yet final moves, so the step into a final status (and what runs on
  // it below) happens once.
  const moved = await prisma.refund.updateMany({
    where: { id: refund.id, status: { notIn: [RefundStatus.PROCESSED, RefundStatus.FAILED] } },
    data: {
      status: newStatus,
      ...(newStatus === RefundStatus.PROCESSED ? { processedAt: new Date() } : {}),
      raw: payload as unknown as Prisma.InputJsonValue,
    },
  });
  if (moved.count === 0) {
    logger.info('Refund event after its final status — ignored', {
      event,
      refundId: refund.id,
      eventStatus: entity.status ?? null,
    });
    return;
  }

  await billingBreadcrumb({
    message: `refund.${event}`,
    level: newStatus === RefundStatus.FAILED ? 'warning' : 'info',
    data: {
      refundId: refund.id,
      from: refund.status,
      to: newStatus,
      amountPaise: refund.amountPaise,
    },
  });

  if (newStatus === RefundStatus.PROCESSED) {
    await onRefundProcessed(refund.id);
    billingRefundsTotal.inc({ reason: refund.reason, status: 'processed' });
  }
  if (newStatus === RefundStatus.FAILED) {
    await onRefundFailed(refund.id);
    billingRefundsTotal.inc({ reason: refund.reason, status: 'failed' });
  }

  logger.info('Refund event processed', {
    event,
    refundId: refund.id,
    status: newStatus,
  });
}

async function onRefundProcessed(refundId: string): Promise<void> {
  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    include: { payment: true, order: { include: { plan: true } } },
  });
  if (!refund) return;

  const order = refund.order;
  const totalRefundsForOrder = await prisma.refund.aggregate({
    where: {
      orderId: order.id,
      status: RefundStatus.PROCESSED,
    },
    _sum: { amountPaise: true },
  });
  const refundedTotal = totalRefundsForOrder._sum.amountPaise ?? 0;
  const fullyRefunded = refundedTotal >= order.totalPaise;

  await prisma.$transaction(async (tx) => {
    // Update Order status
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: fullyRefunded ? OrderStatus.REFUNDED : OrderStatus.PARTIALLY_REFUNDED,
        refundedAt: new Date(),
      },
    });

    // Update Payment status
    await tx.payment.update({
      where: { id: refund.paymentId },
      data: {
        status: fullyRefunded ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
      },
    });

    // Update Invoice refundedPaise (if invoice exists for this order). The
    // latest one in force: an invoice re-issued with the buyer's GSTIN
    // (23 Nov 2026) is replaced by the newer one.
    const invoice = await tx.invoice.findFirst({
      where: { orderId: order.id, type: 'TAX_INVOICE', status: { not: InvoiceStatus.VOIDED } },
      orderBy: { issuedAt: 'desc' },
    });
    if (invoice) {
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          refundedPaise: refundedTotal,
          status: fullyRefunded ? InvoiceStatus.REFUNDED : invoice.status,
        },
      });
    }

    // BillingLedger entry — credit user account
    await tx.billingLedger.create({
      data: {
        userId: order.userId,
        type: LedgerEntryType.REFUND,
        amountPaise: -refund.amountPaise,
        currency: order.currency,
        refType: 'REFUND',
        refId: refund.id,
        orderId: order.id,
        narration: `Refund processed for order ${order.receiptNumber}`,
      },
    });
  });

  // The credit note for the refund (23 Nov 2026): a refund takes back GST we
  // charged, which GST law records with a credit note against the invoice
  try {
    const { issueCreditNoteForRefund } = await import('./gst-invoice.service');
    await issueCreditNoteForRefund(refund.id);
  } catch (err) {
    logger.error('Credit note for refund failed', {
      refundId: refund.id,
      err: err instanceof Error ? err.message : err,
    });
  }

  // Reverse coupon redemption (if any) — fire and forget, fail-safe
  if (order.couponId) {
    void reverseRedemption(order.id).catch((err) =>
      logger.warn('Coupon reversal on refund failed', { err })
    );
  }

  // Entitlement clawback. Full refund → cancel the whole entitlement.
  // Partial refund → claw back the refunded fraction of the purchased
  // credits (cumulative-target math in the entitlement service, so
  // repeated webhook deliveries and successive partial refunds converge
  // instead of double-clawing).
  if (!fullyRefunded) {
    const { clawbackResourcesForRefund } = await import('./entitlement.service');
    await clawbackResourcesForRefund({
      orderId: order.id,
      refundedTotalPaise: refundedTotal,
      orderTotalPaise: order.totalPaise,
      refundId: refund.id,
      receiptNumber: order.receiptNumber,
    }).catch((err) =>
      logger.warn('Partial refund clawback failed', {
        refundId: refund.id,
        orderId: order.id,
        err: err instanceof Error ? err.message : err,
      })
    );
  }

  // Any Assisted Hiring plan (27 Nov 2026): the fixed one, and each accepted
  // offer's own plan, which only its code check missed
  if (fullyRefunded && order.plan.category === PlanCategory.EMPLOYER_ASSISTED_HIRING) {
    // The engagement ends with the money: its request is closed and the
    // employer and the specialist are told (never throws)
    const { cancelForRefund } = await import('./assisted-hiring.service');
    await cancelForRefund(order.id);
  }

  if (fullyRefunded) {
    const ent = await prisma.entitlement.findFirst({
      where: { sourceOrderId: order.id },
    });
    if (ent) {
      // Mark entitlement cancelled — released resources stop being available.
      await prisma.entitlement.update({
        where: { id: ent.id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      // Candidate Premium bought again after it had its days added behind
      // these: they move up, or the refunded days would stay theirs
      if (ent.status === 'ACTIVE') {
        const { takeBackDays } = await import('./plan-days');
        await takeBackDays(ent).catch((err) =>
          logger.warn('Refund: the days of the plan bought after it were not moved', {
            refundId: refund.id,
            entitlementId: ent.id,
            err: err instanceof Error ? err.message : err,
          })
        );
      }
      // What it had used goes back in the quota ledger (REFUND_RESTORE,
      // linked to this refund), so usage reconciles with refunds. This used
      // to look for a consumption entry tagged with the refund, which never
      // exists, so nothing was ever written.
      await restoreConsumedForRefund({
        entitlementId: ent.id,
        userId: ent.userId,
        refundId: refund.id,
        receiptNumber: order.receiptNumber,
      }).catch((err) =>
        logger.warn('Refund: used quota not restored in the ledger', {
          refundId: refund.id,
          entitlementId: ent.id,
          err: err instanceof Error ? err.message : err,
        })
      );
    }
  }

  if (fullyRefunded) {
    // A request still open on an order now refunded in full (directly, or
    // from the Razorpay dashboard) can't be approved any more: it closes as
    // refunded instead of waiting in the queue
    const { closeRequestsForRefundedOrder } = await import('./refund-request.service');
    await closeRequestsForRefundedOrder(order.id, refund).catch((err) =>
      logger.warn('Open refund requests not closed', {
        orderId: order.id,
        err: err instanceof Error ? err.message : err,
      })
    );
  }

  // Notify user
  void notifyUserOfRefund(order.userId, refund.id).catch((err) =>
    logger.warn('Refund notification failed', { err })
  );

  // Kafka fan-out for the order-refunded transition (downstream services).
  void (async () => {
    const { publishEvent } = await import('../kafka/producer');
    const { KafkaTopics } = await import('../kafka/topics');
    await publishEvent(KafkaTopics.BILLING_ORDER_REFUNDED, order.id, {
      orderId: order.id,
      userId: order.userId,
      refundId: refund.id,
      amountPaise: refund.amountPaise,
      currency: order.currency,
      fullyRefunded,
    }).catch(() => {});
  })();
}

async function onRefundFailed(refundId: string): Promise<void> {
  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    include: { order: true },
  });
  if (!refund) return;
  // Roll order status back to PAID — refund didn't go through
  await prisma.order.updateMany({
    where: { id: refund.orderId, status: OrderStatus.REFUND_PENDING },
    data: { status: OrderStatus.PAID },
  });
  logger.warn('Refund failed — order status rolled back to PAID', {
    refundId,
    orderId: refund.orderId,
  });
  // Until now only this log line knew
  void notifyRefundFailed(refundId).catch((err) =>
    logger.warn('Refund failure notification failed', { refundId, err })
  );
}

async function notifyUserOfRefund(userId: string | null, refundId: string): Promise<void> {
  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    include: { order: { include: { plan: true } }, payment: true },
  });
  if (!refund) return;
  const { sendBillingNotification, formatINR } = await import('./billing-notification.service');
  await sendBillingNotification({
    userId,
    kind: 'REFUND_PROCESSED',
    refType: 'REFUND',
    refId: refund.id,
    title: 'Refund processed',
    message: `Your refund of ${formatINR(refund.amountPaise)} for ${planNameOf(refund.order)} has been processed. It should reflect in 5–7 business days.`,
    link: `/billing/orders/${refund.orderId}`,
    metadata: {
      orderId: refund.orderId,
      planCode: refund.order.plan.code,
      amountPaise: refund.amountPaise,
      // The references the email and WhatsApp message quote (Razorpay's ids,
      // the ones a bank or Razorpay asks for). Without them both were blank,
      // and Meta refuses a template with an empty parameter.
      refundId: refund.razorpayRefundId,
      paymentId: refund.payment.razorpayPaymentId,
    },
  });
}

/**
 * Razorpay couldn't complete a refund: the customer is told it is being
 * looked at, and the super-admins that it needs a retry (from the payment's
 * page; the notification settles once one is in flight, staff-work-items).
 */
async function notifyRefundFailed(refundId: string): Promise<void> {
  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    include: { order: { include: { plan: true } }, payment: true },
  });
  if (!refund) return;
  const { sendBillingNotification, formatINR } = await import('./billing-notification.service');
  const amount = formatINR(refund.amountPaise);

  await sendBillingNotification({
    userId: refund.order.userId,
    kind: 'REFUND_FAILED',
    refType: 'REFUND',
    refId: refund.id,
    title: 'Refund not completed',
    message: `Your refund of ${amount} for ${planNameOf(refund.order)} couldn't be completed by the payment provider. Our billing team has been told and will retry it or contact you.`,
    link: `/billing/orders/${refund.orderId}`,
    metadata: {
      orderId: refund.orderId,
      planCode: refund.order.plan.code,
      planName: planNameOf(refund.order),
      receiptNumber: refund.order.receiptNumber,
      amountPaise: refund.amountPaise,
      refundId: refund.razorpayRefundId,
    },
  }).catch((err) => logger.warn('Refund failure notice to the customer failed', { refundId, err }));

  const superAdmins = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true, email: true, isEmailVerified: true },
  });
  const { notificationService } = await import('./notification.service');
  const { refundFailedStaffEmail } = await import('../templates/email/billing');
  const staffLink = `/super-admin/billing/transactions/${refund.paymentId}`;
  // The email it listed and never sent (11 Nov 2026)
  const staffEmail = refundFailedStaffEmail({
    planName: planNameOf(refund.order),
    amountPaise: refund.amountPaise,
    receiptNumber: refund.order.receiptNumber,
    refundId: refund.razorpayRefundId ?? refund.id,
    reviewUrl: `${env.FRONTEND_URL.replace(/\/+$/, '')}${staffLink}`,
  });
  for (const admin of superAdmins) {
    await notificationService
      .send({
        userId: admin.id,
        title: `Refund failed: ${amount} — ${refund.order.plan.name}`,
        message: `Razorpay couldn't complete refund ${refund.razorpayRefundId} on order ${refund.order.receiptNumber}. Retry it from the payment's page, or contact the customer.`,
        type: 'ERROR',
        category: 'billing',
        link: staffLink,
        metadata: workItem('failed-refund', refund.id),
        channels: admin.isEmailVerified
          ? ['in_app', 'email', 'fcm', 'web_push']
          : ['in_app', 'fcm', 'web_push'],
        ...(admin.isEmailVerified
          ? {
              emailOptions: {
                to: admin.email,
                subject: staffEmail.subject,
                html: staffEmail.html,
                text: staffEmail.text,
              },
            }
          : {}),
      })
      .catch((err) =>
        logger.error('Refund failure notice to admins failed', { adminId: admin.id, err })
      );
  }
}

// =====================================================================
// Read APIs
// =====================================================================

export async function listRefundsForOrder(orderId: string, userId: string): Promise<Refund[]> {
  const order = await prisma.order.findFirst({ where: { id: orderId, userId } });
  if (!order) throw new NotFoundError('Order not found');
  return prisma.refund.findMany({
    where: { orderId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function listRefundsAdmin(args: {
  status?: RefundStatus;
  search?: string;
  page?: number;
  limit?: number;
  sort?: ListSort;
}): Promise<{ items: Refund[]; total: number }> {
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(100, Math.max(1, args.limit ?? 50));
  const where: Prisma.RefundWhereInput = {};
  if (args.status) where.status = args.status;
  if (args.search) {
    where.OR = [
      { razorpayRefundId: { contains: args.search, mode: 'insensitive' } },
      { payment: { razorpayPaymentId: { contains: args.search, mode: 'insensitive' } } },
      { order: { receiptNumber: { contains: args.search, mode: 'insensitive' } } },
    ];
  }
  const [items, total] = await prisma.$transaction([
    prisma.refund.findMany({
      where,
      orderBy: listOrderBy<Prisma.RefundOrderByWithRelationInput>(
        args.sort,
        {
          razorpayRefundId: (o) => ({ razorpayRefundId: o }),
          payment: (o) => ({ payment: { razorpayPaymentId: o } }),
          reason: (o) => ({ reason: o }),
          amountPaise: (o) => ({ amountPaise: o }),
          status: (o) => ({ status: o }),
          createdAt: (o) => ({ createdAt: o }),
          processedAt: (o) => ({ processedAt: { sort: o, nulls: 'last' } }),
        },
        { createdAt: 'desc' },
        (o) => ({ id: o })
      ),
      take: limit,
      skip: (page - 1) * limit,
      include: {
        payment: { select: { razorpayPaymentId: true, method: true } },
        order: { select: { receiptNumber: true, totalPaise: true, userId: true } },
      },
    }),
    prisma.refund.count({ where }),
  ]);
  return { items, total };
}

export { AppError };
