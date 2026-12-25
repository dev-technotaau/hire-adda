/**
 * Candidates whose profile hasn't changed in a year or more and who no
 * longer sign in (12 Nov 2026): reminded once at each full year untouched,
 * "Your Hire Adda profile hasn't been updated in 2 years", by email and in
 * the bell (templates/email/onboarding.ts untouchedProfileReminder).
 *
 * Who still signs in (in the last 30 days) is the stale-profile reminder's
 * (jobs/stale-profile.worker.ts, every 90 days), which now also says how
 * long. Nobody gets this within 90 days of a reminder of either kind.
 *
 * Mail leaves from our own server, whose host has suspended it twice for
 * "botnet" traffic (a third time is permanent): at most DAILY_CAP a day,
 * the oldest profiles first, a few seconds apart.
 *
 * The bell's note is the record of what was sent (notifications are never
 * deleted): metadata { reminder: 'untouched-profile', untouchedYears }.
 * Nothing is written to the profile: its updatedAt is what's measured.
 */
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { untouchedProfileReminder } from '../templates/email/onboarding';
import { profileLastUpdatedWhatsapp } from '../templates/whatsapp';
import { istDate } from '../utils/ist-time';

/** The most reminders sent in one day */
export const DAILY_CAP = 50;
/** Between two sends */
const GAP_MS = 3_000;
const REMINDER = 'untouched-profile';
/** The stale-profile reminder's in-app title, before its notes carried metadata */
const LEGACY_STALE_TITLE = 'Keep your profile up to date';

interface UntouchedProfile {
  userId: string;
  updatedAt: Date;
  firstName: string | null;
  email: string;
  years: number;
  /** Their WhatsApp number, when they verified one (else null) */
  whatsappTo: string | null;
}

/** "a year", "2 years" */
const yearsWord = (years: number) => (years <= 1 ? 'a year' : `${years} years`);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The profiles due a reminder: a year or more untouched, the account active,
 * not suspended and its email confirmed, not signed in for 30 days, not yet
 * reminded at this year's mark, and no profile reminder in 90 days.
 */
async function dueProfiles(limit: number): Promise<UntouchedProfile[]> {
  return prisma.$queryRaw<UntouchedProfile[]>`
    SELECT d."userId", d."updatedAt", d."firstName", d.email, d.years, d."whatsappTo"
    FROM (
      SELECT cp."userId", cp."updatedAt", u."firstName", u.email,
             CASE WHEN u."isWhatsappVerified"
                  THEN COALESCE(NULLIF(u."whatsappNumber", ''), NULLIF(u."mobileNumber", ''))
             END AS "whatsappTo",
             floor(extract(epoch FROM (now() - cp."updatedAt")) / 31536000)::int AS years
      FROM "CandidateProfile" cp
      JOIN "User" u ON u.id = cp."userId"
      WHERE u.role = 'CANDIDATE'
        AND u."isActive" AND NOT u."isSuspended" AND u."isEmailVerified"
        AND u."deletionRequestedAt" IS NULL
        AND u.email IS NOT NULL AND u.email <> ''
        AND cp."updatedAt" <= now() - interval '365 days'
        AND (u."lastActiveAt" IS NULL OR u."lastActiveAt" < now() - interval '30 days')
    ) d
    WHERE NOT EXISTS (
      SELECT 1 FROM "Notification" n
      WHERE n."userId" = d."userId" AND n.category = 'profile'
        AND (
          (n.metadata->>'reminder' = ${REMINDER} AND n.metadata->>'untouchedYears' = d.years::text)
          OR (
            n."createdAt" > now() - interval '90 days'
            AND (n.metadata->>'reminder' IN (${REMINDER}, 'stale-profile') OR n.title = ${LEGACY_STALE_TITLE})
          )
        )
    )
    ORDER BY d."updatedAt" ASC
    LIMIT ${limit}
  `;
}

/**
 * Remind the profiles due today (the daily `remind-untouched-profiles` job).
 * `gapMs`: the wait between sends. Returns how many were reminded.
 */
export async function remindUntouchedProfiles(
  opts: { limit?: number; gapMs?: number } = {}
): Promise<{ reminded: number; due: number }> {
  const due = await dueProfiles(Math.min(opts.limit ?? DAILY_CAP, DAILY_CAP));
  if (due.length === 0) return { reminded: 0, due: 0 };
  const { notificationService } = await import('./notification.service');
  const gap = opts.gapMs ?? GAP_MS;
  let reminded = 0;
  for (const [i, profile] of due.entries()) {
    if (i > 0 && gap > 0) await pause(gap);
    try {
      const years = Math.max(1, profile.years);
      const name = profile.firstName?.trim() || 'there';
      const email = untouchedProfileReminder({ name, years, lastUpdated: profile.updatedAt });
      // WhatsApp too, to a number they verified (the notification service applies
      // their settings and the inbox's opt-outs; it needs Meta's approval first)
      const wa = profile.whatsappTo
        ? profileLastUpdatedWhatsapp(istDate(profile.updatedAt), '/candidate/profile')
        : null;
      await notificationService.send({
        userId: profile.userId,
        title: `Your profile hasn't been updated in ${yearsWord(years)}`,
        message: `Employers still see what you last saved on ${istDate(profile.updatedAt)}. Update your job, skills and resume so the right searches find you.`,
        type: 'INFO',
        category: 'profile',
        link: '/candidate/profile',
        metadata: {
          reminder: REMINDER,
          untouchedYears: years,
          lastUpdated: profile.updatedAt.toISOString(),
        },
        channels: wa ? ['in_app', 'email', 'whatsapp'] : ['in_app', 'email'],
        emailOptions: {
          to: profile.email,
          subject: email.subject,
          html: email.html,
          text: email.text,
        },
        ...(wa && profile.whatsappTo
          ? {
              whatsappOptions: {
                to: profile.whatsappTo,
                templateName: wa.templateName,
                components: wa.components,
              },
            }
          : {}),
      });
      reminded += 1;
    } catch (err) {
      logger.warn('Untouched profile reminder not sent', {
        userId: profile.userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { reminded, due: due.length };
}
