/**
 * Employers who signed up but never finished setting up their company
 * (13 Nov 2026). After the onboarding emails of day 1, 3 and 7
 * (jobs/onboarding-drip.worker.ts) nothing reached them again: 6 of the 8
 * employer accounts then had stopped at the first onboarding step.
 *
 * Unfinished: what onboarding asks before it lets anyone finish or skip
 * (frontend app/employer/onboarding MUST_COMPLETE_BEFORE_SKIP) is missing:
 * no company at all, no account type (or, for a company, no hiring type), no
 * industry, or no PAN. Anyone on another company's team, or asking to join
 * one, isn't theirs to set up and is left out.
 *
 * Reminded from the 8th day after sign-up (after the day-7 email), then a
 * week apart, at most MAX_REMINDERS times, by email and in the bell
 * (templates/email/onboarding.ts employerOnboardingReminder). The bell's note
 * is the record of what was sent (notifications are never deleted):
 * metadata { reminder: 'employer-onboarding', n }.
 *
 * Mail leaves from our own server, whose host has suspended it twice for
 * "botnet" traffic (a third time is permanent): at most DAILY_CAP a day, the
 * oldest sign-ups first, a few seconds apart.
 */
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { employerOnboardingReminder } from '../templates/email/onboarding';
import { companyRegistrationStatusWhatsapp } from '../templates/whatsapp';

/** The most reminders sent in one day */
export const DAILY_CAP = 50;
/** The most reminders one employer gets */
export const MAX_REMINDERS = 4;
/** Between two sends */
const GAP_MS = 3_000;
const REMINDER = 'employer-onboarding';

interface UnfinishedEmployer {
  userId: string;
  email: string;
  firstName: string | null;
  companyName: string | null;
  hasCompany: boolean;
  accountType: string | null;
  hiringType: string | null;
  hasIndustry: boolean;
  hasPan: boolean;
  /** Reminders sent so far */
  sent: number;
  /** Their WhatsApp number, when they verified one (else null) */
  whatsappTo: string | null;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What their set-up still lacks, in the words the email uses */
export function missingSteps(e: {
  hasCompany: boolean;
  accountType: string | null;
  hiringType: string | null;
  hasIndustry: boolean;
  hasPan: boolean;
}): string[] {
  if (!e.hasCompany) return ["Your company's details"];
  const missing: string[] = [];
  if (!e.accountType) {
    missing.push('Your account type: a company or business, or an individual or proprietor');
  } else if (e.accountType === 'COMPANY' && !e.hiringType) {
    missing.push('Who you hire for: your own company, or clients');
  }
  if (!e.hasIndustry) missing.push('Your industry');
  if (!e.hasPan) missing.push('Your PAN');
  return missing;
}

/** The same in a few words, for the WhatsApp notice: "industry and PAN" */
export function missingInShort(e: {
  hasCompany: boolean;
  accountType: string | null;
  hiringType: string | null;
  hasIndustry: boolean;
  hasPan: boolean;
}): string {
  if (!e.hasCompany) return 'company name and details';
  const parts: string[] = [];
  if (!e.accountType) parts.push('account type');
  else if (e.accountType === 'COMPANY' && !e.hiringType) parts.push('hiring type');
  if (!e.hasIndustry) parts.push('industry');
  if (!e.hasPan) parts.push('PAN');
  if (parts.length === 0) return 'company details';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** The employers due a reminder today, oldest sign-ups first */
async function dueEmployers(limit: number): Promise<UnfinishedEmployer[]> {
  return prisma.$queryRaw<UnfinishedEmployer[]>`
    WITH unfinished AS (
      SELECT u.id AS "userId", u.email, u."firstName", u."createdAt",
             CASE WHEN u."isWhatsappVerified"
                  THEN COALESCE(NULLIF(u."whatsappNumber", ''), NULLIF(u."mobileNumber", ''))
             END AS "whatsappTo",
             cp."companyName",
             (cp.id IS NOT NULL) AS "hasCompany",
             cp."accountType"::text AS "accountType",
             cp."hiringType"::text AS "hiringType",
             (cp.industry IS NOT NULL AND cp.industry <> '') AS "hasIndustry",
             (cp."panNumber" IS NOT NULL AND cp."panNumber" <> '') AS "hasPan",
             (SELECT count(*)::int FROM "Notification" n
               WHERE n."userId" = u.id AND n.category = 'onboarding'
                 AND n.metadata->>'reminder' = ${REMINDER}) AS sent
      FROM "User" u
      LEFT JOIN "CompanyProfile" cp ON cp."userId" = u.id
      WHERE u.role = 'EMPLOYER'
        AND u."isActive" AND NOT u."isSuspended" AND u."isEmailVerified"
        AND u."deletionRequestedAt" IS NULL
        AND u.email IS NOT NULL AND u.email <> ''
        AND u."createdAt" <= now() - interval '8 days'
        AND NOT EXISTS (
          SELECT 1 FROM "EmployerTeamMember" tm
          WHERE tm."userId" = u.id AND tm.status IN ('ACTIVE', 'SUSPENDED')
        )
        AND NOT EXISTS (
          SELECT 1 FROM "CompanyJoinRequest" jr
          WHERE jr."requesterUserId" = u.id AND jr.status = 'PENDING'
        )
        AND (
          cp.id IS NULL
          OR cp."accountType" IS NULL
          OR (cp."accountType" = 'COMPANY' AND cp."hiringType" IS NULL)
          OR cp.industry IS NULL OR cp.industry = ''
          OR cp."panNumber" IS NULL OR cp."panNumber" = ''
        )
        AND NOT EXISTS (
          SELECT 1 FROM "Notification" n
          WHERE n."userId" = u.id AND n.category = 'onboarding'
            AND n.metadata->>'reminder' = ${REMINDER}
            AND n."createdAt" > now() - interval '7 days'
        )
    )
    SELECT "userId", email, "firstName", "companyName", "hasCompany", "accountType",
           "hiringType", "hasIndustry", "hasPan", sent, "whatsappTo"
    FROM unfinished
    WHERE sent < ${MAX_REMINDERS}
    ORDER BY "createdAt" ASC
    LIMIT ${limit}
  `;
}

/**
 * Remind the employers due today (the daily `remind-unfinished-employer-onboarding`
 * job). `gapMs`: the wait between sends.
 */
export async function remindUnfinishedEmployers(
  opts: { limit?: number; gapMs?: number } = {}
): Promise<{ reminded: number; due: number }> {
  const due = await dueEmployers(Math.min(opts.limit ?? DAILY_CAP, DAILY_CAP));
  if (due.length === 0) return { reminded: 0, due: 0 };
  const { notificationService } = await import('./notification.service');
  const gap = opts.gapMs ?? GAP_MS;
  let reminded = 0;
  for (const [i, employer] of due.entries()) {
    if (i > 0 && gap > 0) await pause(gap);
    try {
      const n = employer.sent + 1;
      const missing = missingSteps(employer);
      const companyName = employer.companyName?.trim() || null;
      const email = employerOnboardingReminder({
        name: employer.firstName?.trim() || 'there',
        companyName,
        missing,
        last: n >= MAX_REMINDERS,
      });
      // WhatsApp with the first and the last reminder only, to a verified number
      // (the notification service applies their settings and the inbox's opt-outs)
      const wa =
        employer.whatsappTo && (n === 1 || n >= MAX_REMINDERS)
          ? companyRegistrationStatusWhatsapp(
              // "Company: not added yet" in the template's record
              companyName ?? 'not added yet',
              missingInShort(employer),
              '/employer/onboarding'
            )
          : null;
      await notificationService.send({
        userId: employer.userId,
        title: companyName ? `Finish setting up ${companyName}` : 'Finish setting up your company',
        message: `Still to add: ${missing.join('; ')}. It takes a few minutes.`,
        type: 'INFO',
        category: 'onboarding',
        link: '/employer/onboarding',
        metadata: { reminder: REMINDER, n },
        channels: wa ? ['in_app', 'email', 'whatsapp'] : ['in_app', 'email'],
        emailOptions: {
          to: employer.email,
          subject: email.subject,
          html: email.html,
          text: email.text,
        },
        ...(wa && employer.whatsappTo
          ? {
              whatsappOptions: {
                to: employer.whatsappTo,
                templateName: wa.templateName,
                components: wa.components,
              },
            }
          : {}),
      });
      reminded += 1;
    } catch (err) {
      logger.warn('Employer onboarding reminder not sent', {
        userId: employer.userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { reminded, due: due.length };
}
