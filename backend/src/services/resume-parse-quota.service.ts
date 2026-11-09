/**
 * Monthly AI resume-parsing quota.
 *
 * Each parse runs Document AI and Gemini, which cost real money, so it is a
 * monthly allowance rather than unlimited: 1 a calendar month on the free plan,
 * and on a paid plan the countable plan feature `feature.resume_parse`
 * (Candidate Premium: 5). The month runs in IST, the platform's market.
 *
 * Every parse a candidate starts is a ResumeParseUsage row, QUEUED until the
 * worker marks it SUCCEEDED or FAILED. The quota counts this month's rows that
 * did not fail, so a parse that produced nothing gives the allowance back. A
 * row still QUEUED after STALE_AFTER_MS (its job was lost) stops counting and
 * stops blocking the next parse.
 */
import { ResumeParseStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { getActiveEntitlementsForUser } from './entitlement.service';
import { withLock } from '../utils/distributed-lock';

/** Plan feature whose countableLimit is a paid plan's monthly parses. */
export const RESUME_PARSE_FEATURE = 'feature.resume_parse';
/** Monthly parses for a candidate whose plan grants no more. */
export const FREE_RESUME_PARSES_PER_MONTH = 1;

/**
 * A QUEUED parse older than this no longer counts. A real parse takes well
 * under a minute; the worker's two attempts at a 5-minute lock fit inside.
 */
const STALE_AFTER_MS = 15 * 60 * 1000;
/** IST is UTC+05:30 all year (no daylight saving). */
const IST_OFFSET_MS = 330 * 60 * 1000;

export interface ResumeParseQuota {
  /** Parses allowed this month. */
  limit: number;
  /** This month's parses that count: succeeded, or still running. */
  used: number;
  remaining: number;
  /** When the allowance resets: the start of next month, IST. */
  resetsAt: string;
  /** True when a plan raises the allowance above the free one. */
  premium: boolean;
}

/** The current calendar month in IST, as UTC instants. */
export function monthWindow(now: Date): { start: Date; next: Date } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  return {
    start: new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS),
    next: new Date(Date.UTC(year, month + 1, 1) - IST_OFFSET_MS),
  };
}

/** The largest `feature.resume_parse` limit among active plans, else the free one. */
async function monthlyLimit(userId: string): Promise<{ limit: number; premium: boolean }> {
  const { entitlements } = await getActiveEntitlementsForUser(userId);
  const planLimit = entitlements
    .flatMap((e) => e.features)
    .filter((f) => f.key === RESUME_PARSE_FEATURE && f.included && f.countableLimit != null)
    .reduce((max, f) => Math.max(max, f.countableLimit ?? 0), 0);
  return {
    limit: Math.max(FREE_RESUME_PARSES_PER_MONTH, planLimit),
    premium: planLimit > FREE_RESUME_PARSES_PER_MONTH,
  };
}

/** The candidate's allowance for this month. */
export async function getResumeParseQuota(
  userId: string,
  now: Date = new Date()
): Promise<ResumeParseQuota> {
  const { start, next } = monthWindow(now);
  const [{ limit, premium }, used] = await Promise.all([
    monthlyLimit(userId),
    prisma.resumeParseUsage.count({
      where: {
        userId,
        createdAt: { gte: start },
        OR: [
          { status: ResumeParseStatus.SUCCEEDED },
          {
            status: ResumeParseStatus.QUEUED,
            createdAt: { gt: new Date(now.getTime() - STALE_AFTER_MS) },
          },
        ],
      },
    }),
  ]);
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    resetsAt: next.toISOString(),
    premium,
  };
}

function limitReachedMessage(quota: ResumeParseQuota): string {
  const resetDay = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(quota.resetsAt));
  // No upgrade pitch here: the page shows the right next step for where the
  // candidate is (an upgrade button in the app, "finish setup" in onboarding).
  return quota.premium
    ? `You've used all ${quota.limit} AI resume parses for this month. They reset on ${resetDay}.`
    : `You've used your free AI resume parse for this month. It resets on ${resetDay}.`;
}

/**
 * Claim one parse from this month's allowance, before the parse starts.
 *
 * Holds a per-candidate lock across the count and the insert, so a
 * double-click or a second tab can't both take the last parse. Refuses while
 * the candidate's previous parse is still running (409
 * RESUME_PARSE_IN_PROGRESS), and once the month is used up (403
 * RESUME_PARSE_LIMIT_REACHED, with the quota in `details`). 403 rather than
 * 429 because the frontend's API client retries every 429.
 */
export async function reserveResumeParse(
  userId: string,
  /** The file's type, kept with the parse for the resume insights page */
  details: { mimeType?: string } = {}
): Promise<{ usageId: string; startedAt: string; quota: ResumeParseQuota }> {
  const reserved = await withLock(`lock:resume-parse:${userId}`, 30, async () => {
    const now = new Date();
    const running = await prisma.resumeParseUsage.findFirst({
      where: {
        userId,
        status: ResumeParseStatus.QUEUED,
        createdAt: { gt: new Date(now.getTime() - STALE_AFTER_MS) },
      },
      select: { id: true },
    });
    if (running) {
      throw new AppError(
        'Your resume is already being parsed. Please wait for it to finish.',
        409,
        'RESUME_PARSE_IN_PROGRESS'
      );
    }

    const quota = await getResumeParseQuota(userId, now);
    if (quota.remaining <= 0) {
      const err = new AppError(limitReachedMessage(quota), 403, 'RESUME_PARSE_LIMIT_REACHED');
      (err as AppError & { details?: ResumeParseQuota }).details = quota;
      throw err;
    }

    const usage = await prisma.resumeParseUsage.create({
      data: { userId, mimeType: details.mimeType ?? null },
      select: { id: true, createdAt: true },
    });
    return {
      usageId: usage.id,
      startedAt: usage.createdAt.toISOString(),
      quota: { ...quota, used: quota.used + 1, remaining: quota.remaining - 1 },
    };
  });

  if (!reserved) {
    throw new AppError(
      'Your resume parse is already starting. Please wait a moment.',
      409,
      'RESUME_PARSE_IN_PROGRESS'
    );
  }
  return reserved;
}

/** What a finished parse produced, or why it failed (the resume insights page). */
export interface ResumeParseOutcome {
  fileSize?: number;
  /** 0 to 1 */
  confidence?: number;
  warningCount?: number;
  skillCount?: number;
  experienceCount?: number;
  educationCount?: number;
  /** The parser's own work: fetching the file, OCR, extraction */
  durationMs?: number;
  attempts?: number;
  /** gemini, or regex-fallback */
  extractor?: string;
  error?: string;
}

/**
 * Record how a parse ended. FAILED gives the allowance back. Only moves a row
 * out of QUEUED, so a late or repeated event can't flip a finished parse.
 * Best-effort: a missing id (a job queued before the quota existed) is a no-op.
 */
export async function finishResumeParse(
  usageId: string | undefined,
  status: 'SUCCEEDED' | 'FAILED',
  outcome: ResumeParseOutcome = {}
): Promise<void> {
  if (!usageId) return;
  const whole = (n: number | undefined) =>
    n === undefined || !Number.isFinite(n) ? undefined : Math.round(n);
  try {
    await prisma.resumeParseUsage.updateMany({
      where: { id: usageId, status: ResumeParseStatus.QUEUED },
      data: {
        status: ResumeParseStatus[status],
        completedAt: new Date(),
        fileSize: whole(outcome.fileSize),
        confidence:
          outcome.confidence !== undefined && Number.isFinite(outcome.confidence)
            ? Math.max(0, Math.min(1, outcome.confidence))
            : undefined,
        warningCount: whole(outcome.warningCount),
        skillCount: whole(outcome.skillCount),
        experienceCount: whole(outcome.experienceCount),
        educationCount: whole(outcome.educationCount),
        durationMs: whole(outcome.durationMs),
        attempts: whole(outcome.attempts),
        extractor: outcome.extractor?.slice(0, 40),
        error: outcome.error?.slice(0, 500),
      },
    });
  } catch (err) {
    logger.warn('Failed to record resume parse outcome', {
      usageId,
      status,
      err: err instanceof Error ? err.message : err,
    });
  }
}
