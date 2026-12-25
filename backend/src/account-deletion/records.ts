import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { encryptJson } from '../utils/encryption';
import { recordUntil } from './terms';

/**
 * What is kept of an account once it is deleted: how it was registered and
 * the consents it gave, sealed, for RECORD_DAYS (the IT Rules 2021 ask an
 * intermediary to keep registration details for 180 days after a
 * registration ends). No page reads it; it is opened outside the product, for
 * a lawful request, and deleted when its time is up. Billing records are kept
 * where they are (schema: Order.userId).
 */

/** Seal the record of an account about to be deleted. Made again by a later try. */
export async function keepRegistrationRecord(userId: string, now: Date): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      email: true,
      isEmailVerified: true,
      mobileNumber: true,
      isMobileVerified: true,
      whatsappNumber: true,
      firstName: true,
      lastName: true,
      createdAt: true,
      lastLoginAt: true,
      lastLoginIp: true,
      deletionRequestedAt: true,
      companyProfile: {
        select: {
          companyName: true,
          gstNumber: true,
          cinNumber: true,
          panNumber: true,
          city: true,
          state: true,
        },
      },
      consents: {
        select: { type: true, version: true, givenAt: true, revokedAt: true, ipAddress: true },
        orderBy: { givenAt: 'asc' },
      },
    },
  });
  const { consents, companyProfile, ...registration } = user;
  const sealed = encryptJson({ registration, company: companyProfile, consents });
  const data = { sealed, deletedAt: now, keepUntil: recordUntil(now) };
  await prisma.deletedAccountRecord.upsert({
    where: { accountId: userId },
    create: { accountId: userId, ...data } satisfies Prisma.DeletedAccountRecordCreateInput,
    update: data,
  });
}

/** Delete the records whose time is up. */
export async function deleteOldRecords(now: Date = new Date()): Promise<number> {
  const { count } = await prisma.deletedAccountRecord.deleteMany({
    where: { keepUntil: { lte: now } },
  });
  return count;
}
