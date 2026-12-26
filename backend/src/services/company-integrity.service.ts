import crypto from 'crypto';
import {
  CompanyIdentityCaseKind,
  CompanyIdentityCaseSource,
  CompanyIdentityCaseStatus,
  CompanyIntegrityStatus,
  CompanyJoinRequestStatus,
  CompanyMatchStatus,
  IntegritySeverity,
  JobOrigin,
  JobStatus,
  Prisma,
  Role,
  TeamMemberStatus,
  VerificationStatus,
  VerificationType,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { maskPan } from '../utils/legal-identity';
import {
  companyHoldClearedEmail,
  companyReportReceivedEmail,
  companyRestrictedEmail,
  companyRestrictionLiftedEmail,
  companyUnderReviewEmail,
  identityAlertEmail,
} from '../templates/email/company-integrity';
import { frontendUrl } from './company-claim-notify';
import {
  notifyIntegrityReviewers,
  sendIntegrityEmail,
  tellUser,
  tellUserOnWhatsapp,
} from './company-integrity-notify';
import { getIntegritySettings } from './company-integrity-settings.service';
import { workItem } from './staff-work-items';
import {
  LEGAL_REASONS,
  NAME_REASONS,
  REASON_LABEL,
  evaluateIdentity,
  type IdentityMatch,
  type IdentityVerdict,
  type MatchReason,
} from './company-identity.service';
import { againstMain, closedItself } from './company-integrity-groups';

/**
 * Company integrity, part 2: cases, holds and what happens after
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A collision the checks let through (company-identity.service), one the
 * nightly sweep finds, a verified owner's "that's not us" and a public report
 * all become a CompanyIdentityCase: one per pair of companies and kind, so
 * new evidence lands on the case already open, and a dismissed case reopens
 * only for evidence it hasn't seen. Every step is a CompanyIdentityCaseEvent.
 *
 * Of companies that share a name, each has a case against the main one only
 * (company-integrity-groups.ts); one registered at sign-up has it once its
 * email is confirmed (`afterEmployerEmailVerified`); and the nightly sweep
 * closes the ones nothing supports any more.
 *
 * What a case can lead to, for the company under suspicion:
 *
 *   UNDER_REVIEW  set when someone goes ahead with a company named like a
 *                 verified one, a protected name or a known employer's
 *                 unclaimed page (or by a reviewer): the account works, but
 *                 its open jobs pause, it leaves search and the directory, and
 *                 nothing goes live until a reviewer clears it, it is verified
 *                 or claimed. A company that renamed itself after posting
 *                 jobs can't keep them live under the new name meanwhile.
 *   RESTRICTED    set by a reviewer (or at once when the verified owner says
 *                 "not us"): the same, plus no verification and no requests
 *                 to join it. Lifting it reopens the paused jobs that haven't
 *                 expired.
 *
 * Native jobs are PAUSED only by a hold or a restriction (employers and
 * moderators can't choose it; for external jobs it is the engine's
 * soft-hide), so clearing one reopens exactly those. The visibility to come
 * back to is kept in `integrityPrevPublic` (set only while one of them hides
 * the company). The nightly sweep puts right any open job or visible page
 * a held or restricted company still has.
 */

const SEVERITY_RANK: Record<IntegritySeverity, number> = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  CRITICAL: 3,
};
const higher = (a: IntegritySeverity, b: IntegritySeverity) =>
  SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;

const REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "INT-" and 8 characters without look-alikes. */
export function newCaseReference(): string {
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += REFERENCE_ALPHABET[crypto.randomInt(REFERENCE_ALPHABET.length)];
  }
  return `INT-${out}`;
}

export interface CaseSignal {
  code: string;
  label: string;
  detail?: string | null;
  at: string;
}

export function signalsOf(value: unknown): CaseSignal[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (s): s is CaseSignal =>
      !!s && typeof s === 'object' && typeof (s as CaseSignal).code === 'string'
  );
}

type Db = Prisma.TransactionClient | typeof prisma;

export async function addCaseEvent(
  db: Db,
  caseId: string,
  type: string,
  extra: { actorId?: string | null; message?: string | null; data?: unknown } = {}
): Promise<void> {
  await db.companyIdentityCaseEvent.create({
    data: {
      caseId,
      type,
      actorId: extra.actorId ?? null,
      message: extra.message ?? null,
      data: (extra.data ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

const OPEN = CompanyIdentityCaseStatus.OPEN;

/**
 * Two companies that look like one are the same case whichever of them came
 * first, and whether it's a number or the name they share. An impersonation
 * has a direction: one of them is the real one.
 */
const TWO_WAY: CompanyIdentityCaseKind[] = [
  CompanyIdentityCaseKind.DUPLICATE,
  CompanyIdentityCaseKind.SHARED_IDENTIFIER,
];

/**
 * The case there already is for a pair: an open one (the most serious, then
 * the oldest), else what a person decided last, else one that closed itself.
 * "They look like one company" is answered by an impersonation case about the
 * same two as well; an impersonation only by itself, as it is the graver one.
 */
export async function caseOfPair(
  subjectCompanyId: string,
  matchedCompanyId: string | null,
  kind: CompanyIdentityCaseKind
) {
  const [one, other] = [subjectCompanyId, matchedCompanyId];
  const keys =
    other && TWO_WAY.includes(kind)
      ? [...TWO_WAY, CompanyIdentityCaseKind.IMPERSONATION].flatMap((k) => [
          `${one}:${other}:${k}`,
          `${other}:${one}:${k}`,
        ])
      : [`${one}:${other ?? '-'}:${kind}`];
  const rows = await prisma.companyIdentityCase.findMany({ where: { pairKey: { in: keys } } });
  const standing = (c: (typeof rows)[number]) => (c.status === OPEN ? 0 : closedItself(c) ? 2 : 1);
  const [first] = rows.sort(
    (a, b) =>
      standing(a) - standing(b) ||
      (a.status === OPEN
        ? SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
          a.createdAt.getTime() - b.createdAt.getTime()
        : (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0))
  );
  return first ?? null;
}

export interface RecordedCase {
  id: string;
  reference: string;
  created: boolean;
  reopened: boolean;
  escalated: boolean;
  severity: IntegritySeverity;
}

function caseTitle(
  kind: CompanyIdentityCaseKind,
  subjectName: string,
  matchedName: string | null
): string {
  switch (kind) {
    case 'IMPERSONATION':
      return matchedName
        ? `Possible impersonation of ${matchedName}`
        : `Possible impersonation: ${subjectName}`;
    case 'SHARED_IDENTIFIER':
      return `Shared legal identifier: ${subjectName}${matchedName ? ` and ${matchedName}` : ''}`;
    case 'REPORT':
      return `${subjectName} was reported`;
    default:
      return `Possible duplicate: ${subjectName}${matchedName ? ` and ${matchedName}` : ''}`;
  }
}

/**
 * Open a case, or add to the one already there for the pair: new reasons or
 * a higher severity update an open case and reopen a closed one; nothing new
 * leaves a decided case alone, unless nobody decided it: one the sweep closed
 * by itself opens again. Reviewers hear about new, reopened and escalated
 * cases.
 */
export async function recordCase(args: {
  subjectCompanyId: string;
  matchedCompanyId: string | null;
  kind: CompanyIdentityCaseKind;
  severity: IntegritySeverity;
  source: CompanyIdentityCaseSource;
  signals: Array<{ code: string; label: string; detail?: string | null }>;
  actorId?: string | null;
  report?: {
    reporterUserId?: string | null;
    reporterEmail?: string | null;
    reason: string;
    message?: string | null;
  };
  message?: string | null;
}): Promise<RecordedCase | null> {
  if (args.subjectCompanyId === args.matchedCompanyId) return null;
  const pairKey = `${args.subjectCompanyId}:${args.matchedCompanyId ?? '-'}:${args.kind}`;
  const at = new Date().toISOString();
  const incoming = args.signals.map((s) => ({ ...s, detail: s.detail ?? null, at }));
  const codes = [...new Set(incoming.map((s) => s.code))];

  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await caseOfPair(args.subjectCompanyId, args.matchedCompanyId, args.kind);
    if (!existing) {
      try {
        const created = await prisma.$transaction(async (tx) => {
          const row = await tx.companyIdentityCase.create({
            data: {
              reference: newCaseReference(),
              kind: args.kind,
              severity: args.severity,
              source: args.source,
              subjectCompanyId: args.subjectCompanyId,
              matchedCompanyId: args.matchedCompanyId,
              pairKey,
              signals: incoming as unknown as Prisma.InputJsonValue,
              reasonCodes: codes,
              reporterUserId: args.report?.reporterUserId ?? null,
              reporterEmail: args.report?.reporterEmail ?? null,
              reportReason: args.report?.reason ?? null,
              reportMessage: args.report?.message ?? null,
            },
            select: { id: true, reference: true },
          });
          await addCaseEvent(tx, row.id, 'OPENED', {
            actorId: args.actorId,
            message: args.message,
            data: { source: args.source, codes, severity: args.severity },
          });
          return row;
        });
        void announce(created.id, 'opened');
        return {
          ...created,
          created: true,
          reopened: false,
          escalated: false,
          severity: args.severity,
        };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
    }

    const seen = new Set(existing.reasonCodes);
    const newCodes = codes.filter((c) => !seen.has(c));
    const severity = higher(existing.severity, args.severity);
    const escalated = severity !== existing.severity;
    const isReport = args.source === CompanyIdentityCaseSource.REPORT;
    const reopen = existing.status !== OPEN;
    const cameBack = reopen && closedItself(existing);
    if (newCodes.length === 0 && !escalated && !isReport && !cameBack) {
      return {
        id: existing.id,
        reference: existing.reference,
        created: false,
        reopened: false,
        escalated: false,
        severity: existing.severity,
      };
    }
    const signals = [
      ...signalsOf(existing.signals),
      ...incoming.filter((s) => !seen.has(s.code) || isReport),
    ].slice(-60);
    await prisma.$transaction(async (tx) => {
      await tx.companyIdentityCase.update({
        where: { id: existing.id },
        data: {
          severity,
          // A number they shared, and now the name too
          ...(TWO_WAY.includes(existing.kind) && args.kind === CompanyIdentityCaseKind.DUPLICATE
            ? { kind: args.kind }
            : {}),
          signals: signals as unknown as Prisma.InputJsonValue,
          reasonCodes: [...seen, ...newCodes],
          ...(args.report
            ? {
                reporterUserId: args.report.reporterUserId ?? null,
                reporterEmail: args.report.reporterEmail ?? null,
                reportReason: args.report.reason,
                reportMessage: args.report.message ?? null,
              }
            : {}),
          ...(reopen
            ? {
                status: OPEN,
                resolution: null,
                decidedBy: null,
                decidedAt: null,
                ...(cameBack ? { decisionNote: null } : {}),
              }
            : {}),
        },
      });
      await addCaseEvent(
        tx,
        existing.id,
        reopen ? 'REOPENED' : isReport ? 'REPORTED' : escalated ? 'ESCALATED' : 'SIGNAL',
        {
          actorId: args.actorId,
          message: args.message ?? (cameBack ? 'What had closed it no longer holds.' : null),
          data: { source: args.source, newCodes, severity },
        }
      );
    });
    if (reopen || escalated || isReport) {
      void announce(existing.id, reopen ? 'reopened' : 'updated');
    }
    return {
      id: existing.id,
      reference: existing.reference,
      created: false,
      reopened: reopen,
      escalated,
      severity,
    };
  }
  return null;
}

/** Tell reviewers about a case, in its own words. */
async function announce(caseId: string, what: 'opened' | 'reopened' | 'updated'): Promise<void> {
  try {
    const row = await prisma.companyIdentityCase.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        reference: true,
        kind: true,
        severity: true,
        signals: true,
        subject: { select: { companyName: true } },
        matched: { select: { companyName: true, isVerified: true } },
      },
    });
    if (!row) return;
    const latest = signalsOf(row.signals).slice(-4);
    const lines = latest.map((s) => `• ${s.label}${s.detail ? `: ${s.detail}` : ''}`);
    await notifyIntegrityReviewers({
      caseId: row.id,
      reference: row.reference,
      severity: row.severity,
      title: `${what === 'reopened' ? 'Reopened: ' : what === 'updated' ? 'Update: ' : ''}${caseTitle(row.kind, row.subject.companyName, row.matched?.companyName ?? null)}`,
      summary: [
        `${row.subject.companyName}${row.matched ? ` / ${row.matched.companyName}${row.matched.isVerified ? ' (verified)' : ''}` : ''}`,
        ...lines,
      ].join('\n'),
    });
  } catch (err) {
    logger.warn('Company integrity case not announced', {
      caseId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── Cases from the identity checks ──────────────────────────────────────

function signalFor(
  reason: MatchReason,
  m: IdentityMatch,
  verdict: IdentityVerdict,
  subjectName: string | null
): { code: string; label: string; detail: string | null } {
  const id = verdict.normalised;
  let detail: string | null = null;
  if (NAME_REASONS.includes(reason)) {
    detail = `"${subjectName ?? id.name ?? ''}" and "${m.company.companyName}"${m.nameScore !== null && m.nameScore < 1 ? ` (${Math.round(m.nameScore * 100)}% alike)` : ''}`;
  } else if (reason === 'DOMAIN') detail = id.domain;
  else if (reason === 'EMAIL_DOMAIN') detail = id.emailDomain;
  else if (reason === 'GSTIN') detail = id.gstin;
  else if (reason === 'PAN') detail = maskPan(id.pan);
  else if (reason === 'CIN') detail = id.cin;
  else if (reason === 'LLPIN') detail = id.llpin;
  return { code: reason, label: REASON_LABEL[reason], detail };
}

function kindFor(m: IdentityMatch): CompanyIdentityCaseKind {
  if (
    m.reasons.some((r) => LEGAL_REASONS.includes(r)) &&
    !m.reasons.some((r) => !LEGAL_REASONS.includes(r))
  ) {
    return CompanyIdentityCaseKind.SHARED_IDENTIFIER;
  }
  // A held look-alike of a known employer's unclaimed page is checked for the same thing
  return m.verified || (m.unclaimed && m.decision === 'CONFIRM')
    ? CompanyIdentityCaseKind.IMPERSONATION
    : CompanyIdentityCaseKind.DUPLICATE;
}

/**
 * Cases for what a save let through: a confirmed collision with a verified
 * company (HIGH), a protected name (HIGH), a flagged one (MEDIUM). Of several
 * companies with one name, only the main one gets a case, and its evidence
 * says how many more there are (againstMain). Returns the cases touched.
 * Never throws: the save already happened.
 */
export async function openCasesFromVerdict(args: {
  subjectCompanyId: string;
  subjectName: string | null;
  verdict: IdentityVerdict;
  source: CompanyIdentityCaseSource;
  /** The owner confirmed it is a different business */
  confirmed: boolean;
  /** Unclaimed pages the owner said are their company (registration's "link it") */
  linkedCompanyIds?: string[] | null;
  /** Alert verified owners now (their email is confirmed); else after email verification */
  alertNow: boolean;
}): Promise<RecordedCase[]> {
  const out: RecordedCase[] = [];
  try {
    const found = args.verdict.matches.filter(
      (m) => m.decision === 'CONFIRM' || m.decision === 'FLAG'
    );
    for (const m of againstMain(found)) {
      const signals = m.reasons.map((r) => signalFor(r, m, args.verdict, args.subjectName));
      if (m.others > 0) {
        signals[0].detail = [
          signals[0].detail,
          `${m.others} more ${m.others === 1 ? 'company has' : 'companies have'} it too`,
        ]
          .filter(Boolean)
          .join('; ');
      }
      if (m.decision === 'CONFIRM' && args.linkedCompanyIds?.includes(m.company.id)) {
        signals.push({
          code: 'SAYS_PAGE_IS_THEIRS',
          label: 'The owner says this page is their company',
          detail: null,
        });
      } else if (m.decision === 'CONFIRM' && args.confirmed) {
        signals.push({
          code: 'CONFIRMED_DIFFERENT',
          label: 'The owner confirmed it is a different business',
          detail: null,
        });
      }
      const recorded = await recordCase({
        subjectCompanyId: args.subjectCompanyId,
        matchedCompanyId: m.company.id,
        kind: kindFor(m),
        severity: m.decision === 'CONFIRM' ? IntegritySeverity.HIGH : IntegritySeverity.MEDIUM,
        source: args.source,
        signals,
      });
      if (recorded) out.push(recorded);
    }
    for (const b of args.verdict.blocks) {
      if (b.action !== 'REVIEW') continue;
      const recorded = await recordCase({
        subjectCompanyId: args.subjectCompanyId,
        matchedCompanyId: null,
        kind: CompanyIdentityCaseKind.IMPERSONATION,
        severity: IntegritySeverity.HIGH,
        source: args.source,
        signals: [
          {
            code: 'PROTECTED_NAME',
            label: 'Uses a protected name',
            detail: `"${args.subjectName ?? ''}" contains "${b.value}"`,
          },
          ...(args.confirmed
            ? [
                {
                  code: 'CONFIRMED_DIFFERENT',
                  label: 'The owner confirmed it is a different business',
                  detail: null,
                },
              ]
            : []),
        ],
      });
      if (recorded) out.push(recorded);
    }
    if (args.alertNow) {
      for (const c of out) {
        if (SEVERITY_RANK[c.severity] >= SEVERITY_RANK.HIGH) await alertVerifiedOwner(c.id);
      }
    }
  } catch (err) {
    logger.error('Company integrity cases not opened', {
      companyId: args.subjectCompanyId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return out;
}

/**
 * An existing company tried to take another's GSTIN, CIN, LLPIN, verified
 * PAN or verified domain and was refused: reviewers should know who tried.
 */
export async function recordRefusedAttempt(args: {
  subjectCompanyId: string;
  subjectName: string | null;
  verdict: IdentityVerdict;
  source: CompanyIdentityCaseSource;
}): Promise<void> {
  try {
    for (const m of args.verdict.matches) {
      if (m.decision !== 'BLOCK') continue;
      await recordCase({
        subjectCompanyId: args.subjectCompanyId,
        matchedCompanyId: m.company.id,
        kind: kindFor(m),
        severity: IntegritySeverity.HIGH,
        source: args.source,
        signals: m.reasons.map((r) => {
          const s = signalFor(r, m, args.verdict, args.subjectName);
          return {
            ...s,
            code: `TRIED_${s.code}`,
            label: `Tried to save: ${s.label.toLowerCase()}`,
          };
        }),
        message: 'The save was refused.',
      });
    }
  } catch (err) {
    logger.warn('Refused identity attempt not recorded', {
      companyId: args.subjectCompanyId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── Holds and restrictions ──────────────────────────────────────────────

/** Why a company is held, in the employer's words (`integrityReason`). */
export const HOLD_REASON = {
  VERIFIED_NAME: 'Its name is like that of a company already verified on Hire Adda.',
  UNCLAIMED_PAGE:
    'Its name or website is that of a company whose page on Hire Adda is made from its public job listings.',
  PROTECTED_NAME: 'Its name uses a name protected on Hire Adda.',
  REVIEWER: 'Our integrity team is checking it.',
} as const;

/** The reason shown for a hold set before reasons were recorded. */
export const UNDER_REVIEW_REASON = HOLD_REASON.VERIFIED_NAME;

/** Why going ahead with this verdict holds the company. */
export function holdReasonFor(verdict: IdentityVerdict): string {
  const confirmed = verdict.matches.filter((m) => m.decision === 'CONFIRM');
  if (confirmed.some((m) => m.verified)) return HOLD_REASON.VERIFIED_NAME;
  if (confirmed.some((m) => m.unclaimed)) return HOLD_REASON.UNCLAIMED_PAGE;
  if (verdict.blocks.some((b) => b.action === 'REVIEW')) return HOLD_REASON.PROTECTED_NAME;
  return HOLD_REASON.VERIFIED_NAME;
}

/** Refuse a job going live for a company that isn't clear. */
export function assertCanPublishJobs(company: {
  integrityStatus: CompanyIntegrityStatus;
  integrityReason?: string | null;
}): void {
  if (company.integrityStatus === CompanyIntegrityStatus.RESTRICTED) {
    throw new AppError(
      `Your company is restricted, so its jobs can't go live.${company.integrityReason ? ` ${company.integrityReason}` : ''} Write to support@hireadda.in to resolve it.`,
      403,
      'COMPANY_RESTRICTED'
    );
  }
  if (company.integrityStatus === CompanyIntegrityStatus.UNDER_REVIEW) {
    throw new AppError(
      `We're checking your company's identity, so its jobs can't go live yet. ${company.integrityReason ?? UNDER_REVIEW_REASON} Verifying your company (GST certificate or the owner's ID) is the fastest way through.`,
      403,
      'COMPANY_UNDER_REVIEW'
    );
  }
}

/**
 * A moderator or super-admin putting a held or restricted company's job live
 * (the job editor, moderation): refused, so the hold or restriction is
 * cleared where it was set, which reopens every job it paused in one go.
 */
export function assertAdminCanPublish(company: {
  companyName: string;
  integrityStatus: CompanyIntegrityStatus;
}): void {
  if (company.integrityStatus === CompanyIntegrityStatus.CLEAR) return;
  const restricted = company.integrityStatus === CompanyIntegrityStatus.RESTRICTED;
  throw new AppError(
    `${company.companyName} is ${restricted ? 'restricted' : 'held for an identity check'}, so its jobs can't go live. ${restricted ? 'Lift the restriction' : 'Clear the hold'} in Company Integrity first: the jobs it paused reopen with it.`,
    409,
    'COMPANY_NOT_CLEAR'
  );
}

// Jobs and visibility under a hold or restriction. `Db` is the transaction
// the status change runs in, so both land together.

/** Pause a company's open native jobs; returns their ids. */
async function pauseOpenJobs(db: Db, companyId: string): Promise<string[]> {
  const open = await db.jobPost.findMany({
    where: { companyId, origin: JobOrigin.NATIVE, status: JobStatus.OPEN },
    select: { id: true },
  });
  const ids = open.map((j) => j.id);
  if (ids.length) {
    await db.jobPost.updateMany({
      where: { id: { in: ids }, status: JobStatus.OPEN },
      data: { status: JobStatus.PAUSED },
    });
  }
  return ids;
}

/** Reopen the native jobs a hold or restriction paused; those past their expiry close as expired. */
async function reopenPausedJobs(
  db: Db,
  companyId: string,
  now: Date
): Promise<{ reopened: number; expired: number; reopenedIds: string[] }> {
  const paused = await db.jobPost.findMany({
    where: { companyId, origin: JobOrigin.NATIVE, status: JobStatus.PAUSED },
    select: { id: true, expiresAt: true },
  });
  const live = paused.filter((j) => !j.expiresAt || j.expiresAt > now).map((j) => j.id);
  const expired = paused.filter((j) => j.expiresAt && j.expiresAt <= now).map((j) => j.id);
  if (live.length) {
    await db.jobPost.updateMany({
      where: { id: { in: live }, status: JobStatus.PAUSED },
      data: { status: JobStatus.OPEN, closedAt: null, closedReason: null },
    });
  }
  if (expired.length) {
    await db.jobPost.updateMany({
      where: { id: { in: expired }, status: JobStatus.PAUSED },
      data: { status: JobStatus.EXPIRED },
    });
  }
  return { reopened: live.length, expired: expired.length, reopenedIds: live };
}

/**
 * The company's webhooks hear its jobs paused or reopened by a hold
 * (services/webhooks), once the change is committed. Fire-and-forget.
 */
function announceHeldJobs(event: 'job.paused' | 'job.reopened', jobIds: string[]): void {
  if (jobIds.length === 0) return;
  void (async () => {
    const { emitJobEvent } = await import('./webhooks/emit');
    for (const id of jobIds) {
      await emitJobEvent(event, id, {
        previousStatus: event === 'job.paused' ? JobStatus.OPEN : JobStatus.PAUSED,
      });
    }
  })().catch(() => {});
}

/**
 * What a review hold takes down (the status is already UNDER_REVIEW): the
 * company's open native jobs pause and it leaves search and the directory,
 * its visibility kept for when the hold clears. Idempotent; a company that
 * isn't held is left alone.
 */
export async function applyHoldEffects(
  companyId: string,
  opts: { caseId?: string | null } = {}
): Promise<{ pausedJobs: number }> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      slug: true,
      integrityStatus: true,
      publicSearchable: true,
      integrityPrevPublic: true,
    },
  });
  if (!company || company.integrityStatus !== CompanyIntegrityStatus.UNDER_REVIEW) {
    return { pausedJobs: 0 };
  }
  const ids = await prisma.$transaction(async (tx) => {
    const paused = await pauseOpenJobs(tx, companyId);
    await tx.companyProfile.updateMany({
      where: { id: companyId, integrityStatus: CompanyIntegrityStatus.UNDER_REVIEW },
      data: {
        // The visibility to come back to, recorded the first time only
        ...(company.integrityPrevPublic === null
          ? { integrityPrevPublic: company.publicSearchable }
          : {}),
        publicSearchable: false,
      },
    });
    if (opts.caseId && paused.length) {
      const row = await tx.companyIdentityCase.findUnique({
        where: { id: opts.caseId },
        select: { pausedJobIds: true },
      });
      await tx.companyIdentityCase.update({
        where: { id: opts.caseId },
        data: { pausedJobIds: [...new Set([...(row?.pausedJobIds ?? []), ...paused])] },
      });
    }
    return paused;
  });
  if (ids.length || company.publicSearchable) await bumpCompany(company.slug);
  if (ids.length) {
    logger.info(`Company ${companyId} held for review: ${ids.length} job(s) paused`);
    announceHeldJobs('job.paused', ids);
  }
  return { pausedJobs: ids.length };
}

/**
 * Undo what a hold or restriction took down, in the transaction that clears
 * it: the paused jobs reopen (or close as expired) and the company's
 * visibility comes back as it was. A company it never hid keeps its own.
 */
export async function releaseHoldEffects(
  db: Db,
  company: { id: string; integrityPrevPublic: boolean | null },
  now: Date
): Promise<{ reopened: number; expired: number; reopenedIds: string[] }> {
  const jobs = await reopenPausedJobs(db, company.id, now);
  if (company.integrityPrevPublic !== null) {
    await db.companyProfile.update({
      where: { id: company.id },
      data: { publicSearchable: company.integrityPrevPublic, integrityPrevPublic: null },
    });
  }
  await db.companyIdentityCase.updateMany({
    where: { subjectCompanyId: company.id },
    data: { pausedJobIds: [] },
  });
  return jobs;
}

/** Tell a company's owner it was held for review (once, when the hold is set). */
export async function tellHeldForReview(companyId: string): Promise<void> {
  try {
    const company = await prisma.companyProfile.findUnique({
      where: { id: companyId },
      select: {
        companyName: true,
        integrityReason: true,
        publicSearchable: true,
        user: { select: { id: true, email: true, firstName: true } },
      },
    });
    if (!company?.user) return;
    const pausedJobs = await prisma.jobPost.count({
      where: { companyId, origin: JobOrigin.NATIVE, status: JobStatus.PAUSED },
    });
    await sendIntegrityEmail(
      company.user.email,
      companyUnderReviewEmail({
        name: company.user.firstName ?? 'there',
        companyName: company.companyName,
        verifyUrl: frontendUrl('/employer/verification'),
        reason: company.integrityReason,
        pausedJobs,
        hidden: !company.publicSearchable,
      })
    );
    const meanwhile =
      pausedJobs > 0
        ? ` Until then its page is hidden and its ${pausedJobs} open job${pausedJobs === 1 ? ' is' : 's are'} paused.`
        : '';
    await tellUser({
      userId: company.user.id,
      title: 'A quick identity check',
      message: `${company.companyName}'s jobs go live once we've checked it.${meanwhile} Verifying your company is the fastest way through.`,
      link: '/employer/verification',
      type: 'WARNING',
    });
    await tellUserOnWhatsapp({
      userId: company.user.id,
      companyName: company.companyName,
      update: { kind: 'underReview' },
      path: '/employer/verification',
    });
  } catch (err) {
    logger.warn('Held-for-review notice not sent', {
      companyId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

async function bumpCompany(slug: string | null): Promise<void> {
  try {
    const { SEARCH_TAGS, bumpTags, companySlugTag } = await import('./cache-tags');
    await bumpTags([
      SEARCH_TAGS.employers,
      SEARCH_TAGS.jobs,
      ...(slug ? [companySlugTag(slug)] : []),
    ]);
  } catch (err) {
    logger.warn('Company caches not bumped', { err: err instanceof Error ? err.message : err });
  }
}

/**
 * Clear a review hold: a reviewer found the company is genuine, or it was
 * verified (`viaVerification`: the verification email already told them).
 * The jobs the hold paused reopen and the company is visible again. Open
 * duplicate and impersonation cases about it are resolved with `resolution`.
 */
export async function clearReviewHold(args: {
  companyId: string;
  actorId: string | null;
  note?: string | null;
  resolution: string;
  viaVerification?: boolean;
}): Promise<boolean> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: args.companyId },
    select: {
      id: true,
      slug: true,
      companyName: true,
      integrityStatus: true,
      integrityPrevPublic: true,
      user: { select: { id: true, email: true, firstName: true } },
    },
  });
  if (!company) throw new AppError('Company not found', 404);
  const now = new Date();
  let reopenedJobs = 0;
  let reopenedIds: string[] = [];
  const cleared = await prisma.$transaction(async (tx) => {
    const res = await tx.companyProfile.updateMany({
      where: { id: company.id, integrityStatus: CompanyIntegrityStatus.UNDER_REVIEW },
      data: {
        integrityStatus: CompanyIntegrityStatus.CLEAR,
        integrityReason: null,
        integrityUpdatedAt: now,
        integrityUpdatedBy: args.actorId,
      },
    });
    if (res.count > 0) {
      const released = await releaseHoldEffects(tx, company, now);
      reopenedJobs = released.reopened;
      reopenedIds = released.reopenedIds;
    }
    const open = await tx.companyIdentityCase.findMany({
      where: {
        subjectCompanyId: company.id,
        status: OPEN,
        kind: { in: [CompanyIdentityCaseKind.IMPERSONATION, CompanyIdentityCaseKind.DUPLICATE] },
      },
      select: { id: true },
    });
    if (open.length) {
      await tx.companyIdentityCase.updateMany({
        where: { id: { in: open.map((c) => c.id) } },
        data: {
          status: CompanyIdentityCaseStatus.RESOLVED,
          resolution: args.resolution,
          decidedBy: args.actorId,
          decidedAt: now,
          decisionNote: args.note ?? null,
        },
      });
      await tx.companyIdentityCaseEvent.createMany({
        data: open.map((c) => ({
          caseId: c.id,
          type: 'RESOLVED',
          actorId: args.actorId,
          message: args.note ?? null,
          data: {
            resolution: args.resolution,
            holdCleared: res.count > 0,
          } as Prisma.InputJsonValue,
        })),
      });
    }
    return res.count > 0;
  });
  if (cleared) await bumpCompany(company.slug);
  if (cleared) announceHeldJobs('job.reopened', reopenedIds);
  if (cleared && !args.viaVerification && company.user) {
    await sendIntegrityEmail(
      company.user.email,
      companyHoldClearedEmail({
        name: company.user.firstName ?? 'there',
        companyName: company.companyName,
        dashboardUrl: frontendUrl('/employer/jobs/new'),
        reopenedJobs,
      })
    );
    await tellUser({
      userId: company.user.id,
      title: 'Your company passed our check',
      message: `${company.companyName}'s jobs can go live now.${reopenedJobs > 0 ? ` ${reopenedJobs} paused job${reopenedJobs === 1 ? ' is' : 's are'} live again.` : ''}`,
      link: '/employer/jobs/new',
      type: 'SUCCESS',
    });
    await tellUserOnWhatsapp({
      userId: company.user.id,
      companyName: company.companyName,
      update: { kind: 'checkPassed' },
      path: '/employer/jobs',
    });
  }
  return cleared;
}

/**
 * Restrict a company: its open native jobs pause, it leaves search and the
 * directory, nothing new goes live and its badge can be taken off.
 */
export async function restrictCompany(args: {
  companyId: string;
  /** null: the system (a verified owner said "not us") */
  actorId: string | null;
  /** Shown to the employer */
  reason: string;
  caseId?: string | null;
  revokeBadge?: boolean;
}): Promise<{ pausedJobs: number; alreadyRestricted: boolean }> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: args.companyId },
    select: {
      id: true,
      userId: true,
      slug: true,
      origin: true,
      companyName: true,
      isVerified: true,
      publicSearchable: true,
      integrityStatus: true,
      integrityPrevPublic: true,
      user: { select: { id: true, email: true, firstName: true } },
    },
  });
  if (!company) throw new AppError('Company not found', 404);
  if (!company.userId) {
    throw new AppError(
      'An unclaimed page has no account to restrict. Hide it or merge it from the case instead.',
      409,
      'UNCLAIMED_NOT_RESTRICTABLE'
    );
  }
  const already = company.integrityStatus === CompanyIntegrityStatus.RESTRICTED;
  const now = new Date();
  const paused = await prisma.$transaction(async (tx) => {
    // A held company's jobs are already paused: these are any still open
    const ids = await pauseOpenJobs(tx, company.id);
    await tx.companyProfile.update({
      where: { id: company.id },
      data: {
        integrityStatus: CompanyIntegrityStatus.RESTRICTED,
        integrityReason: args.reason,
        integrityUpdatedAt: now,
        integrityUpdatedBy: args.actorId,
        // The visibility to come back to, recorded the first time only (a
        // hold that hid the company first already recorded it)
        ...(company.integrityPrevPublic === null
          ? { integrityPrevPublic: company.publicSearchable }
          : {}),
        publicSearchable: false,
      },
    });
    // Pending requests to join an impostor go nowhere
    await tx.companyJoinRequest.updateMany({
      where: { companyId: company.id, status: CompanyJoinRequestStatus.PENDING },
      data: {
        status: CompanyJoinRequestStatus.CANCELLED,
        decidedAt: now,
        decisionNote: 'The company was restricted.',
      },
    });
    if (args.caseId) {
      const row = await tx.companyIdentityCase.findUnique({
        where: { id: args.caseId },
        select: { pausedJobIds: true },
      });
      await tx.companyIdentityCase.update({
        where: { id: args.caseId },
        data: { pausedJobIds: [...new Set([...(row?.pausedJobIds ?? []), ...ids])] },
      });
      await addCaseEvent(tx, args.caseId, 'RESTRICTED', {
        actorId: args.actorId,
        message: args.reason,
        data: { pausedJobs: ids.length, revokeBadge: Boolean(args.revokeBadge) },
      });
    }
    return ids.length;
  });

  if (args.revokeBadge && company.isVerified) {
    try {
      const { verificationService } = await import('./verification.service');
      await verificationService.revokeCompanyVerification(
        company.userId,
        args.actorId,
        `Restricted by our integrity team: ${args.reason}`
      );
    } catch (err) {
      logger.warn('Restricted company badge not revoked', {
        companyId: company.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  await bumpCompany(company.slug);
  if (company.user && !already) {
    const ref = args.caseId
      ? ((
          await prisma.companyIdentityCase.findUnique({
            where: { id: args.caseId },
            select: { reference: true },
          })
        )?.reference ?? '—')
      : '—';
    await sendIntegrityEmail(
      company.user.email,
      companyRestrictedEmail({
        name: company.user.firstName ?? 'there',
        companyName: company.companyName,
        reason: args.reason,
        reference: ref,
        // With those a hold already paused
        pausedJobs: await prisma.jobPost.count({
          where: { companyId: company.id, origin: JobOrigin.NATIVE, status: JobStatus.PAUSED },
        }),
        supportUrl: frontendUrl('/employer/help'),
      })
    );
    await tellUser({
      userId: company.user.id,
      title: 'Your company is restricted',
      message: args.reason.slice(0, 300),
      link: '/employer/verification',
      type: 'ERROR',
    });
    await tellUserOnWhatsapp({
      userId: company.user.id,
      companyName: company.companyName,
      update: { kind: 'restricted' },
      path: '/employer/verification',
    });
  }
  logger.info(
    `Company ${company.id} restricted by ${args.actorId ?? 'the system'} (${paused} job(s) paused)`
  );
  return { pausedJobs: paused, alreadyRestricted: already };
}

/** Lift a restriction: visibility back as it was, paused jobs that haven't expired reopen. */
export async function liftRestriction(args: {
  companyId: string;
  actorId: string;
  note?: string | null;
  caseId?: string | null;
}): Promise<{ reopenedJobs: number }> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: args.companyId },
    select: {
      id: true,
      slug: true,
      companyName: true,
      integrityStatus: true,
      integrityPrevPublic: true,
      user: { select: { id: true, email: true, firstName: true } },
    },
  });
  if (!company) throw new AppError('Company not found', 404);
  if (company.integrityStatus !== CompanyIntegrityStatus.RESTRICTED) {
    throw new AppError('This company is not restricted.', 409, 'NOT_RESTRICTED');
  }
  const now = new Date();
  let reopenedIds: string[] = [];
  const reopened = await prisma.$transaction(async (tx) => {
    await tx.companyProfile.update({
      where: { id: company.id },
      data: {
        integrityStatus: CompanyIntegrityStatus.CLEAR,
        integrityReason: null,
        integrityUpdatedAt: now,
        integrityUpdatedBy: args.actorId,
      },
    });
    // A restriction always hid the company: visible again as it was before
    const jobs = await releaseHoldEffects(
      tx,
      { id: company.id, integrityPrevPublic: company.integrityPrevPublic ?? true },
      now
    );
    if (args.caseId) {
      await addCaseEvent(tx, args.caseId, 'LIFTED', {
        actorId: args.actorId,
        message: args.note ?? null,
        data: { reopenedJobs: jobs.reopened, expiredJobs: jobs.expired },
      });
    }
    reopenedIds = jobs.reopenedIds;
    return jobs.reopened;
  });
  await bumpCompany(company.slug);
  announceHeldJobs('job.reopened', reopenedIds);
  if (company.user) {
    await sendIntegrityEmail(
      company.user.email,
      companyRestrictionLiftedEmail({
        name: company.user.firstName ?? 'there',
        companyName: company.companyName,
        reopenedJobs: reopened,
        dashboardUrl: frontendUrl('/employer'),
      })
    );
    await tellUser({
      userId: company.user.id,
      title: 'Restriction lifted',
      message: `${company.companyName} is visible again and can post jobs.`,
      link: '/employer',
      type: 'SUCCESS',
    });
    await tellUserOnWhatsapp({
      userId: company.user.id,
      companyName: company.companyName,
      update: { kind: 'restrictionLifted' },
      // company_cleared's button reads "View Jobs" (the held jobs reopened above)
      path: '/employer/jobs',
    });
  }
  return { reopenedJobs: reopened };
}

// ── The verified company's owner ────────────────────────────────────────

function matchedOnWords(codes: string[]): string {
  if (codes.includes('DOMAIN') || codes.includes('EMAIL_DOMAIN')) return "your company's domain";
  if (codes.includes('PROTECTED_NAME')) return 'a name you protect';
  return 'the same name';
}

/**
 * Tell a verified company's owner that a new account looks like theirs:
 * once per case, for a HIGH or CRITICAL case, from an account whose email
 * is confirmed (a throwaway sign-up that never confirmed doesn't count).
 */
export async function alertVerifiedOwner(caseId: string): Promise<boolean> {
  try {
    const settings = await getIntegritySettings();
    if (!settings.alerts.notifyVerifiedOwners) return false;
    const row = await prisma.companyIdentityCase.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        reference: true,
        status: true,
        severity: true,
        reasonCodes: true,
        ownerAlertedAt: true,
        createdAt: true,
        subject: {
          select: {
            companyName: true,
            user: { select: { isEmailVerified: true } },
          },
        },
        matched: {
          select: {
            companyName: true,
            isVerified: true,
            user: { select: { id: true, email: true, firstName: true, isActive: true } },
          },
        },
      },
    });
    if (!row || row.status !== OPEN || row.ownerAlertedAt) return false;
    if (SEVERITY_RANK[row.severity] < SEVERITY_RANK.HIGH) return false;
    const owner = row.matched?.user;
    if (!row.matched?.isVerified || !owner?.isActive) return false;
    if (row.subject.user && !row.subject.user.isEmailVerified) return false;

    const claimed = await prisma.companyIdentityCase.updateMany({
      where: { id: row.id, ownerAlertedAt: null },
      data: { ownerAlertedAt: new Date() },
    });
    if (claimed.count === 0) return false;
    const link = `/employer/verification?alert=${row.id}`;
    await sendIntegrityEmail(
      owner.email,
      identityAlertEmail({
        name: owner.firstName ?? 'there',
        companyName: row.matched.companyName,
        otherName: row.subject.companyName,
        matchedOn: matchedOnWords(row.reasonCodes),
        createdAt: row.createdAt,
        link: frontendUrl(link),
        reference: row.reference,
      })
    );
    await tellUser({
      userId: owner.id,
      title: `Is "${row.subject.companyName}" you?`,
      message: `A new account looks like ${row.matched.companyName}. Tell us whether you know it.`,
      link,
      type: 'WARNING',
      metadata: { caseId: row.id },
    });
    await tellUserOnWhatsapp({
      userId: owner.id,
      companyName: row.matched.companyName,
      update: { kind: 'similarNameAccount' },
      path: link,
    });
    await addCaseEvent(prisma, row.id, 'OWNER_ALERTED', {
      data: { ownerId: owner.id },
    });
    return true;
  } catch (err) {
    logger.warn('Verified owner not alerted', {
      caseId,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

/** The company the employer works in (owner or team member), for the alerts it can answer. */
async function ownedCompanyId(userId: string): Promise<string | null> {
  const { findAccessibleCompany } = await import('./employer-context.service');
  const own = await findAccessibleCompany(userId, { id: true });
  return own?.id ?? null;
}

/** Cases where a verified company's owner was asked "is this you?". */
export async function listOwnerAlerts(userId: string) {
  const companyId = await ownedCompanyId(userId);
  if (!companyId) return [];
  const rows = await prisma.companyIdentityCase.findMany({
    where: { matchedCompanyId: companyId, ownerAlertedAt: { not: null } },
    orderBy: { ownerAlertedAt: 'desc' },
    take: 50,
    select: {
      id: true,
      reference: true,
      status: true,
      reasonCodes: true,
      ownerAlertedAt: true,
      ownerResponse: true,
      ownerRespondedAt: true,
      createdAt: true,
      subject: {
        select: {
          companyName: true,
          slug: true,
          logo: true,
          publicSearchable: true,
          integrityStatus: true,
          createdAt: true,
        },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    status: r.status,
    matchedOn: matchedOnWords(r.reasonCodes),
    alertedAt: r.ownerAlertedAt,
    response: r.ownerResponse,
    respondedAt: r.ownerRespondedAt,
    company: {
      companyName: r.subject.companyName,
      // Its page, when it is public
      slug: r.subject.publicSearchable ? r.subject.slug : null,
      logo: r.subject.logo,
      restricted: r.subject.integrityStatus === CompanyIntegrityStatus.RESTRICTED,
      createdAt: r.subject.createdAt,
    },
  }));
}

/** The owner's answer: NOT_US escalates (and restricts, per settings); KNOWN tells reviewers. */
export async function respondToOwnerAlert(args: {
  userId: string;
  caseId: string;
  response: 'NOT_US' | 'KNOWN';
  message?: string | null;
}): Promise<{ restricted: boolean }> {
  const companyId = await ownedCompanyId(args.userId);
  const row = await prisma.companyIdentityCase.findUnique({
    where: { id: args.caseId },
    select: {
      id: true,
      matchedCompanyId: true,
      subjectCompanyId: true,
      ownerAlertedAt: true,
      ownerResponse: true,
      subject: { select: { isVerified: true, integrityStatus: true, userId: true } },
    },
  });
  if (!row || !companyId || row.matchedCompanyId !== companyId || !row.ownerAlertedAt) {
    throw new AppError('Alert not found', 404);
  }
  if (row.ownerResponse) {
    throw new AppError('You already answered this alert.', 409, 'ALREADY_ANSWERED');
  }
  const message = args.message?.trim().slice(0, 1000) || null;
  await prisma.$transaction(async (tx) => {
    await tx.companyIdentityCase.update({
      where: { id: row.id },
      data: {
        ownerResponse: args.response,
        ownerRespondedAt: new Date(),
        ...(args.response === 'NOT_US'
          ? { severity: IntegritySeverity.CRITICAL, status: OPEN }
          : {}),
      },
    });
    await addCaseEvent(tx, row.id, 'OWNER_RESPONSE', {
      actorId: args.userId,
      message,
      data: { response: args.response },
    });
  });

  let restricted = false;
  const settings = await getIntegritySettings();
  if (
    args.response === 'NOT_US' &&
    settings.alerts.restrictOnOwnerDenial &&
    row.subject.userId &&
    !row.subject.isVerified &&
    row.subject.integrityStatus !== CompanyIntegrityStatus.RESTRICTED
  ) {
    await restrictCompany({
      companyId: row.subjectCompanyId,
      actorId: null,
      caseId: row.id,
      reason:
        'This profile looks like a company already verified on Hire Adda, and that company told us it has nothing to do with it.',
    });
    restricted = true;
  }
  void announce(row.id, 'updated');
  return { restricted };
}

// ── Reports ─────────────────────────────────────────────────────────────

export const REPORT_REASONS = [
  'IMPERSONATION',
  'FAKE_COMPANY',
  'SCAM',
  'DUPLICATE',
  'OTHER',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const REPORT_LABEL: Record<ReportReason, string> = {
  IMPERSONATION: 'Reported: pretends to be another company',
  FAKE_COMPANY: "Reported: the company doesn't exist",
  SCAM: 'Reported: asked for money or looks like a scam',
  DUPLICATE: 'Reported: a duplicate of another company page',
  OTHER: 'Reported: something else',
};

/**
 * Someone reports a company (from its page). A verified company's owner
 * reporting impersonation opens an impersonation case against it, CRITICAL.
 */
export async function reportCompany(args: {
  companyId: string;
  reason: ReportReason;
  message?: string | null;
  reporterUserId?: string | null;
  reporterEmail?: string | null;
  reporterName?: string | null;
}): Promise<{ reference: string }> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: args.companyId },
    select: { id: true, companyName: true, mergedIntoId: true },
  });
  if (!company) throw new AppError('Company not found', 404);
  const targetId = company.mergedIntoId ?? company.id;

  let reporterCompany: { id: string; isVerified: boolean } | null = null;
  let reporterEmail = args.reporterEmail?.trim().toLowerCase() || null;
  if (args.reporterUserId) {
    const reporter = await prisma.user.findUnique({
      where: { id: args.reporterUserId },
      select: {
        email: true,
        role: true,
        companyProfile: { select: { id: true, isVerified: true } },
      },
    });
    reporterEmail = reporter?.email ?? reporterEmail;
    if (reporter?.role === Role.EMPLOYER && reporter.companyProfile) {
      reporterCompany = reporter.companyProfile;
    }
  }
  if (reporterCompany?.id === targetId) {
    throw new AppError("You can't report your own company.", 400, 'OWN_COMPANY');
  }
  const ownerImpersonation = args.reason === 'IMPERSONATION' && Boolean(reporterCompany);
  const severity: IntegritySeverity = ownerImpersonation
    ? reporterCompany!.isVerified
      ? IntegritySeverity.CRITICAL
      : IntegritySeverity.HIGH
    : args.reason === 'SCAM' || args.reason === 'FAKE_COMPANY' || args.reason === 'IMPERSONATION'
      ? IntegritySeverity.HIGH
      : IntegritySeverity.MEDIUM;
  const message = args.message?.trim().slice(0, 2000) || null;

  const recorded = await recordCase({
    subjectCompanyId: targetId,
    matchedCompanyId: ownerImpersonation ? reporterCompany!.id : null,
    kind: ownerImpersonation
      ? CompanyIdentityCaseKind.IMPERSONATION
      : CompanyIdentityCaseKind.REPORT,
    severity,
    source: CompanyIdentityCaseSource.REPORT,
    actorId: args.reporterUserId ?? null,
    signals: [
      {
        code: `REPORT_${args.reason}`,
        label: REPORT_LABEL[args.reason],
        detail: message ? message.slice(0, 300) : null,
      },
    ],
    report: {
      reporterUserId: args.reporterUserId ?? null,
      reporterEmail,
      reason: args.reason,
      message,
    },
    message,
  });
  if (!recorded) throw new AppError('The report could not be saved. Please try again.', 500);

  if (reporterEmail) {
    await sendIntegrityEmail(
      reporterEmail,
      companyReportReceivedEmail({
        name: args.reporterName ?? null,
        companyName: company.companyName,
        reference: recorded.reference,
      })
    );
  }
  return { reference: recorded.reference };
}

// ── After the employer confirms their email ─────────────────────────────

/**
 * A held company always has a case, as the hold is cleared from it. One held
 * at sign-up gets it from the check when its email is confirmed; this is for
 * the one whose look-alike has been renamed, removed or unverified by then,
 * or whose email was confirmed some other way (the nightly sweep looks).
 */
export async function openCaseForHold(company: {
  id: string;
  integrityStatus: CompanyIntegrityStatus;
  integrityReason: string | null;
  source: CompanyIdentityCaseSource;
}): Promise<RecordedCase | null> {
  if (company.integrityStatus !== CompanyIntegrityStatus.UNDER_REVIEW) return null;
  const cases = await prisma.companyIdentityCase.count({ where: { subjectCompanyId: company.id } });
  if (cases > 0) return null;
  return recordCase({
    subjectCompanyId: company.id,
    matchedCompanyId: null,
    kind: CompanyIdentityCaseKind.IMPERSONATION,
    severity: IntegritySeverity.HIGH,
    source: company.source,
    signals: [
      {
        code: 'HELD_AT_SIGN_UP',
        label: 'Held for review at sign-up',
        detail: company.integrityReason,
      },
    ],
  });
}

/**
 * The cases a sign-up leads to, once its email is confirmed (26 Dec 2026):
 * until then nobody can use the account, and three in twenty never do. The
 * check runs again, on the company as it is now.
 */
async function openRegistrationCases(company: {
  id: string;
  companyName: string;
  website: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  cinNumber: string | null;
  llpinNumber: string | null;
  integrityStatus: CompanyIntegrityStatus;
  integrityReason: string | null;
  user: { email: string } | null;
}): Promise<void> {
  const source = CompanyIdentityCaseSource.REGISTRATION;
  const verdict = await evaluateIdentity(
    { ...company, email: company.user?.email ?? null },
    { excludeCompanyId: company.id, checkEmailDomain: true }
  );
  if (verdict.decision !== 'ALLOW') {
    const linked = await prisma.companyRegistrationMatch.findMany({
      where: { companyId: company.id, employerConfirmedAt: { not: null } },
      select: { unclaimedCompanyId: true },
    });
    await openCasesFromVerdict({
      subjectCompanyId: company.id,
      subjectName: company.companyName,
      verdict,
      source,
      // Held at sign-up: they went ahead, saying it is a different business
      confirmed: company.integrityStatus === CompanyIntegrityStatus.UNDER_REVIEW,
      linkedCompanyIds: linked.map((m) => m.unclaimedCompanyId),
      alertNow: true,
    });
  }
  await openCaseForHold({ ...company, source });
}

/**
 * Follow-ups held until a new employer confirmed their email: their request
 * to join a company reaches its owner, the cases about their own company open,
 * and verified owners hear about one registered under their name. (The team
 * invitation they signed up from is accepted before this, by auth.service
 * verifyEmail.)
 */
export async function afterEmployerEmailVerified(userId: string): Promise<void> {
  try {
    const { notifyJoinRequestPending } = await import('./company-join-request.service');
    const pending = await prisma.companyJoinRequest.findMany({
      where: {
        requesterUserId: userId,
        status: CompanyJoinRequestStatus.PENDING,
        notifiedAt: null,
      },
      select: { id: true },
    });
    for (const r of pending) await notifyJoinRequestPending(r.id);

    const own = await prisma.companyProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        companyName: true,
        website: true,
        gstNumber: true,
        panNumber: true,
        cinNumber: true,
        llpinNumber: true,
        integrityStatus: true,
        integrityReason: true,
        integrityUpdatedBy: true,
        user: { select: { email: true } },
      },
    });
    if (!own) return;
    await openRegistrationCases(own);
    // Held at registration (by the system): say so now that the address works
    if (own.integrityStatus === CompanyIntegrityStatus.UNDER_REVIEW && !own.integrityUpdatedBy) {
      await tellHeldForReview(own.id);
    }
    const cases = await prisma.companyIdentityCase.findMany({
      where: {
        subjectCompanyId: own.id,
        status: OPEN,
        ownerAlertedAt: null,
        severity: { in: [IntegritySeverity.HIGH, IntegritySeverity.CRITICAL] },
      },
      select: { id: true },
    });
    for (const c of cases) await alertVerifiedOwner(c.id);
  } catch (err) {
    logger.warn('Post-verification integrity follow-ups failed', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── The employer's own view ─────────────────────────────────────────────

/**
 * Everything an employer's dashboard says about identity: their company's
 * hold, their team seat, their requests to join a company, unclaimed pages
 * that look like theirs and verified-owner alerts waiting for an answer.
 */
export async function employerIntegrityStatus(userId: string) {
  const { findAccessibleCompany } = await import('./employer-context.service');
  const [company, seat, joinRequests] = await Promise.all([
    // The company the employer works in: theirs, or their team's
    findAccessibleCompany(userId, {
      id: true,
      userId: true,
      companyName: true,
      isVerified: true,
      integrityStatus: true,
      integrityReason: true,
      integrityUpdatedAt: true,
      publicSearchable: true,
    }),
    prisma.employerTeamMember.findFirst({
      where: { userId, status: TeamMemberStatus.ACTIVE, company: { userId: { not: null } } },
      select: {
        role: true,
        company: { select: { id: true, companyName: true, slug: true, logo: true } },
      },
    }),
    prisma.companyJoinRequest.findMany({
      where: { requesterUserId: userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        status: true,
        message: true,
        title: true,
        decisionNote: true,
        createdAt: true,
        expiresAt: true,
        decidedAt: true,
        company: {
          select: { id: true, companyName: true, slug: true, logo: true, isVerified: true },
        },
      },
    }),
  ]);

  // What a hold or restriction took down, for the notice
  const pausedJobs =
    company && company.integrityStatus !== CompanyIntegrityStatus.CLEAR
      ? await prisma.jobPost.count({
          where: { companyId: company.id, origin: JobOrigin.NATIVE, status: JobStatus.PAUSED },
        })
      : 0;

  const [unclaimed, alerts] = company
    ? await Promise.all([
        prisma.companyRegistrationMatch.findMany({
          where: { companyId: company.id, status: CompanyMatchStatus.OPEN },
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            matchedBy: true,
            employerConfirmedAt: true,
            unclaimedCompany: {
              select: { id: true, companyName: true, slug: true, logo: true, primaryDomain: true },
            },
          },
        }),
        prisma.companyIdentityCase.count({
          where: {
            matchedCompanyId: company.id,
            ownerAlertedAt: { not: null },
            ownerResponse: null,
            status: OPEN,
          },
        }),
      ])
    : [[], 0];

  // Not verified: its jobs wait for our team before going live
  // (job-review.service.ts), once that rule is on. How many are waiting, and
  // whether a verification that would end it is already with the reviewers
  // (the owner's request).
  const { goesToReview } = await import('./job-review.service');
  const jobsNeedReview = company ? await goesToReview(company) : false;
  const [jobsInReview, verificationPending] =
    company && !company.isVerified
      ? await Promise.all([
          prisma.jobPost.count({
            where: { companyId: company.id, status: JobStatus.PENDING_REVIEW },
          }),
          company.userId
            ? prisma.verificationRequest
                .count({
                  where: {
                    userId: company.userId,
                    type: { in: [VerificationType.GST, VerificationType.IDENTITY] },
                    status: {
                      in: [VerificationStatus.PENDING, VerificationStatus.REQUESTED_CHANGES],
                    },
                  },
                })
                .then((n) => n > 0)
            : Promise.resolve(false),
        ])
      : [0, false];

  return {
    company: company
      ? {
          id: company.id,
          companyName: company.companyName,
          isVerified: company.isVerified,
          integrityStatus: company.integrityStatus,
          integrityReason:
            company.integrityStatus === CompanyIntegrityStatus.UNDER_REVIEW
              ? (company.integrityReason ?? UNDER_REVIEW_REASON)
              : company.integrityReason,
          integrityUpdatedAt: company.integrityUpdatedAt,
          pausedJobs,
          hidden:
            company.integrityStatus !== CompanyIntegrityStatus.CLEAR && !company.publicSearchable,
          jobsNeedReview,
          jobsInReview,
          verificationPending,
        }
      : null,
    membership: seat ? { role: seat.role, company: seat.company } : null,
    joinRequests,
    unclaimedMatches: unclaimed.map((m) => ({
      id: m.id,
      matchedBy: m.matchedBy,
      confirmed: Boolean(m.employerConfirmedAt),
      company: m.unclaimedCompany,
    })),
    pendingAlerts: alerts,
  };
}

/** The employer says an unclaimed page is theirs: reviewers merge it first. */
export async function confirmUnclaimedMatch(userId: string, matchId: string) {
  const { findAccessibleCompany } = await import('./employer-context.service');
  const company = await findAccessibleCompany(userId, { id: true, companyName: true });
  const match = await prisma.companyRegistrationMatch.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      companyId: true,
      status: true,
      employerConfirmedAt: true,
      unclaimedCompany: { select: { companyName: true } },
    },
  });
  if (!company || !match || match.companyId !== company.id) {
    throw new AppError('Match not found', 404);
  }
  if (match.status !== CompanyMatchStatus.OPEN) {
    throw new AppError('This page was already handled.', 409, 'MATCH_DECIDED');
  }
  if (!match.employerConfirmedAt) {
    await prisma.companyRegistrationMatch.update({
      where: { id: match.id },
      data: { employerConfirmedAt: new Date() },
    });
    const { notifyAdmins } = await import('../ingest/notify/admin');
    await notifyAdmins({
      kind: 'COMPANY_MATCH',
      title: `${company.companyName} says ${match.unclaimedCompany.companyName}'s page is theirs`,
      message:
        'The employer confirmed the unclaimed page is their company. Merge it from Company Integrity → Unclaimed pages.',
      link: '/super-admin/company-integrity?tab=matches',
      metadata: {
        matchId: match.id,
        companyId: company.id,
        ...workItem('company-match', match.id),
      },
    }).catch(() => {});
  }
  return { confirmed: true };
}
