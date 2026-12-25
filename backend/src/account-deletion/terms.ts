import { prisma } from '../config/prisma';
import { AppError } from '../exceptions';
import { istDate } from '../utils/ist-time';

/**
 * Deleting an account (23 Dec 2026): how long each step takes, in one place.
 *
 * Someone asks in their Settings (request.ts). From that moment they are out
 * of the CV search, nothing is charged and an employer's jobs are closed;
 * until the date below they can sign in and keep the account. Then the purge
 * (purge.ts) deletes it. The site promises "within 30 days": the purge starts
 * a day before that, so a run that fails has a day to try again.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days they can still keep the account. */
export const KEEP_ACCOUNT_DAYS = 29;
/**
 * Days the sealed copy of the registration details is kept after the account
 * ends: IT (Intermediary Guidelines) Rules 2021, rule 3(1)(h).
 */
export const RECORD_DAYS = 180;

/** When an account whose deletion was asked for at `requestedAt` is deleted. */
export function deletesOn(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + KEEP_ACCOUNT_DAYS * DAY_MS);
}

/** Accounts asked for before this are due now. */
export function dueBefore(now: Date): Date {
  return new Date(now.getTime() - KEEP_ACCOUNT_DAYS * DAY_MS);
}

export function recordUntil(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + RECORD_DAYS * DAY_MS);
}

/** One request, "keep my account" or purge of an account at a time. */
export const deletionLock = (userId: string) => `lock:account-deletion:${userId}`;

export const DELETION_PENDING_CODE = 'ACCOUNT_DELETION_PENDING';

/**
 * Refuse something new (applying, posting, buying) for an account that is
 * being deleted: it would go with it. `what` completes "Keep it to …".
 */
export async function assertAccountStays(userId: string, what: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { deletionRequestedAt: true },
  });
  if (!user?.deletionRequestedAt) return;
  throw new AppError(
    `This account will be deleted on ${istDate(deletesOn(user.deletionRequestedAt))}. Keep it (Settings) to ${what}.`,
    409,
    DELETION_PENDING_CODE
  );
}
