import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { sealAuditEntry } from '../services/audit-seal';
import { runAsJob } from './context';

/**
 * Module histories, mirrored into the audit trail (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Several modules keep their own timeline (a verification's events, a
 * claim's steps, a plan's versions). Every 10 minutes their new rows are
 * copied into the trail as `<MODULE>_HISTORY` entries, so a record's history
 * and a person's activity are complete in one place:
 * - each entry is dated when the event happened, and sealed when copied (so
 *   it checks as "unchanged since sealed");
 * - its id comes from the row's, so a copy that ran twice writes it once;
 * - only what the trail doesn't already have: a team's changes by its people
 *   and assisted hiring's staff and employer steps are written as they
 *   happen, so only the system's are copied; external job changes only when
 *   a person made them (the engine's are in its run entries);
 * - text a person wrote (messages, notes, bodies) stays in the module; the
 *   entry says one was there.
 * A cursor per module (Redis) remembers where it got to.
 */

interface Cursor {
  at: Date;
  id: string;
}

interface Mirrored {
  rowId: string;
  at: Date;
  action: string;
  entity: string;
  entityId: string | null;
  actorId: string | null;
  details: Record<string, unknown>;
}

interface MirrorSource {
  name: string;
  load(after: Cursor | null, take: number): Promise<Mirrored[]>;
}

const BATCH = 500;

/** Rows after the cursor, ordered by their time then id. */
function after(field: string, cursor: Cursor | null): object {
  if (!cursor) return {};
  return {
    OR: [{ [field]: { gt: cursor.at } }, { [field]: cursor.at, id: { gt: cursor.id } }],
  };
}

const order = <K extends string>(field: K) => [
  { [field]: 'asc' } as Record<K, 'asc'>,
  { id: 'asc' as const },
];

/** Says a person's text was there, without copying it. */
const hasText = (value: string | null | undefined) => (value ? { hasText: true } : {});

const SOURCES: MirrorSource[] = [
  {
    name: 'verification',
    load: async (cursor, take) =>
      (
        await prisma.verificationEvent.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'VERIFICATION_HISTORY',
        entity: 'Verification',
        entityId: r.requestId,
        actorId: r.actorId,
        details: { type: r.type, ...hasText(r.comments), metadata: r.metadata },
      })),
  },
  {
    // The team's own changes are written as they happen (team.service.ts)
    name: 'team',
    load: async (cursor, take) =>
      (
        await prisma.teamActivity.findMany({
          where: { actorUserId: null, ...after('createdAt', cursor) },
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'TEAM_HISTORY',
        entity: r.seatId ? 'EmployerTeamMember' : 'CompanyProfile',
        entityId: r.seatId ?? r.companyId,
        actorId: null,
        details: {
          type: r.action,
          companyId: r.companyId,
          targetUserId: r.targetUserId,
          data: r.data,
        },
      })),
  },
  {
    // Staff and employer steps are written as they happen
    name: 'assisted-hiring',
    load: async (cursor, take) =>
      (
        await prisma.assistedHiringEvent.findMany({
          where: { actor: 'SYSTEM', ...after('createdAt', cursor) },
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'ASSISTED_HIRING_HISTORY',
        entity: 'AssistedHiringRequest',
        entityId: r.requestId,
        actorId: null,
        details: { type: r.action, ...hasText(r.body), data: r.data },
      })),
  },
  {
    name: 'hiring-enquiry',
    load: async (cursor, take) =>
      (
        await prisma.hiringEnquiryActivity.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'HIRING_ENQUIRY_HISTORY',
        entity: 'HiringEnquiry',
        entityId: r.enquiryId,
        actorId: r.actorId,
        details: { type: r.type, ...hasText(r.body), metadata: r.metadata },
      })),
  },
  {
    // The payment provider's subscription events; the raw payload stays with the subscription
    name: 'subscription',
    load: async (cursor, take) =>
      (
        await prisma.subscriptionEvent.findMany({
          where: after('happenedAt', cursor),
          orderBy: order('happenedAt'),
          take,
          select: {
            id: true,
            subscriptionId: true,
            kind: true,
            happenedAt: true,
            payloadHash: true,
          },
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.happenedAt,
        action: 'SUBSCRIPTION_HISTORY',
        entity: 'Subscription',
        entityId: r.subscriptionId,
        actorId: null,
        details: { type: r.kind, payloadHash: r.payloadHash },
      })),
  },
  {
    name: 'plan-change',
    load: async (cursor, take) =>
      (
        await prisma.upgradeChange.findMany({
          where: after('executedAt', cursor),
          orderBy: order('executedAt'),
          take,
          select: {
            id: true,
            userId: true,
            fromPlanId: true,
            toPlanId: true,
            fromOrderId: true,
            toOrderId: true,
            prorationPaise: true,
            executedAt: true,
            createdById: true,
          },
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.executedAt,
        action: 'PLAN_CHANGE_HISTORY',
        entity: 'User',
        entityId: r.userId,
        actorId: r.createdById,
        details: {
          fromPlanId: r.fromPlanId,
          toPlanId: r.toPlanId,
          fromOrderId: r.fromOrderId,
          toOrderId: r.toOrderId,
          prorationPaise: r.prorationPaise,
        },
      })),
  },
  {
    name: 'plan-version',
    load: async (cursor, take) =>
      (
        await prisma.planVersion.findMany({
          where: after('publishedAt', cursor),
          orderBy: order('publishedAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.publishedAt,
        action: 'PLAN_VERSION_HISTORY',
        entity: 'Plan',
        entityId: r.planId,
        actorId: r.publishedById,
        details: { version: r.version, diff: r.diff },
      })),
  },
  {
    // The subject is kept; the body stays with the template's versions
    name: 'email-template',
    load: async (cursor, take) =>
      (
        await prisma.emailTemplateVersion.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
          select: {
            id: true,
            templateId: true,
            version: true,
            subject: true,
            createdBy: true,
            createdAt: true,
          },
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'EMAIL_TEMPLATE_HISTORY',
        entity: 'EmailTemplate',
        entityId: r.templateId,
        actorId: r.createdBy,
        details: { version: r.version, subject: r.subject },
      })),
  },
  {
    name: 'company-claim',
    load: async (cursor, take) =>
      (
        await prisma.companyClaimEvent.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'COMPANY_CLAIM_HISTORY',
        entity: 'CompanyClaim',
        entityId: r.claimId,
        actorId: r.actorId,
        details: { type: r.type, ...hasText(r.message ?? r.note), data: r.data },
      })),
  },
  {
    name: 'company-identity',
    load: async (cursor, take) =>
      (
        await prisma.companyIdentityCaseEvent.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'COMPANY_IDENTITY_HISTORY',
        entity: 'CompanyIdentityCase',
        entityId: r.caseId,
        actorId: r.actorId,
        details: { type: r.type, ...hasText(r.message), data: r.data },
      })),
  },
  {
    name: 'employer-notice',
    load: async (cursor, take) =>
      (
        await prisma.employerNoticeEvent.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'EMPLOYER_NOTICE_HISTORY',
        entity: 'JobSourceBoard',
        entityId: r.boardId,
        actorId: r.actorId,
        details: {
          type: r.type,
          noticeId: r.noticeId,
          channel: r.channel,
          reason: r.reason,
          evidence: r.evidence,
        },
      })),
  },
  {
    // The engine's own changes are in its run entries (EXTERNAL_JOBS_RUN)
    name: 'external-job-edit',
    load: async (cursor, take) =>
      (
        await prisma.externalJobLinkVersion.findMany({
          where: { actorId: { not: null }, ...after('createdAt', cursor) },
          orderBy: order('createdAt'),
          take,
          select: {
            id: true,
            linkId: true,
            version: true,
            changeType: true,
            action: true,
            diff: true,
            actorId: true,
            note: true,
            createdAt: true,
          },
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'EXTERNAL_JOB_EDIT_HISTORY',
        entity: 'ExternalJobLink',
        entityId: r.linkId,
        actorId: r.actorId,
        details: {
          version: r.version,
          changeType: r.changeType,
          action: r.action,
          diff: r.diff,
          ...hasText(r.note),
        },
      })),
  },
  {
    name: 'fraud-signal',
    load: async (cursor, take) =>
      (
        await prisma.fraudSignalEvent.findMany({
          where: after('createdAt', cursor),
          orderBy: order('createdAt'),
          take,
          select: {
            id: true,
            userId: true,
            orderId: true,
            paymentId: true,
            signal: true,
            severity: true,
            action: true,
            reviewedById: true,
            reviewedAt: true,
            notes: true,
            createdAt: true,
          },
        })
      ).map((r) => ({
        rowId: r.id,
        at: r.createdAt,
        action: 'FRAUD_SIGNAL_HISTORY',
        entity: r.orderId ? 'Order' : 'User',
        entityId: r.orderId ?? r.userId,
        actorId: null,
        details: {
          signal: r.signal,
          severity: r.severity,
          action: r.action,
          userId: r.userId,
          paymentId: r.paymentId,
          reviewedById: r.reviewedById,
          reviewedAt: r.reviewedAt,
          ...hasText(r.notes),
        },
      })),
  },
];

/** The same id for the same row, every time: a second copy is skipped. */
function mirrorId(source: string, rowId: string): string {
  const h = crypto.createHash('sha256').update(`audit-mirror:${source}:${rowId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const cursorKey = (name: string) => `audit:mirror:${name}`;

/** Copy every module's new history rows into the trail (every 10 minutes). */
export async function mirrorModuleHistories(): Promise<Record<string, number>> {
  return runAsJob('audit-mirror', async () => {
    const { redis } = await import('../config/redis');
    const copied: Record<string, number> = {};
    for (const source of SOURCES) {
      try {
        const saved = await redis.get(cursorKey(source.name));
        const [at, id] = saved ? saved.split('|') : [];
        const cursor = at && id ? { at: new Date(at), id } : null;
        const rows = await source.load(cursor, BATCH);
        if (rows.length === 0) continue;

        // A person's id links the entry only while their account exists
        const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
        const existing = new Set(
          actorIds.length
            ? (
                await prisma.user.findMany({
                  where: { id: { in: actorIds } },
                  select: { id: true },
                })
              ).map((u) => u.id)
            : []
        );
        const entries: Prisma.AuditLogUncheckedCreateInput[] = rows.map((r) => ({
          id: mirrorId(source.name, r.rowId),
          action: r.action,
          entity: r.entity,
          entityId: r.entityId,
          performedBy: r.actorId && existing.has(r.actorId) ? r.actorId : null,
          actorId: r.actorId,
          actorType: r.actorId ? 'USER' : 'SYSTEM',
          source: `mirror:${source.name}`,
          // Copied by a job: no request, IP or session of its own
          requestId: null,
          ipAddress: null,
          userAgent: null,
          country: null,
          city: null,
          details: {
            ...r.details,
            mirroredFrom: source.name,
            rowId: r.rowId,
          } as Prisma.InputJsonValue,
          createdAt: r.at,
        }));
        const result = await prisma.auditLog.createMany({
          data: entries.map(sealAuditEntry),
          skipDuplicates: true,
        });
        copied[source.name] = result.count;
        const last = rows[rows.length - 1];
        await redis.set(cursorKey(source.name), `${last.at.toISOString()}|${last.rowId}`);
      } catch (err) {
        // The next run starts again from the same cursor
        logger.warn(`Audit mirror of ${source.name} failed`, {
          err: err instanceof Error ? err.message : err,
        });
      }
    }
    if (Object.keys(copied).length) {
      logger.info('Module histories mirrored into the audit trail', copied);
    }
    return copied;
  });
}
