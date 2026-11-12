import { Role, VerificationStatus, VerificationType, type Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import redis from '../config/redis';
import { deleteFileFromR2, extractR2KeyFromUrl } from './storage.service';
import {
  COMPANY_TYPES,
  VERIFICATION_EVENT,
  VERIFICATION_VALID_DAYS,
  badgeExpiresAt,
  verificationService,
} from './verification.service';
import { dueGstRechecks } from './gst-recheck.service';

/**
 * Verification upkeep, once a day (jobs/verification-maintenance.queue.ts):
 *
 *  1. Retention. A verification's files are personal data (IDs, PAN cards,
 *     company papers) and are kept only while they are needed (DPDP Act
 *     2023): a request turned down, RETENTION.rejectedDays after the
 *     decision; an approval withdrawn, RETENTION.revokedDays after; an
 *     approval a newer one replaced (a renewal), RETENTION.supersededDays
 *     after the newer one. Open requests and the approval a badge rests on
 *     keep theirs. The request itself stays, with its details and the files'
 *     hashes (so a file sent again elsewhere is still recognised).
 *  2. Badges last VERIFICATION_VALID_DAYS (two years). RENEWAL_REMINDER_DAYS
 *     before, the company is told to renew (it can from RENEWAL_OPENS_DAYS
 *     before); once past, the badge comes off, never without a reminder at
 *     least EXPIRY_MIN_NOTICE_DAYS earlier, and not while a renewal it sent
 *     is still with us (for up to RENEWAL_GRACE_DAYS).
 *  3. GST re-checks. Super admins are told when verified companies fall due a
 *     GSTIN re-check (gst-recheck.service.ts). Nothing here asks the paid
 *     registry: a super admin chooses, per company, the API or a hand check.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const { APPROVED, REJECTED, PENDING, REQUESTED_CHANGES } = VerificationStatus;

/** How long verification files are kept, by what happened to the request. */
export const RETENTION = {
  /** Turned down: after the decision */
  rejectedDays: 90,
  /** An approval withdrawn: after the revocation */
  revokedDays: 180,
  /** An approval a newer one replaced (a renewal): after the newer approval */
  supersededDays: 90,
} as const;

/** The "renew your verification" reminder goes out this many days before the badge runs out. */
export const RENEWAL_REMINDER_DAYS = 30;
/** A badge never comes off without a reminder at least this many days earlier. */
const EXPIRY_MIN_NOTICE_DAYS = 7;
/** A renewal still with us keeps the badge on, for at most this long past its date. */
const RENEWAL_GRACE_DAYS = 30;
/** Work per run, so one day's backlog can't hold the job up. */
const BATCH = 200;

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

// ── 1. Retention ────────────────────────────────────────────────────────

/** A request with any file still stored. */
const HAS_FILES: Prisma.VerificationRequestWhereInput = {
  OR: [
    { documentKey: { not: null } },
    { documentUrl: { not: null } },
    { documents: { some: { storageKey: { not: null } } } },
  ],
};

/**
 * Approvals a newer approval of the same kind replaced, for long enough: an
 * employer's company approvals (GST and identity) count as one kind. A
 * candidate's employment approvals never replace each other: each proves a
 * different job, so each keeps its files while it stands.
 */
async function supersededApprovals(now: Date): Promise<string[]> {
  const replaceable: Prisma.VerificationRequestWhereInput = {
    status: APPROVED,
    revokedAt: null,
    type: { not: VerificationType.EMPLOYMENT },
  };
  const repeat = await prisma.verificationRequest.groupBy({
    by: ['userId'],
    where: replaceable,
    having: { userId: { _count: { gt: 1 } } },
  });
  if (repeat.length === 0) return [];
  const approvals = await prisma.verificationRequest.findMany({
    where: { userId: { in: repeat.map((r) => r.userId) }, ...replaceable },
    select: {
      id: true,
      userId: true,
      type: true,
      reviewedAt: true,
      documentKey: true,
      documentUrl: true,
      documents: { select: { storageKey: true } },
      user: { select: { role: true } },
    },
    orderBy: { reviewedAt: 'desc' },
  });
  const cutoff = daysAgo(now, RETENTION.supersededDays).getTime();
  const newestOf = new Map<string, Date | null>();
  const out: string[] = [];
  for (const a of approvals) {
    const kind =
      a.user.role === Role.EMPLOYER && COMPANY_TYPES.includes(a.type) ? 'COMPANY' : a.type;
    const key = `${a.userId}:${kind}`;
    if (!newestOf.has(key)) {
      newestOf.set(key, a.reviewedAt); // the one in force keeps its files
      continue;
    }
    const newer = newestOf.get(key);
    const hasFiles =
      Boolean(a.documentKey || a.documentUrl) || a.documents.some((d) => d.storageKey);
    if (hasFiles && newer && newer.getTime() < cutoff) out.push(a.id);
  }
  return out;
}

/**
 * Delete a request's files and note it. A file that can't be deleted now
 * leaves the request as it is, for the next run: nothing is marked deleted
 * while its bytes are still stored.
 */
async function purgeRequestFiles(id: string, rule: string, now: Date): Promise<boolean> {
  const request = await prisma.verificationRequest.findUnique({
    where: { id },
    select: {
      documentKey: true,
      documentUrl: true,
      documents: { select: { storageKey: true } },
    },
  });
  if (!request) return false;
  const keys = [
    request.documentKey ?? (request.documentUrl ? extractR2KeyFromUrl(request.documentUrl) : null),
    ...request.documents.map((d) => d.storageKey),
  ].filter((k): k is string => Boolean(k));
  for (const key of keys) {
    try {
      await deleteFileFromR2(key);
    } catch (err) {
      logger.warn('Verification file not deleted; retrying next run', {
        requestId: id,
        err: err instanceof Error ? err.message : err,
      });
      return false;
    }
  }
  await prisma.$transaction([
    prisma.verificationRequest.update({
      where: { id },
      data: { documentKey: null, documentUrl: null, documentsPurgedAt: now },
    }),
    prisma.verificationDocument.updateMany({
      where: { requestId: id },
      data: { storageKey: null },
    }),
    prisma.verificationEvent.create({
      data: {
        requestId: id,
        actorId: null,
        type: VERIFICATION_EVENT.DOCUMENTS_PURGED,
        metadata: { rule, files: keys.length },
      },
    }),
  ]);
  return true;
}

/** Delete the files the retention rule no longer keeps (RETENTION). */
export async function purgeVerificationFiles(now = new Date()) {
  const decided = await prisma.verificationRequest.findMany({
    where: {
      AND: [
        HAS_FILES,
        {
          OR: [
            // Turned down (a revocation also reads REJECTED, with revokedAt)
            {
              status: REJECTED,
              revokedAt: null,
              reviewedAt: { lt: daysAgo(now, RETENTION.rejectedDays) },
            },
            { status: REJECTED, revokedAt: { lt: daysAgo(now, RETENTION.revokedDays) } },
          ],
        },
      ],
    },
    select: { id: true, revokedAt: true },
    take: BATCH,
  });
  const superseded = await supersededApprovals(now);
  let purged = 0;
  let failed = 0;
  const work: Array<[string, string]> = [
    ...decided.map((r): [string, string] => [r.id, r.revokedAt ? 'revoked' : 'rejected']),
    ...superseded.slice(0, BATCH).map((id): [string, string] => [id, 'superseded']),
  ];
  for (const [id, rule] of work) {
    if (await purgeRequestFiles(id, rule, now)) purged++;
    else failed++;
  }
  return { purged, failed };
}

/**
 * An account being deleted: its verification files (IDs, company papers)
 * are deleted first, because its requests cascade with the account and
 * would take the storage keys with them, leaving the files stored for good.
 * Logs the request, never the key. Callers refuse the deletion when any
 * file couldn't be deleted, so it can be tried again.
 */
export async function deleteVerificationFilesOf(
  userId: string
): Promise<{ deleted: number; failed: number }> {
  const requests = await prisma.verificationRequest.findMany({
    where: { userId },
    select: {
      id: true,
      documentKey: true,
      documentUrl: true,
      documents: { select: { storageKey: true } },
    },
  });
  let deleted = 0;
  let failed = 0;
  for (const r of requests) {
    const keys = [
      r.documentKey ?? (r.documentUrl ? extractR2KeyFromUrl(r.documentUrl) : null),
      ...r.documents.map((d) => d.storageKey),
    ].filter((k): k is string => Boolean(k));
    for (const key of keys) {
      try {
        await deleteFileFromR2(key);
        deleted++;
      } catch (err) {
        failed++;
        logger.warn('Verification file of a deleted account not deleted', {
          userId,
          requestId: r.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  }
  return { deleted, failed };
}

// ── 2. Two-year badges ──────────────────────────────────────────────────

/** Remind companies whose badge runs out soon, and take off the ones that ran out. */
export async function runBadgeRenewals(now = new Date()) {
  const validMs = VERIFICATION_VALID_DAYS * DAY_MS;

  // The reminder, once per badge
  const toRemind = await prisma.companyProfile.findMany({
    where: {
      isVerified: true,
      userId: { not: null },
      reverifyRemindedAt: null,
      verifiedAt: { lte: new Date(now.getTime() - validMs + RENEWAL_REMINDER_DAYS * DAY_MS) },
    },
    select: { id: true, userId: true, verifiedAt: true },
    take: BATCH,
  });
  let reminded = 0;
  for (const c of toRemind) {
    const expiresAt = badgeExpiresAt(c.verifiedAt);
    if (!c.userId || !expiresAt) continue;
    const { notificationService } = await import('./notification.service');
    await notificationService.notifyVerificationRenewalDue(c.userId, expiresAt).catch((err) =>
      logger.warn('Verification renewal reminder not sent', {
        companyId: c.id,
        err: err instanceof Error ? err.message : err,
      })
    );
    // Marked even if a channel failed: the in-app notice is what counts
    await prisma.companyProfile.updateMany({
      where: { id: c.id, reverifyRemindedAt: null },
      data: { reverifyRemindedAt: now },
    });
    reminded++;
  }

  // The badges that ran out, each reminded at least EXPIRY_MIN_NOTICE_DAYS ago
  const toExpire = await prisma.companyProfile.findMany({
    where: {
      isVerified: true,
      userId: { not: null },
      verifiedAt: { lte: new Date(now.getTime() - validMs) },
      reverifyRemindedAt: { lte: daysAgo(now, EXPIRY_MIN_NOTICE_DAYS) },
    },
    select: { id: true, userId: true, verifiedAt: true },
    take: BATCH,
  });
  let expired = 0;
  for (const c of toExpire) {
    if (!c.userId) continue;
    // A renewal it sent that is still with us keeps the badge on, for a while
    const renewal = await prisma.verificationRequest.findFirst({
      where: {
        userId: c.userId,
        type: { in: COMPANY_TYPES },
        status: { in: [PENDING, REQUESTED_CHANGES] },
      },
      select: { id: true },
    });
    const expiresAt = badgeExpiresAt(c.verifiedAt);
    if (renewal && expiresAt && now.getTime() < expiresAt.getTime() + RENEWAL_GRACE_DAYS * DAY_MS) {
      continue;
    }
    try {
      await verificationService.revokeCompanyVerification(
        c.userId,
        null,
        'The verification expired: verified companies verify again every two years. Send a new verification request to get the Verified badge back.'
      );
      expired++;
    } catch (err) {
      logger.warn('Expired verification not removed', {
        companyId: c.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { reminded, expired };
}

// ── 3. GST re-check alerts ──────────────────────────────────────────────

/** What super admins were last told about: the companies then due, and when. */
const GST_ALERT_KEY = 'verification:gst-recheck:alerted';

/**
 * Tell super admins when verified companies are due a GSTIN re-check: when
 * one falls due that they weren't told about, else once a week while any are
 * due. Only an alert: no registry call (a super admin decides per company).
 */
export async function alertGstRechecksDue(now = new Date()) {
  const items = await dueGstRechecks(now);
  const due = { ids: items.map((d) => d.companyId) };
  const inactive = items.filter((d) => d.reason === 'INACTIVE').length;
  if (due.ids.length === 0) {
    await redis.del(GST_ALERT_KEY).catch(() => {});
    return { due: 0, alerted: false };
  }
  let previous: { ids: string[]; at: string } | null = null;
  try {
    const raw = await redis.get(GST_ALERT_KEY);
    previous = raw ? (JSON.parse(raw) as { ids: string[]; at: string }) : null;
  } catch {
    previous = null;
  }
  const fresh = due.ids.filter((id) => !previous?.ids.includes(id));
  const weekSince = !previous || now.getTime() - new Date(previous.at).getTime() >= 7 * DAY_MS;
  if (fresh.length === 0 && !weekSince) return { due: due.ids.length, alerted: false };

  const { notificationService } = await import('./notification.service');
  await notificationService.notifySuperAdminsGstRechecksDue(due.ids.length, fresh.length, inactive);
  await redis
    .set(GST_ALERT_KEY, JSON.stringify({ ids: due.ids, at: now.toISOString() }), 'EX', 30 * 86400)
    .catch(() => {});
  return { due: due.ids.length, alerted: true };
}

// ── The daily run ───────────────────────────────────────────────────────

/** All three, each on its own: one failing doesn't stop the others. */
export async function runVerificationMaintenance(now = new Date()) {
  const tasks = {
    retention: () => purgeVerificationFiles(now),
    renewals: () => runBadgeRenewals(now),
    gstRechecks: () => alertGstRechecksDue(now),
  } as const;
  const out: Record<string, unknown> = {};
  for (const [name, task] of Object.entries(tasks)) {
    try {
      out[name] = await task();
    } catch (err) {
      logger.error(`Verification maintenance: ${name} failed`, {
        err: err instanceof Error ? err.message : err,
      });
      out[name] = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  logger.info('Verification maintenance done', out);
  return out;
}
