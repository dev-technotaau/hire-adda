import type { Prisma } from '@prisma/client';
import {
  ExternalJobAction,
  ExternalJobChangeType,
  ExternalJobState,
  JobBoardStatus,
  JobSourceCategory,
  JobSourceLegalBasis,
  type ExternalJobLink,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import type { NormalisedJob } from '../types';
import { getGlobalSettings } from '../policy/global-settings';
import { consentedCompanyIdFor, loadSource, policiesFor } from '../runner/context';
import {
  createUnclaimedCompany,
  ownsAsRegisteredEmployer,
  resolveCompany,
} from '../companies/resolve';
import { brandNewCompany } from '../companies/branding';
import { precedenceOf, strandedGroupsWhere } from '../dedupe/resolve';
import {
  addVersion,
  closeRecord,
  ExternalCloseReason,
  observeListLag,
  publishRecord,
  republishRecord,
} from '../persist/lifecycle';
import { CapTracker } from '../persist/caps';
import { detectJobBoard } from '../discovery/ats-fingerprints';
import { secondCheckBlocks } from '../government/second-check';

/**
 * What can be done to a warehouse record, by the engine or a super-admin
 * (free-routes §3.14): publish, hold, reject (remembered), restore. Every
 * action leaves a version row naming who did it.
 */

/** States a record can be published from by hand. */
const PUBLISHABLE: ExternalJobState[] = [
  ExternalJobState.STAGED,
  ExternalJobState.HELD,
  ExternalJobState.QUARANTINED,
  ExternalJobState.DUPLICATE,
  ExternalJobState.REJECTED,
  ExternalJobState.SUPPRESSED,
];

/** Boards whose jobs must never go live. */
const BLOCKED_BOARDS: JobBoardStatus[] = [
  JobBoardStatus.OPTED_OUT,
  JobBoardStatus.REJECTED,
  JobBoardStatus.DEAD,
];

export function normalisedOf(link: Pick<ExternalJobLink, 'normalised'>): NormalisedJob | null {
  const n = link.normalised as unknown as NormalisedJob | null;
  return n && typeof n === 'object' && typeof n.title === 'string' ? n : null;
}

const HIDDEN_COMPANY =
  "The company's profile is hidden (the employer opted out, or a super-admin hid it)";

/** The company a record goes live under: the resolved one, or a new unclaimed one. */
export async function companyForPublish(args: {
  link: ExternalJobLink;
  job: NormalisedJob;
  sourceKey: string;
  boardKey: string | null;
  allowLogo: boolean;
  consentedCompanyId?: string | null;
}): Promise<{ companyId: string } | { blocked: string }> {
  // A board the employer connected: always its own company (§5.3).
  if (args.consentedCompanyId) return { companyId: args.consentedCompanyId };
  if (args.link.companyId) {
    const company = await prisma.companyProfile.findUnique({
      where: { id: args.link.companyId },
      select: { id: true, userId: true, origin: true, mergedIntoId: true, publicSearchable: true },
    });
    if (company && !company.mergedIntoId) {
      if (ownsAsRegisteredEmployer(company) && company.id !== args.consentedCompanyId) {
        return {
          blocked:
            'The company is a registered employer: its external jobs are suppressed (sales lead)',
        };
      }
      if (!company.publicSearchable) return { blocked: HIDDEN_COMPANY };
      return { companyId: company.id };
    }
  }
  const resolution = await resolveCompany({
    sourceKey: args.sourceKey,
    boardKey: args.boardKey,
    name: args.job.companyName,
    domain: args.job.companyDomain,
  });
  if (resolution.kind === 'existing') {
    if (resolution.owned && resolution.companyId !== args.consentedCompanyId) {
      return {
        blocked:
          'The company is a registered employer: its external jobs are suppressed (sales lead)',
      };
    }
    const shown = await prisma.companyProfile.findUnique({
      where: { id: resolution.companyId },
      select: { publicSearchable: true },
    });
    if (shown && !shown.publicSearchable) return { blocked: HIDDEN_COMPANY };
    return { companyId: resolution.companyId };
  }
  if (resolution.kind === 'review') {
    return {
      blocked: 'The company needs a decision on the Review page first (a near match exists)',
    };
  }
  const companyId = await createUnclaimedCompany({
    name: args.job.companyName,
    domain: args.job.companyDomain,
    website: args.job.companyWebsite,
    industry: args.job.companyIndustry ?? args.job.industry,
    companySize: args.job.companySize,
    city: args.job.city,
    state: args.job.region,
    sourceKey: args.sourceKey,
    boardKey: args.boardKey,
  });
  // Its logo (where the licence allows one), a missing website and its cover,
  // from the record that created it (companies/branding.ts).
  await brandNewCompany(
    companyId,
    {
      id: args.link.id,
      sourceId: args.link.sourceId,
      boardId: args.link.boardId,
      sourceUrl: args.link.sourceUrl,
      normalised: args.job as unknown as Prisma.JsonValue,
    },
    { logoAllowed: args.allowLogo }
  );
  return { companyId };
}

/**
 * Publish an existing record (a super-admin's publish, the hourly staged
 * re-evaluation, or a duplicate promoted when the public copy closed).
 */
export async function publishExisting(
  linkId: string,
  opts: { actorId?: string | null; respectCaps?: boolean; runId?: string | null } = {}
): Promise<{ published: boolean; reason?: string; jobPostId?: string }> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  if (link.state === ExternalJobState.ACTIVE && link.jobPostId) {
    return { published: true, jobPostId: link.jobPostId };
  }
  if (!PUBLISHABLE.includes(link.state)) {
    return { published: false, reason: `A ${link.state.toLowerCase()} record cannot be published` };
  }
  const job = normalisedOf(link);
  if (!job) {
    return {
      published: false,
      reason: 'The record has no normalised job (its raw item was dropped)',
    };
  }

  const settings = await getGlobalSettings();
  if (!settings.counselCleared) {
    return {
      published: false,
      reason: "Counsel's written opinion is not recorded yet (Settings → counsel gate)",
    };
  }
  if (settings.hideAll.active) {
    return { published: false, reason: 'All external jobs are hidden right now' };
  }

  const source = await loadSource(link.sourceId);
  if (!source) throw new AppError('Source not found', 404);
  if (secondCheckBlocks(link, source.category, opts.actorId)) {
    return {
      published: false,
      reason: 'A second person checks a government notice before it goes live',
    };
  }
  const board = link.boardId
    ? await prisma.jobSourceBoard.findUnique({ where: { id: link.boardId } })
    : null;
  if (board && BLOCKED_BOARDS.includes(board.status)) {
    return {
      published: false,
      reason: `The board is ${board.status.toLowerCase().replace('_', ' ')}`,
    };
  }
  if (
    board &&
    board.status === JobBoardStatus.NOTICE_PERIOD &&
    board.legalBasis !== JobSourceLegalBasis.EMPLOYER_CONSENT
  ) {
    return { published: false, reason: "The board's notice period hasn't ended" };
  }
  // Rule L2 holds even for a person's publish.
  if (detectJobBoard(job.applyUrl)) {
    return { published: false, reason: 'The apply URL is on a job board (rule L2)' };
  }

  const { policy, fields } = await policiesFor(source, board, settings);
  if (opts.respectCaps) {
    const caps = await CapTracker.load({ settings, policy, sourceId: source.id });
    const gate = await caps.gate({
      sourceId: source.id,
      externalId: link.externalId,
      boardId: link.boardId,
      companyId: link.companyId,
      city: link.city,
      functionalArea: link.functionalArea,
      pinned: link.pinned,
    });
    if (gate) return { published: false, reason: gate };
  }
  const company = await companyForPublish({
    link,
    job,
    sourceKey: source.key,
    boardKey: board?.boardKey ?? null,
    allowLogo: policy.permissions.allowLogo && fields.logo,
    consentedCompanyId: consentedCompanyIdFor(source, board),
  });
  if ('blocked' in company) return { published: false, reason: company.blocked };

  const { admitSeoMode } = await import('../seo/ramp');
  const publish = {
    link,
    job,
    companyId: company.companyId,
    fields,
    seoMode: await admitSeoMode({
      policy,
      sourceId: source.id,
      settings,
      job: {
        descriptionText: job.descriptionText,
        flags: link.flags,
        companyResolved: true,
        qualityScore: link.qualityScore,
        scamScore: link.scamScore,
      },
      // A government record reaching here passed the official-domain check.
      official: source.category === JobSourceCategory.GOVERNMENT,
    }),
    indexNow: policy.fanout.indexNow,
    runId: opts.runId,
    actorId: opts.actorId,
  };
  // A record that had a page (closed as a duplicate, suppressed) gets that page back.
  const jobPostId =
    (await republishRecord(publish)) ??
    (await publishRecord({ ...publish, sourceKey: source.key }));
  observeListLag(source.key, job);
  return { published: true, jobPostId };
}

/** Hold a record: not published for now (a person's choice). */
export async function holdRecord(linkId: string, actorId: string, note?: string): Promise<void> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  if (link.state === ExternalJobState.PURGED) {
    throw new AppError('A purged record cannot be held', 409);
  }
  if (
    link.jobPostId &&
    (link.state === ExternalJobState.ACTIVE || link.state === ExternalJobState.HIDDEN_TEMP)
  ) {
    await closeRecord({
      link,
      reason: ExternalCloseReason.ADMIN_HIDDEN,
      state: ExternalJobState.SUPPRESSED,
      actorId,
      feed: false,
    });
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.externalJobLink.update({
      where: { id: linkId },
      data: {
        state: ExternalJobState.HELD,
        heldBy: actorId,
        heldAt: new Date(),
        decisionNote: note ?? null,
      },
      select: { id: true, version: true },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.HELD,
      actorId,
      note,
    });
  });
}

/** Reject a record for good: later runs never bring it back. */
export async function rejectRecord(linkId: string, actorId: string, note?: string): Promise<void> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  if (
    link.jobPostId &&
    (link.state === ExternalJobState.ACTIVE || link.state === ExternalJobState.HIDDEN_TEMP)
  ) {
    await closeRecord({
      link,
      reason: ExternalCloseReason.ADMIN_HIDDEN,
      state: ExternalJobState.SUPPRESSED,
      actorId,
      feed: false,
    });
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.externalJobLink.update({
      where: { id: linkId },
      data: {
        state: ExternalJobState.REJECTED,
        rejectedBy: actorId,
        rejectedAt: new Date(),
        rejectCode: 'ADMIN_REJECTED',
        decisionNote: note ?? null,
      },
      select: { id: true, version: true },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.REJECTED,
      actorId,
      note,
    });
  });
}

/** Undo a hold or a rejection: the record goes back to STAGED for the next decision. */
export async function restoreRecord(linkId: string, actorId: string): Promise<void> {
  const link = await prisma.externalJobLink.findUnique({ where: { id: linkId } });
  if (!link) throw new AppError('Record not found', 404);
  if (link.state === ExternalJobState.PURGED) {
    throw new AppError('A purged record cannot be restored', 409);
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.externalJobLink.update({
      where: { id: linkId },
      data: {
        state: ExternalJobState.STAGED,
        heldBy: null,
        heldAt: null,
        rejectedBy: null,
        rejectedAt: null,
        rejectCode: null,
        hiddenBy: null,
        decisions: {
          ...((link.decisions as object | null) ?? {}),
          stagedReason: 'RESTORED',
        } as Prisma.InputJsonValue,
      },
      select: { id: true, version: true },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.STAGED,
      actorId,
      note: 'Restored',
    });
  });
}

/** Staged records waiting on a cap, the rollout share, the counsel gate or hide-all. */
const STAGED_WAITING: Prisma.ExternalJobLinkWhereInput = {
  state: ExternalJobState.STAGED,
  OR: [
    { decisions: { path: ['stagedReason'], string_starts_with: 'CAP_' } },
    { decisions: { path: ['stagedReason'], equals: 'ROLLOUT' } },
    { decisions: { path: ['stagedReason'], equals: 'COUNSEL_GATE' } },
    { decisions: { path: ['stagedReason'], equals: 'GLOBAL_HIDE' } },
  ],
};

/**
 * Re-evaluate staged records that waited on a cap, the rollout share or the
 * counsel gate, best first (master §9.4: quality, freshness). Hourly.
 */
export async function reevaluateStaged(limitPerSource = 500): Promise<number> {
  const settings = await getGlobalSettings({ fresh: true });
  if (!settings.counselCleared || settings.hideAll.active) return 0;
  const sources = await prisma.externalJobLink.findMany({
    where: STAGED_WAITING,
    distinct: ['sourceId'],
    select: { sourceId: true },
  });
  let published = 0;
  for (const { sourceId } of sources) {
    const source = await loadSource(sourceId);
    if (!source || source.status !== 'ACTIVE') continue;
    if ((source.publishMode ?? source.route.publishMode) !== 'AUTO_PUBLISH') continue;
    const candidates = await prisma.externalJobLink.findMany({
      where: { ...STAGED_WAITING, sourceId },
      orderBy: [{ pinned: 'desc' }, { qualityScore: 'desc' }, { sourcePostedAt: 'desc' }],
      select: { id: true },
      take: limitPerSource,
    });
    for (const c of candidates) {
      const result = await publishExisting(c.id, { respectCaps: true }).catch((err) => {
        logger.warn('Staged re-evaluation failed for a record', {
          err: err instanceof Error ? err.message : err,
        });
        return { published: false, reason: 'error' };
      });
      if (result.published) published++;
      else if (result.reason?.startsWith('CAP_')) break;
    }
  }
  return published;
}

/**
 * The public copy of a job closed while a copy from another source is still
 * listed: promote the best remaining copy (free-routes §3.16).
 */
export async function promoteDuplicate(clusterId: string | null): Promise<string | null> {
  if (!clusterId) return null;
  // Only one copy is ever public: nothing to do while one is still live.
  const live = await prisma.externalJobLink.count({
    where: { clusterId, state: ExternalJobState.ACTIVE },
  });
  if (live > 0) return null;
  const members = await prisma.externalJobLink.findMany({
    where: { clusterId, state: ExternalJobState.DUPLICATE, missingRuns: 0 },
    select: {
      id: true,
      firstSeenAt: true,
      normalised: true,
      source: { select: { category: true, legalBasis: true, status: true } },
      board: { select: { legalBasis: true } },
    },
  });
  const ranked = members
    .filter((m) => m.source.status === 'ACTIVE')
    .map((m) => ({
      id: m.id,
      precedence: precedenceOf({
        category: m.source.category,
        legalBasis: m.source.legalBasis,
        boardLegalBasis: m.board?.legalBasis,
      }),
      length: normalisedOf(m)?.descriptionText.length ?? 0,
      firstSeenAt: m.firstSeenAt.getTime(),
    }))
    .sort(
      (a, b) => a.precedence - b.precedence || b.length - a.length || a.firstSeenAt - b.firstSeenAt
    );
  for (const candidate of ranked) {
    // A copy taking a closed one's place adds nothing to the live count, so no
    // cap stops it (owner decision, 5 Nov 2026: 8 Kotak jobs stayed hidden,
    // their board over its cap, after their live copies closed).
    const result = await publishExisting(candidate.id, { respectCaps: false });
    if (result.published) {
      await prisma.jobDuplicateCluster
        .update({
          where: { id: clusterId },
          data: { canonicalLinkId: candidate.id, canonicalJobPostId: result.jobPostId ?? null },
        })
        .catch(() => {});
      return candidate.id;
    }
  }
  return null;
}

/**
 * Copies hidden with no live copy of their job: a group whose public copy
 * closed while none of the others could take its place then (a cap, before
 * 5 Nov 2026; a run that ended). Hourly, the `promote-copies` housekeeping
 * gives each such group's best still-listed copy the public place. A group
 * whose public copy is a native job (no canonical record), or still has a
 * live or soft-hidden copy, is left alone.
 */
export async function promoteStrandedCopies(
  limit = 200
): Promise<{ groups: number; promoted: number }> {
  const groups = await prisma.jobDuplicateCluster.findMany({
    where: strandedGroupsWhere(),
    orderBy: { updatedAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  let promoted = 0;
  for (const group of groups) {
    const id = await promoteDuplicate(group.id).catch((err: unknown) => {
      logger.warn("A hidden copy could not take its closed copy's place", {
        clusterId: group.id,
        err: err instanceof Error ? err.message : err,
      });
      return null;
    });
    if (id) promoted++;
  }
  if (promoted > 0) {
    logger.info('Hidden copies went live in place of closed ones', {
      groups: groups.length,
      promoted,
    });
  }
  return { groups: groups.length, promoted };
}
