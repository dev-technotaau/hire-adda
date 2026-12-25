/**
 * Nudges to verify the mobile number and switch on WhatsApp (2 Dec 2026).
 *
 * The phone number is optional at sign-up and isn't verified there (the
 * sign-up code goes to the email), and nothing asked about it again. Every
 * WhatsApp message needs a verified WhatsApp number (`isWhatsappVerified`), so
 * for most accounts the channel never came on.
 *
 * What's due, one step at a time:
 *  - mobile: 'add' (no number on the account) or 'verify' (one that isn't verified)
 *  - whatsapp: 'verify' once the mobile number is verified, unless WhatsApp is
 *    verified already or they opted out of WhatsApp updates (Settings,
 *    Notifications: a WaContact marked OPTED_OUT)
 *
 * The dashboard banner reads it (GET /auth/me/contact-reminders) and links to
 * the step's section of Settings. The hourly sweep sends ONE notice the day
 * after sign-up if either step is due, to the bell only: no email (the
 * owner's choice), no push (an onboarding nudge), and no WhatsApp (turning
 * WhatsApp on is the point of it). The bell's note is the record that it was
 * sent (notifications are never deleted): metadata { reminder: REMINDER }.
 */
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { normalizeWaPhone } from './whatsapp-contact.service';

export type MobileStep = 'add' | 'verify';

export interface ContactReminders {
  mobile: MobileStep | null;
  whatsapp: 'verify' | null;
}

export interface ContactFacts {
  role: Role | string;
  mobileNumber: string | null;
  isMobileVerified: boolean;
  isWhatsappVerified: boolean;
}

/** The notice's record in the bell */
export const CONTACT_REMINDER = 'contact-verification';

/** The most notices one run sends (it runs hourly) */
export const RUN_CAP = 500;

/** People who sign up themselves; never staff */
const ROLES = new Set<string>([Role.CANDIDATE, Role.EMPLOYER]);

const NOTHING_DUE: ContactReminders = { mobile: null, whatsapp: null };

/** What's due, from the account's own facts and whether it opted out of WhatsApp. */
export function contactStepsFor(facts: ContactFacts, whatsappOptedOut: boolean): ContactReminders {
  if (!ROLES.has(String(facts.role))) return NOTHING_DUE;
  if (!facts.mobileNumber?.trim()) return { mobile: 'add', whatsapp: null };
  if (!facts.isMobileVerified) return { mobile: 'verify', whatsapp: null };
  if (facts.isWhatsappVerified || whatsappOptedOut) return NOTHING_DUE;
  return { mobile: null, whatsapp: 'verify' };
}

/** They asked for no WhatsApp updates (the account's contact, or its number's) */
async function optedOutOfWhatsapp(
  userId: string,
  whatsappNumber: string | null,
  mobileNumber: string | null
): Promise<boolean> {
  const raw = whatsappNumber?.trim() || mobileNumber?.trim();
  const phone = raw ? normalizeWaPhone(raw) : null;
  const contact = await prisma.waContact.findFirst({
    where: {
      optInStatus: 'OPTED_OUT',
      OR: [{ userId }, ...(phone ? [{ phone }] : [])],
    },
    select: { id: true },
  });
  return contact !== null;
}

/** Only the WhatsApp step depends on the opt-out, so look it up only then. */
async function stepsWithOptOut(
  userId: string,
  facts: ContactFacts & { whatsappNumber: string | null }
): Promise<ContactReminders> {
  const steps = contactStepsFor(facts, false);
  if (steps.whatsapp === null) return steps;
  return (await optedOutOfWhatsapp(userId, facts.whatsappNumber, facts.mobileNumber))
    ? NOTHING_DUE
    : steps;
}

/** What's due for this account now (the dashboard banner). */
export async function contactRemindersFor(userId: string): Promise<ContactReminders> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      mobileNumber: true,
      isMobileVerified: true,
      isWhatsappVerified: true,
      whatsappNumber: true,
    },
  });
  if (!user) return NOTHING_DUE;
  return stepsWithOptOut(userId, user);
}

interface DueAccount extends ContactFacts {
  userId: string;
  whatsappNumber: string | null;
}

/**
 * Signed up a day to a week ago (the sweep's window: a day after sign-up, and
 * room for runs that didn't happen), something still undone, and never sent
 * the notice. Older accounts get the banner, not the notice.
 */
async function dueAccounts(limit: number): Promise<DueAccount[]> {
  return prisma.$queryRaw<DueAccount[]>`
    SELECT u.id AS "userId", u.role::text AS role, u."mobileNumber",
           u."isMobileVerified", u."isWhatsappVerified", u."whatsappNumber"
    FROM "User" u
    WHERE u.role IN ('CANDIDATE', 'EMPLOYER')
      AND u."isActive" AND NOT u."isSuspended" AND u."isEmailVerified"
      AND u."deletionRequestedAt" IS NULL
      AND u."createdAt" <= now() - interval '1 day'
      AND u."createdAt" > now() - interval '8 days'
      AND (NOT u."isMobileVerified" OR NOT u."isWhatsappVerified")
      AND NOT EXISTS (
        SELECT 1 FROM "Notification" n
        WHERE n."userId" = u.id AND n.category = 'account'
          AND n.metadata->>'reminder' = ${CONTACT_REMINDER}
      )
    ORDER BY u."createdAt" ASC
    LIMIT ${limit}
  `;
}

/** The hourly `remind-contact-verification` job. */
export async function remindContactVerification(
  opts: { limit?: number } = {}
): Promise<{ due: number; reminded: number }> {
  const due = await dueAccounts(Math.min(opts.limit ?? RUN_CAP, RUN_CAP));
  if (due.length === 0) return { due: 0, reminded: 0 };
  const { notificationService } = await import('./notification.service');
  let reminded = 0;
  for (const account of due) {
    try {
      const steps = await stepsWithOptOut(account.userId, account);
      // Only WhatsApp was left, and they opted out of it
      if (!steps.mobile && !steps.whatsapp) continue;
      await notificationService.notifyContactVerification(account.userId, account.role, steps);
      reminded += 1;
    } catch (err) {
      logger.warn('Contact verification notice not sent', {
        userId: account.userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { due: due.length, reminded };
}
