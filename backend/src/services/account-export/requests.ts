import { Role, type AccountDataExport } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../exceptions';
import { withLock } from '../../utils/distributed-lock';
import { istDate } from '../../utils/ist-time';
import {
  deleteFileFromR2,
  isR2Configured,
  listObjectKeys,
  putBufferToR2,
} from '../storage.service';

/**
 * "Download my data" (23 Dec 2026): asking for it, making it in the
 * background, and handing it to its owner. The file is kept in the private
 * bucket under the account, downloaded through the API by that account only,
 * and deleted once its week is up. The emails and notices link the page.
 *
 * Before, the request put a job in the queue that no worker knew, so nobody
 * was ever sent anything.
 */

/** How long a download stays, and how long before the next can be asked for. */
export const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A request still not made after this long was lost: they may ask again. */
const LOST_AFTER_MS = 60 * 60 * 1000;

export const ACCOUNT_EXPORT_FOLDER = 'account-exports';
export const ACCOUNT_EXPORT_JOB = 'account-data-export';
/** The settings page's address without a role in it, for the email (the website's lib/account-links). */
export const ACCOUNT_EXPORT_PAGE = '/settings/data';
/**
 * The card on their own settings page, for notices opened in the app: a link
 * that is redirected there loses its #place. The website's
 * lib/account-links.ts has the same id: change both together.
 */
const cardLink = (role: Role | undefined) =>
  `/${role === Role.EMPLOYER ? 'employer' : 'candidate'}/settings?tab=privacy#download-my-data`;

export interface AccountExportState {
  /** NONE: never asked, or the last one is gone */
  status: 'NONE' | 'PREPARING' | 'READY' | 'FAILED';
  id: string | null;
  requestedAt: Date | null;
  readyAt: Date | null;
  /** Until when it can be downloaded */
  availableUntil: Date | null;
  fileSize: number | null;
  /** From when a new one can be asked for; null: now */
  nextFrom: Date | null;
}

function stateOf(row: AccountDataExport | null, now: Date): AccountExportState {
  const none: AccountExportState = {
    status: 'NONE',
    id: null,
    requestedAt: null,
    readyAt: null,
    availableUntil: null,
    fileSize: null,
    nextFrom: null,
  };
  if (!row) return none;
  const base = { ...none, id: row.id, requestedAt: row.requestedAt };
  if (row.readyAt) {
    const until = row.expiresAt ?? new Date(row.readyAt.getTime() + KEEP_DAYS * DAY_MS);
    if (until <= now || !row.fileKey) return none;
    return {
      ...base,
      status: 'READY',
      readyAt: row.readyAt,
      availableUntil: until,
      fileSize: row.fileSize,
      // One at a time: the next once this one is gone
      nextFrom: until,
    };
  }
  const lost = now.getTime() - row.requestedAt.getTime() > LOST_AFTER_MS;
  return { ...base, status: row.failedAt || lost ? 'FAILED' : 'PREPARING' };
}

const latest = (userId: string) =>
  prisma.accountDataExport.findFirst({ where: { userId }, orderBy: { requestedAt: 'desc' } });

/** How the account's download stands: what its settings page shows. */
export async function accountExportState(userId: string): Promise<AccountExportState> {
  return stateOf(await latest(userId), new Date());
}

/**
 * Ask for a download. One that is being made, or can still be downloaded,
 * is given back as it is: a second click never makes a second file.
 */
export async function requestAccountExport(userId: string): Promise<AccountExportState> {
  if (!isR2Configured()) {
    throw new AppError(
      'Your data can’t be prepared right now. Please try again later.',
      503,
      'DATA_EXPORT_UNAVAILABLE'
    );
  }
  const made = await withLock(`lock:account-export:${userId}`, 30, async () => {
    const current = stateOf(await latest(userId), new Date());
    if (current.status === 'PREPARING' || current.status === 'READY') return current;
    const row = await prisma.accountDataExport.create({ data: { userId } });
    try {
      const { schedulerQueue } = await import('../../jobs/scheduler.queue');
      await schedulerQueue.add(
        ACCOUNT_EXPORT_JOB,
        { exportId: row.id },
        { attempts: 3, backoff: { type: 'exponential', delay: 30_000 } }
      );
    } catch (err) {
      // Not left as "being prepared" with nothing preparing it
      await prisma.accountDataExport.delete({ where: { id: row.id } }).catch(() => {});
      throw err;
    }
    return stateOf(row, new Date());
  });
  // Another click holds the lock: what it made
  return made ?? accountExportState(userId);
}

/** Make a requested file and tell its owner. `last`: no try after this one. */
export async function makeAccountExport(exportId: string, last: boolean): Promise<void> {
  const row = await prisma.accountDataExport.findUnique({ where: { id: exportId } });
  // Deleted with its account, or made by an earlier try
  if (!row || row.readyAt) return;
  try {
    const { buildAccountArchive } = await import('./archive');
    const file = await buildAccountArchive(row.userId);
    const readyAt = new Date();
    const day = readyAt.toISOString().slice(0, 10);
    const fileKey = `${ACCOUNT_EXPORT_FOLDER}/${row.userId}/${row.id}/hire-adda-data-${day}.zip`;
    await putBufferToR2(file, fileKey, 'application/zip');
    const expiresAt = new Date(readyAt.getTime() + KEEP_DAYS * DAY_MS);
    const ready = await prisma.accountDataExport.updateMany({
      where: { id: row.id },
      data: { readyAt, expiresAt, fileKey, fileSize: file.length, failedAt: null },
    });
    if (ready.count === 0) {
      // The account went while its file was made: the file goes too
      await deleteFileFromR2(fileKey);
      return;
    }
    logger.info('Data download made', { userId: row.userId, exportId, bytes: file.length });
    await tellReady(row.userId, expiresAt);
  } catch (err) {
    logger.error('Data download failed', {
      userId: row.userId,
      exportId,
      err: err instanceof Error ? err.message : err,
    });
    if (last) {
      await prisma.accountDataExport
        .updateMany({ where: { id: row.id, readyAt: null }, data: { failedAt: new Date() } })
        .catch(() => {});
      await tellFailed(row.userId);
    }
    throw err;
  }
}

const siteUrl = () => (process.env.FRONTEND_URL || 'https://hireadda.in').replace(/\/+$/, '');

/**
 * By email, in the app and on their devices. Not on WhatsApp: the approved
 * message for exports says the file "has been sent to your email", and this
 * one never is.
 */
async function tellReady(userId: string, until: Date): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, firstName: true, role: true },
    });
    if (!user) return;
    const [{ notificationService }, { userDataExportReady }] = await Promise.all([
      import('../notification.service'),
      import('../../templates/email/data-export'),
    ]);
    const page = `${siteUrl()}${ACCOUNT_EXPORT_PAGE}`;
    const email = userDataExportReady(user.firstName, istDate(until), page);
    await notificationService.send({
      userId,
      title: 'Your data is ready to download',
      message: `Download it from your settings until ${istDate(until)}.`,
      type: 'SUCCESS',
      category: 'export',
      link: cardLink(user.role),
      channels: ['in_app', 'email', 'fcm', 'web_push'],
      emailOptions: {
        to: user.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
      },
      // They asked for it: it goes whatever they switched off
      isEssential: true,
    });
  } catch (err) {
    // The file is there all the same: the settings page shows it
    logger.warn('Data download: its owner was not told', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

async function tellFailed(userId: string): Promise<void> {
  const { notificationService } = await import('../notification.service');
  const user = await prisma.user
    .findUnique({ where: { id: userId }, select: { role: true } })
    .catch(() => null);
  await notificationService
    .send({
      userId,
      title: 'Your data download didn’t work',
      message: 'Something went wrong while we prepared it. Please ask for it again.',
      type: 'WARNING',
      category: 'export',
      link: cardLink(user?.role),
      channels: ['in_app', 'fcm', 'web_push'],
      isEssential: true,
    })
    .catch(() => {});
}

/** The file for its owner; another person's id finds nothing. */
export async function accountExportFile(
  userId: string,
  exportId: string
): Promise<{ key: string; fileName: string; mimeType: string }> {
  const row = await prisma.accountDataExport.findFirst({ where: { id: exportId, userId } });
  if (stateOf(row, new Date()).status !== 'READY' || !row?.fileKey) {
    throw new AppError(
      `This download isn’t available any more: they are kept for ${KEEP_DAYS} days. You can ask for a new one.`,
      404,
      'DATA_EXPORT_NOT_FOUND'
    );
  }
  await prisma.accountDataExport.update({
    where: { id: row.id },
    data: { downloadedAt: new Date() },
  });
  return {
    key: row.fileKey,
    fileName: row.fileKey.slice(row.fileKey.lastIndexOf('/') + 1),
    mimeType: 'application/zip',
  };
}

/** Delete the files whose week is up (daily, with the employers' exports). */
export async function deleteExpiredAccountExports(now: Date = new Date()): Promise<number> {
  const rows = await prisma.accountDataExport.findMany({
    where: { fileKey: { not: null }, expiresAt: { lte: now } },
    select: { id: true, fileKey: true },
    take: 500,
  });
  let deleted = 0;
  for (const row of rows) {
    try {
      await deleteFileFromR2(row.fileKey!);
      await prisma.accountDataExport.update({ where: { id: row.id }, data: { fileKey: null } });
      deleted++;
    } catch (err) {
      logger.warn('A data download past its time was not deleted; retried tomorrow', {
        exportId: row.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return deleted;
}

/** Every download of an account being deleted, whatever its row says. */
export async function deleteAccountExportFiles(userId: string): Promise<number> {
  if (!isR2Configured() || !userId || userId.includes('/')) return 0;
  let deleted = 0;
  let token: string | undefined;
  do {
    const page = await listObjectKeys(`${ACCOUNT_EXPORT_FOLDER}/${userId}/`, token);
    token = page.nextToken;
    for (const object of page.objects) {
      await deleteFileFromR2(object.key);
      deleted++;
    }
  } while (token);
  return deleted;
}
