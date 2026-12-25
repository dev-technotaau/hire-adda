import { prisma } from '../config/prisma';
import logger from '../config/logger';

/**
 * Policy layer for RECURRING notifications (digests, nudges, recommendations).
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * `notificationService.filterByPreferences` already answers "may I use this
 * CHANNEL for this user". That is necessary but not sufficient for scheduled
 * sends, which differ from event-driven ones in three ways:
 *
 *   1. **Cadence is per-category, not per-channel.** "Weekly job
 *      recommendations, but never a profile-view digest" is a normal request
 *      and cannot be expressed with channel booleans alone.
 *   2. **Timing matters.** A 09:00 cron is 03:30 for a user who set their
 *      timezone to something else; transactional mail can ignore that,
 *      marketing mail cannot.
 *   3. **They compound.** Alerts, matches and digests are separate senders
 *      with no knowledge of each other. Ship five recurring senders with no
 *      shared budget and a candidate can receive four messages before
 *      breakfast — which is how you train people to mute you, and on
 *      WhatsApp how you get the sender blocked for frequency.
 *
 * Every recurring sender asks `canSend()` before doing work — except job
 * alerts, which users configure themselves (frequency included) and so only
 * take the quiet-hours check, `inQuietHoursFor()`. Event-driven and security
 * notifications never come through here.
 *
 * ── Storage ──
 * Preferences live in the existing `notificationPreferences` JSON on
 * CandidateProfile / CompanyProfile, under a `digests` key, so nothing needs a
 * migration and old rows keep working. Absent = default, which is ON at the
 * documented cadence — opt-OUT, matching the rest of the system.
 */

export type DigestCadence = 'DAILY' | 'WEEKLY' | 'OFF';

/** Every recurring notification class. The key is what callers pass to `canSend`. */
export const DIGEST_CATEGORIES = {
  /** Candidate: "Jobs for you" — the scored recommendation digest. */
  job_recommendations: { audience: 'CANDIDATE', default: 'WEEKLY' },
  /** Candidate: companies they follow just posted. */
  followed_company_jobs: { audience: 'CANDIDATE', default: 'WEEKLY' },
  /** Candidate: "N recruiters viewed your profile". */
  profile_views: { audience: 'CANDIDATE', default: 'WEEKLY' },
  /** Candidate: saved jobs about to close. */
  saved_jobs_closing: { audience: 'CANDIDATE', default: 'DAILY' },
  /**
   * Candidate: "new jobs match your profile" — the coalesced match digest
   * (matching.worker.ts), fed by new postings and by profile edits. Event-
   * triggered, so the cadence is a daily cap (task 0.8): without it a stream
   * of new jobs (external ones above all) could send one every 10 minutes.
   */
  job_match: { audience: 'CANDIDATE', default: 'DAILY' },
  /**
   * Candidate: "more roles like the one you applied to".
   * Event-TRIGGERED but policy-gated, and the cadence acts as a rate limit —
   * someone who applies to ten jobs in an afternoon gets one follow-up, not
   * ten. WEEKLY default for exactly that reason.
   */
  similar_jobs: { audience: 'CANDIDATE', default: 'WEEKLY' },
  /** Employer: new candidates matching their open roles. */
  candidate_recommendations: { audience: 'EMPLOYER', default: 'WEEKLY' },
  /** Employer: applications sitting unreviewed. */
  applications_awaiting: { audience: 'EMPLOYER', default: 'DAILY' },
  /** Employer: saved CV-database searches with new hits. */
  cv_search_alerts: { audience: 'EMPLOYER', default: 'WEEKLY' },
} as const;

export type DigestCategory = keyof typeof DIGEST_CATEGORIES;

/**
 * Ceiling on recurring messages per user per rolling 24h, across ALL digest
 * categories. Event-driven and security notifications do not count and are
 * never blocked by it.
 */
const DAILY_RECURRING_CAP = Number(process.env.DIGEST_DAILY_CAP ?? 2);

/** Default quiet window in the user's local time — no marketing-class sends. */
const DEFAULT_QUIET_START = 21; // 21:00
const DEFAULT_QUIET_END = 8; // 08:00

/**
 * The clock quiet hours are read on when a user hasn't saved a timezone —
 * which is most users, since settings only save one when it's edited. Never
 * the server's own clock: the backend runs in UTC, where 21:00–08:00 is
 * 02:30–13:30 in India.
 */
const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/**
 * How long after the last send a DAILY / WEEKLY sender is due again. Slightly
 * under a full day / week so a cron that starts a few minutes early does not
 * skip an entire cycle. Exported so other recurring senders (job alerts) use
 * the same tolerance.
 */
export const DUE_AFTER_MS = {
  DAILY: 22 * 3600_000,
  WEEKLY: 6.5 * 24 * 3600_000,
} as const;

interface DigestPrefs {
  digests?: Partial<Record<DigestCategory, DigestCadence>>;
  quietHours?: { start?: number; end?: number; enabled?: boolean };
  timezone?: string;
}

export interface DigestDecision {
  ok: boolean;
  /** Machine-readable reason, for logging and for the ops dashboard. */
  reason?:
    | 'opted_out'
    | 'not_due'
    | 'quiet_hours'
    | 'rate_capped'
    | 'no_profile'
    /** They asked for the account to be deleted: only what concerns that reaches them */
    | 'account_closing';
  /**
   * When a held send could go instead: when the cadence makes it due, when
   * quiet hours end, or when the daily budget frees a slot. Event-triggered
   * senders reschedule for it; cron senders just wait for their next tick.
   */
  retryAt?: Date;
}

/** The first moment after `now` (to the hour) outside the user's quiet window. */
function quietWindowEnds(prefs: DigestPrefs, now: Date): Date {
  for (let h = 1; h <= 24; h++) {
    const at = new Date(now.getTime() + h * 3600_000);
    if (!inQuietHours(prefs, at)) return at;
  }
  return new Date(now.getTime() + 24 * 3600_000);
}

/** Read the digest block out of the role-appropriate profile. */
async function loadPrefs(
  userId: string
): Promise<{ prefs: DigestPrefs; role: string; closing: boolean } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, deletionRequestedAt: true },
  });
  if (!user) return null;

  let raw: unknown = null;
  if (user.role === 'CANDIDATE') {
    const p = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { notificationPreferences: true },
    });
    raw = p?.notificationPreferences ?? null;
  } else if (user.role === 'EMPLOYER') {
    // The owner's are the company's; a team member has their own
    const { employerNotificationPreferences } = await import('./employer-context.service');
    raw = await employerNotificationPreferences(userId);
  }
  return {
    prefs: (raw as DigestPrefs) ?? {},
    role: user.role,
    closing: Boolean(user.deletionRequestedAt),
  };
}

/** The cadence this user has chosen for a category, or its documented default. */
export function resolveCadence(prefs: DigestPrefs, category: DigestCategory): DigestCadence {
  const chosen = prefs.digests?.[category];
  if (chosen === 'DAILY' || chosen === 'WEEKLY' || chosen === 'OFF') return chosen;
  return DIGEST_CATEGORIES[category].default as DigestCadence;
}

/** True when `now` falls inside the user's quiet window (local hours). */
export function inQuietHours(prefs: DigestPrefs, now = new Date()): boolean {
  if (prefs.quietHours?.enabled === false) return false;
  const start = prefs.quietHours?.start ?? DEFAULT_QUIET_START;
  const end = prefs.quietHours?.end ?? DEFAULT_QUIET_END;

  const hourIn = (timeZone: string) =>
    Number(
      new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone }).format(now)
    );
  let hour: number;
  try {
    // The user's own timezone when we know it — a 09:00 IST cron is the middle
    // of the night for a candidate who moved to another region.
    hour = hourIn(prefs.timezone || DEFAULT_TIMEZONE);
  } catch {
    hour = hourIn(DEFAULT_TIMEZONE);
  }

  // Windows that cross midnight (21:00 → 08:00) are the normal case.
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

/**
 * Quiet hours for a recurring sender that isn't a digest category: job alerts.
 * The user set those up and picked their frequency, so per-category cadence and
 * the shared daily cap don't apply — but a 2 a.m. message still shouldn't go
 * out. Fails OPEN, unlike `canSend`: these were asked for, so a lookup error
 * shouldn't silently hold them back.
 */
export async function inQuietHoursFor(userId: string, now = new Date()): Promise<boolean> {
  try {
    const loaded = await loadPrefs(userId);
    return loaded ? inQuietHours(loaded.prefs, now) : false;
  } catch (error) {
    logger.error(`digest-policy quiet-hours lookup failed for ${userId}:`, error);
    return false;
  }
}

/**
 * Should this recurring notification be sent to this user right now?
 *
 * `lastSentAt` is the caller's own record of when it last sent THIS category
 * (its cron row, its `lastNotifiedAt` column, whatever it keeps) — the policy
 * layer deliberately does not own per-category state, so a sender can be added
 * without a schema change.
 */
export async function canSend(
  userId: string,
  category: DigestCategory,
  lastSentAt?: Date | null,
  now = new Date(),
  /**
   * `ignoreBudget`: outside the shared daily budget. Only Candidate Premium's
   * instant strong-match alerts (matching.worker), which keep their own daily
   * limit; the opt-out and quiet hours still apply to them.
   */
  opts: { ignoreBudget?: boolean } = {}
): Promise<DigestDecision> {
  try {
    const loaded = await loadPrefs(userId);
    if (!loaded) return { ok: false, reason: 'no_profile' };
    if (loaded.closing) return { ok: false, reason: 'account_closing' };

    const cadence = resolveCadence(loaded.prefs, category);
    if (cadence === 'OFF') return { ok: false, reason: 'opted_out' };

    // Due yet?
    if (lastSentAt) {
      const elapsed = now.getTime() - lastSentAt.getTime();
      if (elapsed < DUE_AFTER_MS[cadence]) {
        return {
          ok: false,
          reason: 'not_due',
          retryAt: new Date(lastSentAt.getTime() + DUE_AFTER_MS[cadence]),
        };
      }
    }

    if (inQuietHours(loaded.prefs, now)) {
      return { ok: false, reason: 'quiet_hours', retryAt: quietWindowEnds(loaded.prefs, now) };
    }

    if (opts.ignoreBudget) return { ok: true };

    // Shared budget across every recurring category.
    const since = new Date(now.getTime() - 24 * 3600_000);
    const counted = {
      userId,
      createdAt: { gte: since },
      category: { in: Object.keys(DIGEST_CATEGORIES) },
    };
    const recent = await prisma.notification.count({ where: counted });
    if (recent >= DAILY_RECURRING_CAP) {
      // A slot frees up 24 h after the oldest send still in the window.
      const oldest = await prisma.notification.findFirst({
        where: counted,
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      return {
        ok: false,
        reason: 'rate_capped',
        retryAt: new Date((oldest?.createdAt ?? now).getTime() + 24 * 3600_000),
      };
    }

    return { ok: true };
  } catch (error) {
    // Fail CLOSED here, unlike channel filtering. A policy error should not
    // turn into unsolicited marketing volume; the next cron tick retries.
    logger.error(`digest-policy canSend failed for ${userId}/${category}:`, error);
    return { ok: false, reason: 'no_profile' };
  }
}

/**
 * Bulk pre-filter for the cron path.
 *
 * A weekly digest cron walks thousands of users; calling `canSend` per user
 * costs 3 queries each. This resolves the SHARED budget for a whole batch in
 * one query and returns the users still under it, so the per-user check only
 * runs for plausible recipients.
 */
export async function underDailyCap(userIds: string[], now = new Date()): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const since = new Date(now.getTime() - 24 * 3600_000);
  const rows = await prisma.notification.groupBy({
    by: ['userId'],
    where: {
      userId: { in: userIds },
      createdAt: { gte: since },
      category: { in: Object.keys(DIGEST_CATEGORIES) },
    },
    _count: { _all: true },
  });
  const over = new Set(
    rows.filter((r) => r._count._all >= DAILY_RECURRING_CAP).map((r) => r.userId)
  );
  return new Set(userIds.filter((id) => !over.has(id)));
}

export const digestPolicy = {
  canSend,
  underDailyCap,
  resolveCadence,
  inQuietHours,
  inQuietHoursFor,
};
