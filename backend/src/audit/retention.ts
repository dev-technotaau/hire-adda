import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { computeSeal, keyedDigest, SEALABLE_SELECT } from '../services/audit-seal';
import { AppError } from '../middleware/error';
import { asArchiver } from './db-lock';

/**
 * Legal holds and the pseudonymisation of deleted accounts (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A legal hold keeps entries past their retention: those about a record, by
 * a person, in a period, or any mix. While it is active nothing it matches
 * is deleted from the database, and no archive of a month it reaches is
 * deleted (audit/archive.ts). Placing and releasing one needs
 * `platform.audit_logs.manage`, a reason, and is audited.
 *
 * DPDP: when an account is deleted its entries stay (the platform must be
 * able to show what happened), but the personal data in them is
 * pseudonymised, not deleted:
 * - the IP address becomes `ip:<keyed hash>` (the same address stays the same
 *   pseudonym, so a pattern can still be followed), the city is dropped, the
 *   country kept;
 * - the user agent keeps only the browser and system;
 * - names, email addresses, phone numbers and addresses in the details and
 *   changes become `[pseudonymised]`, wherever they are, as do the deleted
 *   person's own email and phone wherever they appear as text;
 * - the person stays as `actorId`, an id that no longer leads anywhere.
 * The entry is sealed again (`originalSeal` keeps the one the chain links),
 * so it checks as unchanged since then. This runs right after an admin
 * deletes an account, and daily for any account deleted without it.
 */

export const PSEUDONYM = '[pseudonymised]';

/** Keys holding a person's identifying details, at any depth. */
const PERSONAL_KEYS = new Set([
  'email',
  'emails',
  'targetemail',
  'requesteremail',
  'phone',
  'phonenumber',
  'mobile',
  'mobilenumber',
  'whatsapp',
  'whatsappnumber',
  'name',
  'fullname',
  'firstname',
  'lastname',
  'requestername',
  'contactname',
  'address',
  'addressline1',
  'addressline2',
  'street',
  'pincode',
  'postalcode',
  'dob',
  'dateofbirth',
  'pan',
  'pannumber',
  'aadhaar',
  'aadhaarnumber',
  'passport',
  'ip',
  'ipaddress',
  'useragent',
]);

/** The same IP address always gives the same pseudonym. */
export function ipPseudonym(ip: string | null): string | null {
  if (!ip) return null;
  if (ip.startsWith('ip:')) return ip;
  const digest =
    keyedDigest(`audit-ip|${ip}`)?.split(':')[1] ??
    crypto.createHash('sha256').update(`audit-ip|${ip}`).digest('hex');
  return `ip:${digest.slice(0, 16)}`;
}

/** Only the browser and system, e.g. "Chrome on Windows". */
export function userAgentFamily(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl|wget|python|axios|node-fetch|okhttp|Go-http/i.test(ua)
              ? 'A program'
              : 'A browser';
  const system = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'an unknown system';
  return `${browser} on ${system}`;
}

/** Personal details out of a JSON value, and the person's own email and phone wherever they are. */
export function pseudonymiseJson(value: unknown, known: string[] = [], depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    let text = value;
    for (const k of known) {
      if (k && k.length >= 4 && text.toLowerCase().includes(k.toLowerCase())) {
        text = text
          .split(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'))
          .join(PSEUDONYM);
      }
    }
    return text;
  }
  if (typeof value !== 'object' || depth > 12) return value;
  if (Array.isArray(value)) return value.map((v) => pseudonymiseJson(v, known, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    out[key] =
      PERSONAL_KEYS.has(key.toLowerCase()) && inner !== null && inner !== undefined && inner !== ''
        ? PSEUDONYM
        : pseudonymiseJson(inner, known, depth + 1);
  }
  return out;
}

/**
 * Pseudonymise one deleted account's data in the trail: entries it wrote,
 * entries about it, and entries holding its records' before and after
 * (`subjectId`). `known` are its email and phone, when they are known.
 */
export async function pseudonymiseAccount(
  userId: string,
  known: { email?: string | null; phone?: string | null } = {}
): Promise<{ entries: number }> {
  const still = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (still) return { entries: 0 };
  const texts = [known.email, known.phone, known.phone?.replace(/^\+91/, '')].filter(
    (t): t is string => Boolean(t && t.length >= 4)
  );
  let entries = 0;
  for (;;) {
    const rows = await prisma.auditLog.findMany({
      where: {
        pseudonymisedAt: null,
        OR: [
          { actorId: userId },
          { performedBy: userId },
          { entityId: userId },
          { subjectId: userId },
        ],
      },
      select: SEALABLE_SELECT,
      take: 200,
    });
    if (rows.length === 0) break;
    const now = new Date();
    await asArchiver(async (tx) => {
      for (const row of rows) {
        const next = {
          ...row,
          ipAddress: ipPseudonym(row.ipAddress),
          userAgent: userAgentFamily(row.userAgent),
          city: null,
          details: pseudonymiseJson(row.details, texts),
          changes: pseudonymiseJson(row.changes, texts),
        };
        const seal = computeSeal({ ...next, sealedAt: now });
        await tx.auditLog.update({
          where: { id: row.id },
          data: {
            ipAddress: next.ipAddress,
            userAgent: next.userAgent,
            city: null,
            details: (next.details ?? Prisma.DbNull) as Prisma.InputJsonValue,
            changes: (next.changes ?? Prisma.DbNull) as Prisma.InputJsonValue,
            // The seal the chain links stays, kept apart
            originalSeal: row.seal,
            seal,
            sealedAt: now,
            pseudonymisedAt: now,
          },
        });
        entries++;
      }
    });
    if (rows.length < 200) break;
  }
  if (entries > 0) {
    const { AuditService } = await import('../services/audit.service');
    await AuditService.log({
      action: 'AUDIT_ENTRIES_PSEUDONYMISED',
      entity: 'User',
      entityId: userId,
      performedBy: null,
      details: { entries },
    });
    logger.info('Deleted account pseudonymised in the audit trail', { userId, entries });
  }
  return { entries };
}

/** Accounts deleted with entries not pseudonymised yet (daily): up to 50 a run. */
export async function pseudonymiseDeletedAccounts(): Promise<{
  accounts: number;
  entries: number;
}> {
  // Entries by a deleted account, about one, or holding its records' details
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM (
      SELECT a."actorId" AS id FROM "AuditLog" a
      WHERE a."actorId" IS NOT NULL AND a."pseudonymisedAt" IS NULL
      UNION
      SELECT a."entityId" AS id FROM "AuditLog" a
      WHERE a.entity = 'User' AND a."entityId" IS NOT NULL AND a."pseudonymisedAt" IS NULL
      UNION
      SELECT a."subjectId" AS id FROM "AuditLog" a
      WHERE a."subjectId" IS NOT NULL AND a."pseudonymisedAt" IS NULL
    ) people
    WHERE id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = people.id)
    LIMIT 50`;
  let entries = 0;
  for (const row of rows) entries += (await pseudonymiseAccount(row.id)).entries;
  return { accounts: rows.length, entries };
}

// ── Legal holds ───────────────────────────────────────────────────────────

export async function listHolds() {
  return prisma.auditLegalHold.findMany({
    orderBy: [{ releasedAt: 'asc' }, { createdAt: 'desc' }],
    take: 200,
  });
}

export async function createHold(
  by: string,
  input: {
    name: string;
    reason: string;
    entity?: string | null;
    entityId?: string | null;
    actorId?: string | null;
    from?: string | null;
    to?: string | null;
  }
) {
  const from = input.from ? new Date(input.from) : null;
  const to = input.to ? new Date(input.to) : null;
  if ((from && isNaN(+from)) || (to && isNaN(+to)) || (from && to && from > to)) {
    throw new AppError("The hold's dates are not a period", 400, 'VALIDATION_ERROR');
  }
  if (!input.entity && !input.entityId && !input.actorId && !from && !to) {
    throw new AppError(
      'Say what the hold keeps: a record, a person or a period',
      400,
      'VALIDATION_ERROR'
    );
  }
  const hold = await prisma.auditLegalHold.create({
    data: {
      name: input.name.trim().slice(0, 200),
      reason: input.reason.trim().slice(0, 2000),
      entity: input.entity || null,
      entityId: input.entityId || null,
      actorId: input.actorId || null,
      from,
      to,
      createdBy: by,
    },
  });
  const matched = await prisma.auditLog.count({
    where: {
      AND: [
        hold.entity ? { entity: hold.entity } : {},
        hold.entityId ? { entityId: hold.entityId } : {},
        hold.actorId ? { OR: [{ actorId: hold.actorId }, { performedBy: hold.actorId }] } : {},
        from || to
          ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
          : {},
      ],
    },
  });
  return { ...hold, matched };
}

export async function releaseHold(id: string, by: string) {
  const hold = await prisma.auditLegalHold.findUnique({ where: { id } });
  if (!hold) throw new AppError('No such hold', 404, 'NOT_FOUND');
  if (hold.releasedAt) throw new AppError('This hold is released already', 409, 'ALREADY_RELEASED');
  return prisma.auditLegalHold.update({
    where: { id },
    data: { releasedAt: new Date(), releasedBy: by },
  });
}
