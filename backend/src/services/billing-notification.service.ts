/**
 * Multi-channel billing notification dispatcher with dedup.
 *
 * Wraps `notification.service.send()` with the `BillingNotification` table
 * which guarantees one send per `(userId, kind, refType, refId, channel)`
 * tuple. Plan §8.2:
 *   "BillingNotification (userId, kind, refType, refId) unique → second
 *    send swallowed."
 *
 * Used by every billing service — order/payment/subscription/refund/
 * invoice/expiry/upgrade — so notifications survive webhook retries
 * without spamming users.
 *
 * Also emits a corresponding Kafka event on the `ha.billing` consolidated
 * topic so analytics + BigQuery sync see every state transition.
 */
import { prisma } from '../config/prisma';
import { BillingNotificationKind, Prisma } from '@prisma/client';
import logger from '../config/logger';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { env } from '../config/env';
import * as billingEmail from '../templates/email/billing';
import * as quoteEmail from '../templates/email/quotes';
import * as billingWa from '../templates/whatsapp';
import { emailRolesFrom, offerEmailRoles } from './quote-notify';
import { istDate } from '../utils/ist-time';

// =====================================================================
// Channel mapping
// =====================================================================

type Channel = 'EMAIL' | 'SMS' | 'WHATSAPP' | 'FCM' | 'WEBPUSH' | 'INAPP';

interface ChannelMap {
  email: 'EMAIL';
  whatsapp: 'WHATSAPP';
  fcm: 'FCM';
  web_push: 'WEBPUSH';
  in_app: 'INAPP';
}

const CHANNEL_NAME: ChannelMap = {
  email: 'EMAIL',
  whatsapp: 'WHATSAPP',
  fcm: 'FCM',
  web_push: 'WEBPUSH',
  in_app: 'INAPP',
};

type NotificationChannel = keyof ChannelMap;

// =====================================================================
// Per-kind defaults
// =====================================================================

interface KindConfig {
  channels: NotificationChannel[];
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
}

// Push is `fcm` (a native app) plus `web_push` (browsers): until 11 Nov 2026
// ten kinds named only `fcm`, which browsers don't use (notification.service
// now adds the other of the pair anyway).
const KIND_CONFIG: Record<BillingNotificationKind, KindConfig> = {
  ORDER_PLACED: { channels: ['in_app', 'email', 'whatsapp'], type: 'INFO' },
  PAYMENT_CAPTURED: {
    channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'],
    type: 'SUCCESS',
  },
  PAYMENT_FAILED: {
    channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'],
    type: 'ERROR',
  },
  SUBSCRIPTION_ACTIVATED: {
    channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'],
    type: 'SUCCESS',
  },
  SUBSCRIPTION_RENEWED: { channels: ['in_app', 'email', 'whatsapp'], type: 'SUCCESS' },
  SUBSCRIPTION_FAILED: {
    channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'],
    type: 'ERROR',
  },
  SUBSCRIPTION_CANCELLED: { channels: ['in_app', 'email', 'whatsapp'], type: 'INFO' },
  REMINDER_7: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'INFO' },
  REMINDER_3: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'INFO' },
  REMINDER_1: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'WARNING' },
  PLAN_EXPIRED: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'WARNING' },
  // A refund request and its refusal go by WhatsApp too (since 26 Oct 2026:
  // the owner chose parity with every other money event over the saving)
  REFUND_REQUESTED: { channels: ['in_app', 'email', 'whatsapp'], type: 'INFO' },
  REFUND_REJECTED: { channels: ['in_app', 'email', 'whatsapp'], type: 'WARNING' },
  REFUND_PROCESSED: {
    channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'],
    type: 'SUCCESS',
  },
  // No WhatsApp: it has no approved Meta template
  REFUND_FAILED: { channels: ['in_app', 'email', 'fcm', 'web_push'], type: 'WARNING' },
  CUSTOM_PLAN_OFFER: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'INFO' },
  FRAUD_ALERT: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'ERROR' },
  QUOTE_RECEIVED: { channels: ['in_app', 'email', 'whatsapp', 'fcm', 'web_push'], type: 'INFO' },
  UPGRADED: { channels: ['in_app', 'email', 'whatsapp'], type: 'SUCCESS' },
  DOWNGRADED: { channels: ['in_app', 'email', 'whatsapp'], type: 'INFO' },
};

// =====================================================================
// Send
// =====================================================================

export interface SendBillingNotificationArgs {
  /** Null: the buyer deleted their account (their orders stay), so nobody is told */
  userId: string | null;
  kind: BillingNotificationKind;
  /** ORDER | SUBSCRIPTION | INVOICE | REFUND | ENTITLEMENT | QUOTE | OFFER */
  refType: string;
  refId: string;
  title: string;
  message: string;
  link?: string;
  /** Override channel set from KIND_CONFIG. */
  channels?: NotificationChannel[];
  /** Skip dedup check (super-admin force-resend). */
  force?: boolean;
  /** Extra structured data for the in-app/email payload. */
  metadata?: Record<string, unknown>;
}

export async function sendBillingNotification(
  args: SendBillingNotificationArgs
): Promise<{ sent: boolean; deduplicated: boolean }> {
  const { userId } = args;
  if (!userId) return { sent: false, deduplicated: false };
  const config = KIND_CONFIG[args.kind];
  const channels = args.channels ?? config.channels;

  // Dedup: one send per (userId, kind, refType, refId). Its rows (one per
  // channel) are written first, in one statement, and only the call that
  // wrote every one of them sends: a retried webhook, a reminder sweep asking
  // again the next day (plan-expiry-notices) or a concurrent call finds rows
  // there and stops. Until 11 Nov 2026 it counted how many of THIS call's
  // channels had rows, so adding a channel to a kind would have re-sent the
  // whole notice (email and WhatsApp too) to everyone inside a reminder
  // window; and a call without metadata wrote no rows at all (a plain null
  // Json value is refused), so it was never deduplicated.
  const rows = channels.map((c) => ({
    userId,
    kind: args.kind,
    refType: args.refType,
    refId: args.refId,
    channel: CHANNEL_NAME[c] as Channel,
    metadata:
      args.metadata === undefined ? Prisma.DbNull : (args.metadata as Prisma.InputJsonValue),
  }));
  let written = rows.length;
  try {
    const result = await prisma.billingNotification.createMany({
      data: rows,
      skipDuplicates: true,
    });
    written = result.count;
  } catch (err) {
    // Not recorded: send anyway, a repeated notice beats a lost one
    logger.warn('billing notification dedup rows not written', {
      kind: args.kind,
      err: err instanceof Error ? err.message : err,
    });
  }
  if (!args.force && written < rows.length) {
    return { sent: false, deduplicated: true };
  }

  // Render channel-specific templates from billing template files
  const rendered = await renderBillingTemplates({
    userId,
    kind: args.kind,
    title: args.title,
    message: args.message,
    link: args.link,
    metadata: args.metadata ?? {},
  });

  // Dispatch via shared notification service
  const { notificationService } = await import('./notification.service');
  await notificationService
    .send({
      userId,
      title: args.title,
      message: args.message,
      type: config.type,
      category: 'billing',
      link: args.link,
      metadata: args.metadata,
      channels,
      emailOptions: rendered.emailOptions,
      whatsappOptions: rendered.whatsappOptions,
    })
    .catch((err) => logger.error('billing notification send failed', { kind: args.kind, err }));

  // Kafka emission for analytics consumers
  const topic = mapKindToTopic(args.kind);
  void publishEvent(topic, userId, {
    userId,
    kind: args.kind,
    refType: args.refType,
    refId: args.refId,
    metadata: args.metadata ?? null,
  }).catch(() => {});

  // BigQuery streaming — async via dedicated queue (retry + dead-letter)
  void (async () => {
    const { enqueueBillingBigQueryEvent } = await import('../jobs/bigquery-billing-sync.queue');
    const meta = (args.metadata ?? {}) as Record<string, unknown>;
    await enqueueBillingBigQueryEvent({
      eventType: topic,
      userId,
      refType: args.refType,
      refId: args.refId,
      amountPaise: typeof meta.totalPaise === 'number' ? meta.totalPaise : undefined,
      currency: typeof meta.currency === 'string' ? meta.currency : undefined,
      planCode: typeof meta.planCode === 'string' ? meta.planCode : undefined,
      payload: meta,
    });
  })();

  return { sent: true, deduplicated: false };
}

function mapKindToTopic(kind: BillingNotificationKind): KafkaTopics {
  switch (kind) {
    case BillingNotificationKind.PAYMENT_CAPTURED:
      return KafkaTopics.BILLING_PAYMENT_CAPTURED;
    case BillingNotificationKind.PAYMENT_FAILED:
      return KafkaTopics.BILLING_PAYMENT_FAILED;
    case BillingNotificationKind.SUBSCRIPTION_ACTIVATED:
      return KafkaTopics.BILLING_SUBSCRIPTION_ACTIVATED;
    case BillingNotificationKind.SUBSCRIPTION_RENEWED:
      return KafkaTopics.BILLING_SUBSCRIPTION_CHARGED;
    case BillingNotificationKind.SUBSCRIPTION_FAILED:
      return KafkaTopics.BILLING_SUBSCRIPTION_FAILED;
    case BillingNotificationKind.SUBSCRIPTION_CANCELLED:
      return KafkaTopics.BILLING_SUBSCRIPTION_CANCELLED;
    case BillingNotificationKind.REFUND_PROCESSED:
      return KafkaTopics.BILLING_REFUND_PROCESSED;
    case BillingNotificationKind.QUOTE_RECEIVED:
      return KafkaTopics.BILLING_QUOTE_RECEIVED;
    case BillingNotificationKind.CUSTOM_PLAN_OFFER:
      return KafkaTopics.BILLING_CUSTOM_OFFER_SENT;
    case BillingNotificationKind.FRAUD_ALERT:
      return KafkaTopics.BILLING_FRAUD_FLAGGED;
    default:
      return KafkaTopics.BILLING_ORDER_CREATED; // generic fall-through
  }
}

// =====================================================================
// Helper: format paise as ₹ for notification copy
// =====================================================================

export function formatINR(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

// =====================================================================
// Template rendering — pick channel-specific bodies per kind
// =====================================================================

interface RenderedTemplates {
  emailOptions?: { to: string; subject: string; html: string; text?: string };
  whatsappOptions?: {
    to: string;
    templateName: string;
    languageCode?: string;
    components?: unknown[];
  };
}

interface RenderArgs {
  userId: string;
  kind: BillingNotificationKind;
  title: string;
  message: string;
  link?: string;
  metadata: Record<string, unknown>;
}

const APP_URL = (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/+$/, '');

/** "/billing/orders/1" → "https://hireadda.in/billing/orders/1"; full URLs unchanged. */
function absoluteAppUrl(link: string): string {
  if (/^https?:\/\//i.test(link)) return link;
  return `${APP_URL}${link.startsWith('/') ? '' : '/'}${link}`;
}

async function renderBillingTemplates(args: RenderArgs): Promise<RenderedTemplates> {
  const user = await prisma.user.findUnique({
    where: { id: args.userId },
    select: {
      firstName: true,
      lastName: true,
      email: true,
      mobileNumber: true,
      whatsappNumber: true,
      isWhatsappVerified: true,
      isEmailVerified: true,
    },
  });
  if (!user) return {};
  const name = user.firstName ?? 'there';
  const meta = args.metadata;

  const planName = String(meta.planName ?? 'your plan');
  const amountPaise =
    typeof meta.totalPaise === 'number'
      ? meta.totalPaise
      : typeof meta.amountPaise === 'number'
        ? meta.amountPaise
        : 0;
  // Callers pass app paths (right for the in-app notification); an email
  // button needs the full address, or it opens nothing
  const link = absoluteAppUrl(args.link ?? '/billing');
  const validUntilStr =
    typeof meta.validUntil === 'string' ? meta.validUntil : new Date().toISOString();

  const emailDest = user.isEmailVerified ? user.email : null;
  const waDest = user.isWhatsappVerified && user.whatsappNumber ? user.whatsappNumber : null;

  const out: RenderedTemplates = {};

  switch (args.kind) {
    case BillingNotificationKind.ORDER_PLACED: {
      const orderId = String(meta.orderId ?? meta.refId ?? '');
      const validityDays = typeof meta.validityDays === 'number' ? meta.validityDays : 30;
      const e = billingEmail.orderConfirmationEmail({
        name,
        planName,
        orderId,
        amountPaise,
        validityDays,
        payUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.orderPlacedWhatsapp(planName, amountPaise, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.PAYMENT_CAPTURED: {
      const e = billingEmail.paymentCapturedEmail({
        name,
        planName,
        amountPaise,
        paymentId: String(meta.paymentId ?? ''),
        invoiceUrl: typeof meta.invoiceUrl === 'string' ? meta.invoiceUrl : undefined,
        validUntil: validUntilStr,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.paymentSuccessWhatsapp(planName, amountPaise, validUntilStr);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.PAYMENT_FAILED: {
      const reason = typeof meta.reason === 'string' ? meta.reason : undefined;
      const e = billingEmail.paymentFailedEmail({
        name,
        planName,
        amountPaise,
        reason,
        retryUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.paymentFailedWhatsapp(planName, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.SUBSCRIPTION_ACTIVATED: {
      const cycle = typeof meta.cycle === 'string' ? meta.cycle : 'cycle';
      const e = billingEmail.subscriptionActivatedEmail({
        name,
        planName,
        amountPaise,
        cycle,
        nextChargeAt: typeof meta.nextChargeAt === 'string' ? meta.nextChargeAt : null,
        manageUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.subscriptionActivatedWhatsapp(planName, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.SUBSCRIPTION_RENEWED: {
      const e = billingEmail.subscriptionRenewedEmail({
        name,
        planName,
        amountPaise,
        invoiceUrl: typeof meta.invoiceUrl === 'string' ? meta.invoiceUrl : undefined,
        nextChargeAt: typeof meta.nextChargeAt === 'string' ? meta.nextChargeAt : null,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.subscriptionRenewedWhatsapp(
          planName,
          amountPaise,
          typeof meta.nextChargeAt === 'string' ? meta.nextChargeAt : ''
        );
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.SUBSCRIPTION_FAILED: {
      const e = billingEmail.subscriptionGraceEmail({
        name,
        planName,
        amountPaise,
        retryAt: typeof meta.retryAt === 'string' ? meta.retryAt : new Date().toISOString(),
        graceUntil:
          typeof meta.graceUntil === 'string' ? meta.graceUntil : new Date().toISOString(),
        updateMethodUrl:
          typeof meta.updateMethodUrl === 'string'
            ? meta.updateMethodUrl
            : `${APP_URL}/billing/payment-methods`,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.subscriptionFailedWhatsapp(
          planName,
          typeof meta.graceUntil === 'string' ? meta.graceUntil : '',
          `${APP_URL}/billing/payment-methods`
        );
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.SUBSCRIPTION_CANCELLED: {
      const e = billingEmail.subscriptionCancelledEmail({
        name,
        planName,
        validUntil: validUntilStr,
        reactivateUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.subscriptionCancelledWhatsapp(planName, validUntilStr);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.REMINDER_7:
    case BillingNotificationKind.REMINDER_3:
    case BillingNotificationKind.REMINDER_1: {
      // The days actually left when the sender knows them (one-time plans,
      // plan-expiry-notices.ts), else the reminder's own
      const days =
        typeof meta.daysLeft === 'number' && meta.daysLeft >= 1
          ? Math.round(meta.daysLeft)
          : args.kind === BillingNotificationKind.REMINDER_7
            ? 7
            : args.kind === BillingNotificationKind.REMINDER_3
              ? 3
              : 1;
      // A plan that renews by itself (subscriptions, auto-renewing
      // entitlements: jobs/billing-reminder.worker.ts and the subscription
      // renewal worker): "renews automatically on…", never "expires… Renew
      // now", which had subscribers buy the plan again (11 Nov 2026)
      if (meta.autoRenews === true) {
        const renewsAt =
          typeof meta.renewsAt === 'string' && !Number.isNaN(Date.parse(meta.renewsAt))
            ? meta.renewsAt
            : new Date(Date.now() + days * 86_400_000).toISOString();
        const e = billingEmail.subscriptionRenewalUpcomingEmail({
          name,
          planName,
          daysLeft: days,
          renewsOn: renewsAt,
          manageUrl: link,
        });
        if (emailDest) {
          out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
        }
        if (waDest) {
          const w = billingWa.subscriptionRenewalUpcomingWhatsapp(
            planName,
            istDate(renewsAt),
            link
          );
          out.whatsappOptions = {
            to: waDest,
            templateName: w.templateName,
            languageCode: w.languageCode,
            components: w.components,
          };
        }
        break;
      }
      const e = billingEmail.expiryReminderEmail(days, {
        name,
        planName,
        expiresAt: validUntilStr,
        renewUrl: link,
        oneTime: meta.oneTime === true,
        daysAddUp: meta.daysAddUp === true,
        longerOption: typeof meta.longerOption === 'string' ? meta.longerOption : undefined,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.renewalReminderWhatsapp(planName, days, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.PLAN_EXPIRED: {
      const e = billingEmail.planExpiredEmail({
        name,
        planName,
        renewUrl: link,
        longerOption: typeof meta.longerOption === 'string' ? meta.longerOption : undefined,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.planExpiredWhatsapp(planName, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.REFUND_PROCESSED: {
      const e = billingEmail.refundProcessedEmail({
        name,
        amountPaise,
        refundId: String(meta.refundId ?? ''),
        paymentId: String(meta.paymentId ?? ''),
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.refundProcessedWhatsapp(amountPaise, String(meta.refundId ?? ''));
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.REFUND_FAILED: {
      const e = billingEmail.refundFailedEmail({
        name,
        planName,
        amountPaise,
        receiptNumber: String(meta.receiptNumber ?? ''),
        orderUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      break;
    }
    case BillingNotificationKind.CUSTOM_PLAN_OFFER: {
      // An Assisted Hiring offer (27 Nov 2026) lists its roles and candidates,
      // not CV unlocks and seats
      const e =
        meta.kind === 'ASSISTED_HIRING'
          ? quoteEmail.assistedHiringOfferEmail({
              name,
              companyName: String(meta.companyName ?? ''),
              totalPaise: amountPaise,
              basePricePaise:
                typeof meta.basePricePaise === 'number' ? meta.basePricePaise : undefined,
              gstInclusive: meta.gstInclusive !== false,
              validityDays: typeof meta.validityDays === 'number' ? meta.validityDays : 5,
              roles: offerEmailRoles(meta.hiringRoles),
              offerExpiresAt: typeof meta.offerExpiresAt === 'string' ? meta.offerExpiresAt : null,
              acceptUrl: link,
              inclusions: Array.isArray(meta.inclusions)
                ? meta.inclusions.filter((x): x is string => typeof x === 'string')
                : undefined,
              customerNote: typeof meta.customerNote === 'string' ? meta.customerNote : undefined,
            })
          : billingEmail.customPlanOfferEmail({
              name,
              companyName: String(meta.companyName ?? ''),
              totalPaise: amountPaise,
              validityDays: typeof meta.validityDays === 'number' ? meta.validityDays : 30,
              cvUnlocks: typeof meta.cvUnlocks === 'number' ? meta.cvUnlocks : 0,
              seats: typeof meta.seats === 'number' ? meta.seats : 1,
              // A number the super-admin set, else unlimited (22 Nov 2026)
              searchResults: typeof meta.searchResults === 'number' ? meta.searchResults : null,
              offerExpiresAt:
                typeof meta.offerExpiresAt === 'string'
                  ? meta.offerExpiresAt
                  : new Date().toISOString(),
              acceptUrl: link,
              // 23 Nov 2026: "+ GST" prices, unlimited unlocks, what it includes, our note
              basePricePaise:
                typeof meta.basePricePaise === 'number' ? meta.basePricePaise : undefined,
              gstInclusive: meta.gstInclusive !== false,
              cvUnlocksUnlimited: meta.cvUnlocksUnlimited === true,
              inclusions: Array.isArray(meta.inclusions)
                ? meta.inclusions.filter((x): x is string => typeof x === 'string')
                : undefined,
              customerNote: typeof meta.customerNote === 'string' ? meta.customerNote : undefined,
            });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.customQuoteReadyWhatsapp(
          String(meta.companyName ?? ''),
          amountPaise,
          link
        );
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.FRAUD_ALERT: {
      const signal = String(meta.signal ?? 'UNKNOWN');
      const severity = String(meta.severity ?? 'MED');
      const e = billingEmail.fraudAlertEmail({
        signal,
        severity,
        userId: typeof meta.targetUserId === 'string' ? meta.targetUserId : null,
        orderId: typeof meta.orderId === 'string' ? meta.orderId : null,
        paymentId: typeof meta.paymentId === 'string' ? meta.paymentId : null,
        reviewUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.fraudAlertWhatsapp(signal, severity, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.QUOTE_RECEIVED: {
      // An Assisted Hiring quote (27 Nov 2026): its roles, and its own WhatsApp
      // (the approved `billing_quote_received` says "CV Enterprise")
      if (meta.kind === 'ASSISTED_HIRING') {
        const roles = emailRolesFrom(meta.roles);
        const e = quoteEmail.assistedHiringQuoteStaffEmail({
          companyName: String(meta.companyName ?? ''),
          contactPerson: String(meta.contactPerson ?? ''),
          email: String(meta.contactEmail ?? ''),
          phone: String(meta.contactPhone ?? ''),
          roles,
          timeline: typeof meta.timeline === 'string' ? meta.timeline : null,
          respondBy: typeof meta.respondBy === 'string' ? new Date(meta.respondBy) : null,
          reviewUrl: link,
        });
        if (emailDest) {
          out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
        }
        if (waDest) {
          const w = billingWa.assistedHiringQuoteSubmittedWhatsapp(
            String(meta.companyName ?? ''),
            String(meta.contactPerson ?? ''),
            roles.length,
            roles.reduce((n, r) => n + r.vacancies, 0),
            link
          );
          out.whatsappOptions = {
            to: waDest,
            templateName: w.templateName,
            languageCode: w.languageCode,
            components: w.components,
          };
        }
        break;
      }
      const e = billingEmail.quoteReceivedEmail({
        companyName: String(meta.companyName ?? ''),
        contactPerson: String(meta.contactPerson ?? ''),
        email: String(meta.contactEmail ?? ''),
        phone: String(meta.contactPhone ?? ''),
        hiringNeed: String(meta.hiringNeed ?? ''),
        cvCount: typeof meta.cvCount === 'number' ? meta.cvCount : 0,
        reviewUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.quoteReceivedWhatsapp(
          String(meta.companyName ?? ''),
          String(meta.contactPerson ?? ''),
          link
        );
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.UPGRADED: {
      const fromPlanName = String(meta.fromPlanName ?? 'previous plan');
      const prorationCreditPaise =
        typeof meta.prorationCreditPaise === 'number' ? meta.prorationCreditPaise : 0;
      const e = billingEmail.planUpgradedEmail({
        name,
        fromPlanName,
        toPlanName: planName,
        amountPaise,
        prorationCreditPaise,
        validUntil: validUntilStr,
        manageUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.planUpgradedWhatsapp(fromPlanName, planName, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.DOWNGRADED: {
      const fromPlanName = String(meta.fromPlanName ?? 'previous plan');
      const e = billingEmail.planDowngradedEmail({
        name,
        fromPlanName,
        toPlanName: planName,
        validUntil: validUntilStr,
        manageUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.planDowngradedWhatsapp(fromPlanName, planName, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.REFUND_REQUESTED: {
      const e = billingEmail.refundRequestReceivedEmail({
        name,
        planName,
        amountPaise,
        receiptNumber: String(meta.receiptNumber ?? ''),
        orderUrl: link,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        const w = billingWa.refundRequestedWhatsapp(planName, amountPaise, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    case BillingNotificationKind.REFUND_REJECTED: {
      const e = billingEmail.refundRequestRejectedEmail({
        name,
        planName,
        amountPaise,
        receiptNumber: String(meta.receiptNumber ?? ''),
        reviewNotes: typeof meta.reviewNotes === 'string' ? meta.reviewNotes : null,
        supportUrl: `${APP_URL}/contact`,
      });
      if (emailDest) {
        out.emailOptions = { to: emailDest, subject: e.subject, html: e.html, text: e.text };
      }
      if (waDest) {
        // The order page shows the review notes
        const w = billingWa.refundRejectedWhatsapp(planName, amountPaise, link);
        out.whatsappOptions = {
          to: waDest,
          templateName: w.templateName,
          languageCode: w.languageCode,
          components: w.components,
        };
      }
      break;
    }
    default:
      // Unknown kind — fallback to plain title/message
      break;
  }

  return out;
}
