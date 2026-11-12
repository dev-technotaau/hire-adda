import { GstRecheckMethod, VerificationStatus, VerificationType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { gstinProblem, normalizeGstin } from '../utils/gstin';
import {
  cachedGstinLookup,
  lookupGstin,
  registryConfigured,
  registryProvider,
  type RegistryRecord,
} from './legal-registry.service';

/**
 * Re-checking verified companies' GSTINs
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A GST registration can be cancelled or suspended after the company was
 * verified. Every verified company with a GSTIN is due a re-check
 * GST_RECHECK_DAYS after its last one: the verification itself, a completed
 * company claim, a stored registry answer, or a re-check recorded here.
 *
 * Nothing here calls the paid registry on its own. The daily job
 * (verification-maintenance.ts) only lists who is due and alerts super
 * admins; a super admin then checks each company, with the registry API (one
 * paid lookup, `recheckWithRegistry`) or by hand on the GST portal
 * (`recordManualRecheck`). Either way it is kept in GstRecheck, and an
 * inactive registration is theirs to act on (revoke the badge): the company
 * stays listed until they do, or a later check finds it active.
 */

/** Days after its last check that a verified company's GSTIN is due another. */
export const GST_RECHECK_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

export type LastCheckSource = 'VERIFICATION' | 'CLAIM' | 'LOOKUP' | 'REGISTRY' | 'MANUAL';

export interface GstRecheckDue {
  companyId: string;
  companyName: string;
  slug: string | null;
  ownerId: string;
  gstin: string;
  verifiedAt: Date | null;
  /**
   * DUE: GST_RECHECK_DAYS have passed since the last check. INACTIVE: the
   * last check found the registration cancelled, suspended or never issued,
   * and the badge is still on: listed until a super admin revokes it or a
   * later check finds it active (a fresh check alone doesn't clear it).
   */
  reason: 'DUE' | 'INACTIVE';
  /** The last time anything checked this GSTIN (null: never) */
  lastCheck: {
    at: Date;
    source: LastCheckSource;
    /** The registry's or the super admin's word for it, when known */
    status: string | null;
    active: boolean | null;
  } | null;
  /** When the re-check fell due */
  dueSince: Date;
  /** The registry's stored answer (read from the store: no lookup, no cost) */
  stored: RegistryRecord | null;
}

/** What a super admin found on the GST portal. */
export const MANUAL_STATUSES = {
  ACTIVE: 'Active',
  CANCELLED: 'Cancelled',
  SUSPENDED: 'Suspended',
  NOT_FOUND: 'Not found',
  OTHER: 'Other',
} as const;
export type ManualStatus = keyof typeof MANUAL_STATUSES;

type Check = NonNullable<GstRecheckDue['lastCheck']>;
const latest = (a: Check | null, b: Check | null) => (!a ? b : !b ? a : b.at > a.at ? b : a);

/**
 * The verified companies whose GSTIN needs a super admin: due a re-check, or
 * last found inactive with the badge still on (those first, then the longest
 * overdue). Without the registry's stored answers: the alert and the sidebar
 * counter need only who. Reads only what is stored: no registry call.
 */
export async function dueGstRechecks(
  now = new Date()
): Promise<Array<Omit<GstRecheckDue, 'stored'>>> {
  const companies = await prisma.companyProfile.findMany({
    where: { isVerified: true, gstNumber: { not: null }, userId: { not: null } },
    select: {
      id: true,
      companyName: true,
      slug: true,
      userId: true,
      gstNumber: true,
      verifiedAt: true,
    },
  });
  const rows = companies
    .map((c) => ({ ...c, gstin: normalizeGstin(c.gstNumber) }))
    .filter((c): c is typeof c & { gstin: string; userId: string } =>
      Boolean(c.gstin && c.userId && !gstinProblem(c.gstin))
    );
  if (rows.length === 0) return [];
  const ids = rows.map((c) => c.id);
  const gstins = rows.map((c) => c.gstin);

  const [rechecks, approvals, claims, lookups] = await Promise.all([
    prisma.gstRecheck.findMany({
      where: { companyId: { in: ids } },
      orderBy: { createdAt: 'desc' },
      select: {
        companyId: true,
        gstin: true,
        method: true,
        status: true,
        active: true,
        createdAt: true,
      },
    }),
    prisma.verificationRequest.findMany({
      where: {
        userId: { in: rows.map((c) => c.userId) },
        type: VerificationType.GST,
        status: VerificationStatus.APPROVED,
        revokedAt: null,
      },
      select: { userId: true, reviewedAt: true, data: true },
    }),
    prisma.companyClaim.findMany({
      where: { companyId: { in: ids }, status: 'COMPLETED', hasGst: true },
      select: { companyId: true, gstNumber: true, completedAt: true },
    }),
    registryConfigured()
      ? prisma.legalRegistryLookup.findMany({
          where: {
            kind: 'GSTIN',
            value: { in: gstins },
            provider: registryProvider(),
            outcome: { in: ['FOUND', 'NOT_FOUND'] },
          },
          select: { value: true, outcome: true, status: true, fetchedAt: true },
        })
      : Promise.resolve([]),
  ]);

  const cutoff = now.getTime() - GST_RECHECK_DAYS * DAY_MS;
  const due: Array<Omit<GstRecheckDue, 'stored'>> = [];
  for (const c of rows) {
    let last: Check | null = null;
    const recheck = rechecks.find(
      (r) => r.companyId === c.id && normalizeGstin(r.gstin) === c.gstin
    );
    if (recheck) {
      last = latest(last, {
        at: recheck.createdAt,
        source: recheck.method === GstRecheckMethod.REGISTRY ? 'REGISTRY' : 'MANUAL',
        status: recheck.status,
        active: recheck.active,
      });
    }
    for (const a of approvals) {
      const data = (a.data && typeof a.data === 'object' ? a.data : {}) as Record<string, unknown>;
      if (a.userId === c.userId && a.reviewedAt && normalizeGstin(data.gstNumber) === c.gstin) {
        last = latest(last, {
          at: a.reviewedAt,
          source: 'VERIFICATION',
          status: null,
          active: null,
        });
      }
    }
    for (const cl of claims) {
      if (cl.companyId === c.id && cl.completedAt && normalizeGstin(cl.gstNumber) === c.gstin) {
        last = latest(last, { at: cl.completedAt, source: 'CLAIM', status: null, active: null });
      }
    }
    const lookup = lookups.find((l) => l.value === c.gstin);
    if (lookup) {
      last = latest(last, {
        at: lookup.fetchedAt,
        source: 'LOOKUP',
        status: lookup.outcome === 'NOT_FOUND' ? 'Not found' : lookup.status,
        active:
          lookup.outcome === 'NOT_FOUND'
            ? false
            : lookup.status
              ? /^active$/i.test(lookup.status)
              : null,
      });
    }
    // The last word says the registration isn't active: needs a decision now
    const inactive = last?.active === false;
    if (last && !inactive && last.at.getTime() > cutoff) continue;
    due.push({
      companyId: c.id,
      companyName: c.companyName,
      slug: c.slug,
      ownerId: c.userId,
      gstin: c.gstin,
      verifiedAt: c.verifiedAt,
      reason: inactive ? 'INACTIVE' : 'DUE',
      lastCheck: last,
      // Inactive: since that check. Never checked: since it was verified (or
      // now, with no date). Otherwise GST_RECHECK_DAYS after the last check.
      dueSince:
        inactive && last
          ? last.at
          : last
            ? new Date(last.at.getTime() + GST_RECHECK_DAYS * DAY_MS)
            : (c.verifiedAt ?? now),
    });
  }
  // Inactive registrations first, then the longest overdue
  due.sort((a, b) =>
    a.reason !== b.reason
      ? a.reason === 'INACTIVE'
        ? -1
        : 1
      : a.dueSince.getTime() - b.dueSince.getTime()
  );
  return due;
}

/** The due re-checks with the registry's stored answer for each (still no registry call). */
export async function listGstRechecksDue(now = new Date()): Promise<GstRecheckDue[]> {
  const due = await dueGstRechecks(now);
  return Promise.all(
    due.map(async (d) => ({ ...d, stored: await cachedGstinLookup(d.gstin).catch(() => null) }))
  );
}

/** The verified company a re-check is about, with its current GSTIN. */
async function recheckTarget(companyId: string) {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { id: true, companyName: true, gstNumber: true, isVerified: true },
  });
  if (!company) throw new AppError('Company not found', 404);
  const gstin = normalizeGstin(company.gstNumber);
  if (!gstin || gstinProblem(gstin)) {
    throw new AppError(
      'This company has no valid GSTIN on its profile to re-check.',
      400,
      'NO_GSTIN'
    );
  }
  return { ...company, gstin };
}

/**
 * A super admin chose to ask the registry now: one paid lookup (`force`, so a
 * stored answer isn't reused), kept as a re-check. A failed call is not kept:
 * it checked nothing.
 */
export async function recheckWithRegistry(companyId: string, adminId: string) {
  if (!registryConfigured()) {
    throw new AppError(
      'No GST registry is configured. Check the GSTIN by hand on the GST portal and record what you found.',
      400,
      'NO_REGISTRY'
    );
  }
  const company = await recheckTarget(companyId);
  const record = await lookupGstin(company.gstin, {
    force: true,
    businessName: company.companyName,
  });
  if (!record || record.outcome === 'ERROR') {
    throw new AppError(
      `The GST registry didn't answer${record?.error ? ` (${record.error})` : ''}. Try again later, or check it by hand on the GST portal.`,
      503,
      'REGISTRY_UNAVAILABLE'
    );
  }
  const notFound = record.outcome === 'NOT_FOUND';
  const recheck = await prisma.gstRecheck.create({
    data: {
      companyId: company.id,
      gstin: company.gstin,
      method: GstRecheckMethod.REGISTRY,
      status: notFound ? 'Not found' : record.status,
      active: notFound ? false : record.active,
      checkedById: adminId,
    },
  });
  return { record, recheck };
}

/** A super admin checked the GSTIN by hand (GST portal) and records what they found. */
export async function recordManualRecheck(
  companyId: string,
  adminId: string,
  input: { status: ManualStatus; note?: string | null }
) {
  const company = await recheckTarget(companyId);
  const note = input.note?.trim() || null;
  if (input.status !== 'ACTIVE' && !note) {
    throw new AppError(
      'Say what you found, so whoever acts on it next knows why.',
      400,
      'NOTE_REQUIRED'
    );
  }
  return prisma.gstRecheck.create({
    data: {
      companyId: company.id,
      gstin: company.gstin,
      method: GstRecheckMethod.MANUAL,
      status: MANUAL_STATUSES[input.status],
      active: input.status === 'ACTIVE' ? true : input.status === 'OTHER' ? null : false,
      note,
      checkedById: adminId,
    },
  });
}
