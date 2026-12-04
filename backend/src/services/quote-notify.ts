/**
 * Telling a quote's customer (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A quote's customer is a guest (only the email and phone they typed) or an
 * account. What they hear, for both kinds of quote:
 * - their quote arrived (there was nothing before): an email to the address
 *   on the form; an account also gets in-app, push and WhatsApp (its verified
 *   number only, never the number typed on the form);
 * - an offer, when they are a guest: an email asking them to sign up (or in)
 *   with that address, where the offer waits. An account gets the billing
 *   notification instead (quote.service notifyEmployerOfOffer);
 * - an offer ending within a day, and one that ended unpaid.
 *
 * Nothing here throws: a notice failing never undoes what it reports.
 */
import type { CustomPlanOffer, QuoteRequest } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import type { EmailTemplate } from '../types/notification-templates';
import {
  assistedHiringOfferEmail,
  cvEnterpriseGuestOfferEmail,
  offerExpiredEmail,
  offerExpiringEmail,
  quoteReceivedCustomerEmail,
  type QuoteEmailRole,
  type QuoteKindName,
} from '../templates/email/quotes';
import { quoteRequestReceivedWhatsapp, quoteValidUntilWhatsapp } from '../templates/whatsapp';
import {
  readOfferRoles,
  readRequirements,
  roleDetail,
  totalProfiles,
  totalVacancies,
} from './assisted-hiring-roles';
import { istDate } from '../utils/ist-time';

const BILLING_CATEGORY = 'billing';

const base = () => (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/+$/, '');

/** The quote's page (an account's) */
export const quotePagePath = (quoteId: string) => `/billing/quote/${quoteId}`;

/** Sign-up for a guest, back to the quote once the account has it */
const guestSignupUrl = (quoteId: string) =>
  `${base()}/auth/register/employer?redirect=${encodeURIComponent(quotePagePath(quoteId))}`;

export const KIND_LABEL: Record<QuoteKindName, string> = {
  CV_ENTERPRISE: 'CV Enterprise',
  ASSISTED_HIRING: 'Assisted Hiring',
};

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;

async function queueEmail(to: string, template: EmailTemplate): Promise<void> {
  try {
    const { emailQueue } = await import('../jobs/email.queue');
    await emailQueue.add('send-email', {
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });
  } catch (err) {
    logger.error('Quote email not queued', {
      subject: template.subject,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** An in-app note, pushed to the person's browsers and devices. Never throws. */
async function inAppAndPush(args: {
  userId: string;
  title: string;
  message: string;
  link: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING';
  metadata: Record<string, unknown>;
}): Promise<void> {
  try {
    const { notificationService } = await import('./notification.service');
    await notificationService.send({
      userId: args.userId,
      title: args.title,
      message: args.message,
      type: args.type ?? 'INFO',
      category: BILLING_CATEGORY,
      link: args.link,
      metadata: args.metadata,
      channels: ['in_app', 'fcm', 'web_push'],
    });
  } catch (err) {
    logger.warn('Quote in-app note not sent', {
      userId: args.userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** The account a quote is on, if it can still be told something */
async function accountOf(userId: string | null) {
  if (!userId) return null;
  const user = await prisma.user
    .findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        isEmailVerified: true,
        isActive: true,
        isSuspended: true,
      },
    })
    .catch(() => null);
  return user && user.isActive && !user.isSuspended ? user : null;
}

/** The roles of an Assisted Hiring quote, as the emails list them */
export function quoteEmailRoles(requirements: unknown): QuoteEmailRole[] {
  return (readRequirements(requirements)?.roles ?? []).map((r) => ({
    title: r.title,
    vacancies: r.vacancies,
    detail: roleDetail(r) || null,
  }));
}

/** Roles a notification's metadata carries (`QuoteEmailRole`s), read back */
export function emailRolesFrom(value: unknown): QuoteEmailRole[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (r): r is { title: string; vacancies: number; detail?: unknown; profiles?: unknown } =>
        Boolean(r) &&
        typeof r === 'object' &&
        typeof (r as { title?: unknown }).title === 'string' &&
        typeof (r as { vacancies?: unknown }).vacancies === 'number'
    )
    .map((r) => ({
      title: r.title,
      vacancies: r.vacancies,
      detail: typeof r.detail === 'string' ? r.detail : null,
      ...(typeof r.profiles === 'number' ? { profiles: r.profiles } : {}),
    }));
}

/** The roles an Assisted Hiring offer sells, as the emails list them */
export function offerEmailRoles(hiringRoles: unknown): QuoteEmailRole[] {
  return readOfferRoles(hiringRoles).map((r) => ({
    title: r.title,
    vacancies: r.vacancies,
    profiles: r.profilesCommitted,
    detail: roleDetail(r) || null,
  }));
}

// ── The quote arrived ─────────────────────────────────────────────────

/**
 * Confirm a quote to its customer: the email to the address on the form,
 * and for an account (the one it is on, and whoever on its team sent it) an
 * in-app note, push and WhatsApp.
 */
/** The quote's address is the sender's own confirmed account email */
async function sendersOwnAddress(quote: QuoteRequest, submittedById: string | null) {
  if (!submittedById) return false;
  const user = await prisma.user.findUnique({
    where: { id: submittedById },
    select: { email: true, isEmailVerified: true },
  });
  return Boolean(
    user?.isEmailVerified && user.email.trim().toLowerCase() === quote.email.trim().toLowerCase()
  );
}

/** Another quote with this address came in within the day (it was told then) */
async function confirmedLately(quote: QuoteRequest): Promise<boolean> {
  const earlier = await prisma.quoteRequest.count({
    where: {
      id: { not: quote.id },
      email: { equals: quote.email.trim(), mode: 'insensitive' },
      createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    },
  });
  return earlier > 0;
}

export async function confirmQuoteReceived(
  quote: QuoteRequest,
  opts: { submittedById?: string | null } = {}
): Promise<void> {
  try {
    const kind = quote.kind as QuoteKindName;
    const signedIn = Boolean(quote.userId);
    const roles = kind === 'ASSISTED_HIRING' ? quoteEmailRoles(quote.requirements) : [];
    // The form is public: anyone can type any address (27 Nov 2026). Only an
    // address the sender proved (their account's confirmed email) gets what
    // was typed read back; any other gets a plain notice, once a day at most,
    // so the form can't send our mail with someone's words to a stranger.
    const own = await sendersOwnAddress(quote, opts.submittedById ?? null);
    const sendEmail = own || !(await confirmedLately(quote));
    const summary =
      kind === 'CV_ENTERPRISE'
        ? [
            quote.requiredCvCount
              ? `CVs needed: ${quote.requiredCvCount.toLocaleString('en-IN')}`
              : null,
            quote.expectedSeats ? `Team seats: ${quote.expectedSeats}` : null,
            quote.validityDays ? `For ${quote.validityDays} days` : null,
          ]
            .filter(Boolean)
            .join(' · ') || null
        : null;
    if (sendEmail) {
      await queueEmail(
        quote.email,
        quoteReceivedCustomerEmail({
          kind,
          name: quote.contactPerson,
          companyName: quote.companyName,
          url: signedIn ? `${base()}${quotePagePath(quote.id)}` : guestSignupUrl(quote.id),
          signedIn,
          email: quote.email,
          roles,
          summary,
          respondBy: quote.slaDueAt,
          plain: !own,
        })
      );
    }

    const people = [...new Set([quote.userId, opts.submittedById].filter(Boolean) as string[])];
    if (people.length === 0) return;
    const what =
      kind === 'ASSISTED_HIRING' && roles.length
        ? `${roles.length} ${roles.length === 1 ? 'role' : 'roles'}, ${totalVacancies(roles)} ${totalVacancies(roles) === 1 ? 'vacancy' : 'vacancies'}`
        : null;
    const by = istDate(quote.slaDueAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000));
    const { notificationService } = await import('./notification.service');
    for (const userId of people) {
      await inAppAndPush({
        userId,
        title: `We have your ${KIND_LABEL[kind]} quote request`,
        message: `${what ? `${what}. ` : ''}Our team will send you a custom offer by ${by}.`,
        link: quotePagePath(quote.id),
        type: 'SUCCESS',
        metadata: { quoteRequestId: quote.id, kind },
      });
      await notificationService
        .sendWhatsappTemplate(
          userId,
          quoteRequestReceivedWhatsapp(
            KIND_LABEL[kind],
            quote.companyName,
            by,
            `${base()}${quotePagePath(quote.id)}`
          ),
          { category: BILLING_CATEGORY, method: 'quoteReceived' }
        )
        .catch(() => false);
    }
  } catch (err) {
    logger.warn('Quote confirmation not sent', {
      quoteId: quote.id,
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── An offer, for a guest ─────────────────────────────────────────────

/**
 * A guest's offer: emailed to the quote's address, with the way to sign up
 * (or in) with it, which links the quote and its offer to the account. Until
 * 27 Nov 2026 a guest heard nothing about their offer.
 */
export async function emailGuestOffer(
  quote: Pick<QuoteRequest, 'id' | 'kind' | 'email' | 'contactPerson' | 'companyName'>,
  offer: Pick<
    CustomPlanOffer,
    'basePricePaise' | 'gstInclusive' | 'validityDays' | 'expiresAt' | 'hiringRoles'
  > & { totalPaise: number },
  extra: { inclusions: string[]; customerNote: string | null }
): Promise<void> {
  try {
    const url = guestSignupUrl(quote.id);
    const template =
      quote.kind === 'ASSISTED_HIRING'
        ? assistedHiringOfferEmail({
            name: quote.contactPerson,
            companyName: quote.companyName,
            totalPaise: offer.totalPaise,
            basePricePaise: offer.basePricePaise,
            gstInclusive: offer.gstInclusive,
            validityDays: offer.validityDays,
            roles: offerEmailRoles(offer.hiringRoles),
            offerExpiresAt: offer.expiresAt,
            acceptUrl: url,
            inclusions: extra.inclusions,
            customerNote: extra.customerNote,
            guestEmail: quote.email,
          })
        : cvEnterpriseGuestOfferEmail({
            name: quote.contactPerson,
            companyName: quote.companyName,
            totalPaise: offer.totalPaise,
            offerExpiresAt: offer.expiresAt,
            signupUrl: url,
            email: quote.email,
            inclusions: extra.inclusions,
            customerNote: extra.customerNote,
          });
    await queueEmail(quote.email, template);
  } catch (err) {
    logger.warn('Guest offer email not sent', {
      quoteId: quote.id,
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── An offer ending, and ended ────────────────────────────────────────

type QuoteForNotice = Pick<
  QuoteRequest,
  'id' | 'kind' | 'userId' | 'email' | 'contactPerson' | 'companyName'
>;

/** Where an offer notice goes: the account's verified email, else the quote's */
async function noticeTarget(quote: QuoteForNotice) {
  const account = await accountOf(quote.userId);
  return {
    account,
    email: account?.isEmailVerified ? account.email : quote.email,
    name: account?.firstName || quote.contactPerson,
    url: account ? `${base()}${quotePagePath(quote.id)}` : guestSignupUrl(quote.id),
  };
}

/** An offer ends within a day: accept (or pay) before then */
export async function remindOfferExpiring(
  quote: QuoteForNotice,
  offer: Pick<
    CustomPlanOffer,
    'id' | 'expiresAt' | 'status' | 'basePricePaise' | 'gstInclusive'
  > & {
    totalPaise: number;
  }
): Promise<void> {
  if (!offer.expiresAt) return;
  try {
    const kind = quote.kind as QuoteKindName;
    const accepted = offer.status === 'ACCEPTED';
    const target = await noticeTarget(quote);
    await queueEmail(
      target.email,
      offerExpiringEmail({
        kind,
        name: target.name,
        companyName: quote.companyName,
        totalPaise: offer.totalPaise,
        expiresAt: offer.expiresAt,
        url: target.url,
        accepted,
      })
    );
    if (!target.account) return;
    const ends = istDate(offer.expiresAt);
    await inAppAndPush({
      userId: target.account.id,
      title: `Your ${KIND_LABEL[kind]} offer ends ${ends}`,
      message: `${rupees(offer.totalPaise)}. ${accepted ? 'Complete the payment' : 'Accept and pay'} before it ends.`,
      link: quotePagePath(quote.id),
      type: 'WARNING',
      metadata: { quoteRequestId: quote.id, offerId: offer.id, kind },
    });
    const { notificationService } = await import('./notification.service');
    await notificationService
      .sendWhatsappTemplate(
        target.account.id,
        quoteValidUntilWhatsapp(quote.companyName, ends, `${base()}${quotePagePath(quote.id)}`),
        { category: BILLING_CATEGORY, method: 'offerExpiring' }
      )
      .catch(() => false);
  } catch (err) {
    logger.warn('Offer expiry reminder not sent', {
      offerId: offer.id,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** An offer ended unpaid: ask us for a new one */
export async function tellOfferExpired(
  quote: QuoteForNotice,
  offer: Pick<CustomPlanOffer, 'id'>
): Promise<void> {
  try {
    const kind = quote.kind as QuoteKindName;
    const target = await noticeTarget(quote);
    await queueEmail(
      target.email,
      offerExpiredEmail({
        kind,
        name: target.name,
        companyName: quote.companyName,
        url: target.url,
      })
    );
    if (!target.account) return;
    await inAppAndPush({
      userId: target.account.id,
      title: `Your ${KIND_LABEL[kind]} offer has ended`,
      message: 'It ended before it was paid. Still hiring? Ask us for a new offer.',
      link: quotePagePath(quote.id),
      metadata: { quoteRequestId: quote.id, offerId: offer.id, kind },
    });
  } catch (err) {
    logger.warn('Offer expired notice not sent', {
      offerId: offer.id,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** For the staff alert and the offer notification: an AH offer's totals */
export function offerTotals(hiringRoles: unknown) {
  const roles = readOfferRoles(hiringRoles);
  return {
    roles: roles.length,
    vacancies: totalVacancies(roles),
    profiles: totalProfiles(roles),
  };
}
