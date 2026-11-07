import type { Job } from 'bullmq';
import { VendorLeadStatus } from '@prisma/client';
import prisma from '../config/prisma';
import logger from '../config/logger';
import { changed, recordSystemChanges } from '../audit/system-changes';

/**
 * Sweep handler — flips PENDING vendor leads past their `expiresAt` to
 * EXPIRED. Hourly cadence (see `vendor-lead-expiry.queue.ts`).
 *
 * Best-effort: per-batch row count returned for log visibility, but a
 * single bulk `updateMany` does the work — no N+1. The leads are read first,
 * so each one closed has its own audit entry (audit/system-changes.ts).
 */
export async function handleVendorLeadExpiry(_job: Job): Promise<{ expired: number }> {
  const now = new Date();
  const due = await prisma.vendorLead.findMany({
    where: {
      status: VendorLeadStatus.PENDING,
      expiresAt: { lt: now },
    },
    select: { id: true, employerId: true, vendorProfileId: true },
    take: 5000,
  });
  if (due.length === 0) return { expired: 0 };
  const ids = due.map((l) => l.id);
  const result = await prisma.vendorLead.updateMany({
    where: { id: { in: ids }, status: VendorLeadStatus.PENDING },
    data: {
      status: VendorLeadStatus.EXPIRED,
    },
  });
  if (result.count > 0) {
    logger.info(`vendor-lead-expiry — flipped ${result.count} stale leads to EXPIRED`);
    // Not one answered while this ran
    const ended = new Set(
      (
        await prisma.vendorLead.findMany({
          where: { id: { in: ids }, status: VendorLeadStatus.EXPIRED },
          select: { id: true },
        })
      ).map((l) => l.id)
    );
    await recordSystemChanges(
      'VENDOR_LEAD_EXPIRED',
      'VendorLead',
      due
        .filter((l) => ended.has(l.id))
        .map((l) => ({
          entityId: l.id,
          subjectId: l.employerId,
          changes: changed('status', VendorLeadStatus.PENDING, VendorLeadStatus.EXPIRED),
          details: { vendorProfileId: l.vendorProfileId },
        })),
      'The vendor did not answer in time'
    );
  }
  return { expired: result.count };
}

/** Daily: ask employers whether they hired through a vendor that accepted a month ago. */
export async function handleVendorHireFollowUp(_job: Job): Promise<{ asked: number }> {
  const { sendHireFollowUps } = await import('../services/vendor.service');
  return sendHireFollowUps();
}
