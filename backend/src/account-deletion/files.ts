import { CompanyOrigin, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import { deleteFileFromR2, extractR2KeyFromUrl } from '../services/storage.service';
import { emailFilter } from './forget';

/**
 * Every stored file of an account being deleted, deleted before the account:
 * the rows that name them go with it, and a file nothing names stays for
 * good. One that can't be deleted now stops the deletion, to try again.
 */

type Failure = { what: string; failed: number };
type ByEmail = ReturnType<typeof emailFilter>;

async function deleteKeys(userId: string, what: string, keys: Iterable<string>): Promise<Failure> {
  let failed = 0;
  for (const key of new Set(keys)) {
    try {
      await deleteFileFromR2(key);
    } catch (err) {
      failed++;
      logger.warn('A file of an account being deleted was not deleted', {
        userId,
        what,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { what, failed };
}

/** The photos and logos people see (Cloudinary). One already gone counts as deleted. */
async function deletePictures(userId: string): Promise<Failure> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      avatar: true,
      candidateProfile: { select: { profileImage: true } },
      companyProfile: {
        select: { origin: true, logo: true, coverImage: true, officePhotos: true },
      },
      vendorProfile: { select: { logo: true } },
    },
  });
  const company = user?.companyProfile;
  const photos = Array.isArray(company?.officePhotos) ? company.officePhotos : [];
  const urls = [
    user?.avatar,
    user?.candidateProfile?.profileImage,
    user?.vendorProfile?.logo,
    // A company page our jobs engine made stays (purge.ts), with its pictures
    ...(company && company.origin !== CompanyOrigin.EXTERNAL
      ? [
          company.logo,
          company.coverImage,
          ...photos.map((p) => (typeof p === 'string' ? p : (p as { url?: string } | null)?.url)),
        ]
      : []),
  ].filter((u): u is string => typeof u === 'string' && u.length > 0);
  const { deleteImage, extractPublicId } = await import('../config/cloudinary');
  const ids = new Set(
    urls
      .filter((u) => /^https?:\/\/res\.cloudinary\.com\//.test(u))
      .map(extractPublicId)
      .filter((id): id is string => Boolean(id))
  );
  if (ids.size === 0 || !env.CLOUDINARY_API_KEY) return { what: 'pictures', failed: 0 };
  let failed = 0;
  for (const id of ids) {
    try {
      await deleteImage(id);
    } catch (err) {
      failed++;
      logger.warn('A picture of an account being deleted was not deleted', {
        userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { what: 'pictures', failed };
}

/** Papers sent to claim a company: the person's own claims, and all on a company that goes with it. */
async function claimPapers(userId: string, byEmail: ByEmail): Promise<string[]> {
  const docs = await prisma.companyClaimDocument.findMany({
    where: {
      claim: {
        OR: [
          { userId },
          // Sent before they had an account, or never finished
          { email: byEmail },
          { subjectUserId: userId },
          { company: { userId, origin: { not: CompanyOrigin.EXTERNAL } } },
        ],
      },
    },
    select: { storageKey: true },
  });
  return docs.map((d) => d.storageKey);
}

/**
 * Files they sent the support team or in an email conversation, the CV copies
 * our hiring team sent to companies, and CVs our team keeps under their email
 * (someone who gave theirs before signing up).
 */
async function sentFiles(userId: string, byEmail: ByEmail): Promise<string[]> {
  const [attachments, delivered, kept, emails] = await Promise.all([
    prisma.ticketAttachment.findMany({
      where: { ticket: { OR: [{ userId }, { guestEmail: byEmail }] } },
      select: { storageKey: true },
    }),
    prisma.assistedHiringMatchedProfile.findMany({
      where: { candidateUserId: userId, resumeKey: { not: null } },
      select: { resumeKey: true },
    }),
    prisma.offPlatformResume.findMany({
      where: { candidate: { email: byEmail } },
      select: { r2Key: true },
    }),
    prisma.emailMessage.findMany({
      where: {
        contact: { OR: [{ userId }, { email: byEmail }] },
        NOT: { attachments: { equals: Prisma.AnyNull } },
      },
      select: { attachments: true },
    }),
  ]);
  const inEmails = emails
    .flatMap((m) => (Array.isArray(m.attachments) ? m.attachments : []))
    .map((a) => (a as { r2Url?: unknown } | null)?.r2Url)
    .filter((url): url is string => typeof url === 'string' && url.length > 0);
  return [
    ...attachments.map((a) => a.storageKey),
    ...delivered.map((d) => d.resumeKey!),
    ...kept.map((r) => r.r2Key),
    ...inEmails,
  ];
}

/** Delete them all, or refuse with FILES_NOT_DELETED naming what is left. */
export async function deleteAccountFiles(account: {
  id: string;
  email: string;
  isEmailVerified: boolean;
}): Promise<void> {
  const userId = account.id;
  const byEmail = emailFilter(account);
  const { deleteVerificationFilesOf } = await import('../services/verification-maintenance');
  const { deleteResumeFilesOf } = await import('../services/resume-file-retention');
  const { deleteAccountExportFiles } = await import('../services/account-export/requests');
  const claims = await claimPapers(userId, byEmail);
  const sent = await sentFiles(userId, byEmail);
  const results: Failure[] = [
    { what: 'verification', failed: (await deleteVerificationFilesOf(userId)).failed },
    { what: 'resume', failed: (await deleteResumeFilesOf(userId)).failed },
    await deleteKeys(userId, 'company claim', claims),
    await deleteKeys(
      userId,
      'support and hiring',
      sent.map((k) => extractR2KeyFromUrl(k) ?? k)
    ),
    await deletePictures(userId),
  ];
  try {
    await deleteAccountExportFiles(userId);
  } catch (err) {
    logger.warn('A data download of an account being deleted was not deleted', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
    results.push({ what: 'data download', failed: 1 });
  }
  const left = results.filter((r) => r.failed > 0).map((r) => r.what);
  if (left.length > 0) {
    throw new AppError(
      `Some of this account's files couldn't be deleted from storage (${left.join(', ')}), so the account was not deleted. Try again in a few minutes.`,
      503,
      'FILES_NOT_DELETED'
    );
  }
}
