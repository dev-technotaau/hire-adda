import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ExternalJobState } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { addCompanyAlias, createUnclaimedCompany } from '../companies/resolve';
import { normaliseCompanyName } from '../pipeline/dedupe-keys';
import { effectivePublishMode } from '../runner/context';
import { normalisedOf, publishExisting, rejectRecord } from '../warehouse/actions';
import { brandNewCompany } from '../companies/branding';
import { startBulk } from '../warehouse/bulk';
import { reprocessRecords } from '../warehouse/edit';
import { topUnmapped } from './rules';
import { countsBy, pageArgs, paged, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';
import { withShownTitle } from '../pipeline/title';

/**
 * The Review page (master §9.13): the quarantine (scam rules, template
 * spam), records waiting on a company decision (a near match exists), and
 * the unmapped values that need a rule.
 */

export const reviewFilterSchema = z.object({
  queue: z.enum(['quarantine', 'company', 'low-quality']).default('quarantine'),
  sourceId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function queueWhere(
  queue: z.infer<typeof reviewFilterSchema>['queue']
): Prisma.ExternalJobLinkWhereInput {
  if (queue === 'quarantine') return { state: ExternalJobState.QUARANTINED };
  if (queue === 'company') {
    return {
      state: ExternalJobState.STAGED,
      decisions: { path: ['stagedReason'], equals: 'COMPANY_REVIEW' },
    };
  }
  return {
    state: ExternalJobState.STAGED,
    decisions: { path: ['stagedReason'], equals: 'LOW_QUALITY' },
  };
}

export async function reviewQueue(f: z.infer<typeof reviewFilterSchema>) {
  const p = pageArgs(f);
  const where = { ...queueWhere(f.queue), ...(f.sourceId ? { sourceId: f.sourceId } : {}) };
  const [items, total, counts] = await Promise.all([
    prisma.externalJobLink.findMany({
      where,
      orderBy: listOrderBy<Prisma.ExternalJobLinkOrderByWithRelationInput>(
        tableSort(f),
        {
          job: (o) => ({ title: o }),
          source: (o) => ({ source: { displayName: o } }),
          scamScore: (o) => ({ scamScore: o }),
          qualityScore: (o) => ({ qualityScore: o }),
          firstSeenAt: (o) => ({ firstSeenAt: o }),
          lastChangedAt: (o) => ({ lastChangedAt: o }),
        },
        [{ scamScore: 'desc' }, { lastChangedAt: 'desc' }],
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      select: {
        id: true,
        title: true,
        companyName: true,
        locationText: true,
        applyUrl: true,
        applyHost: true,
        scamScore: true,
        qualityScore: true,
        flags: true,
        decisions: true,
        rejectCode: true,
        firstSeenAt: true,
        lastChangedAt: true,
        source: { select: { key: true, displayName: true } },
        board: { select: { boardKey: true } },
      },
    }),
    prisma.externalJobLink.count({ where }),
    Promise.all(
      (['quarantine', 'company', 'low-quality'] as const).map(
        async (q) => [q, await prisma.externalJobLink.count({ where: queueWhere(q) })] as const
      )
    ),
  ]);
  return {
    ...paged(items.map(withShownTitle), total, p),
    queueCounts: Object.fromEntries(counts),
  };
}

export const quarantineDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'reprocess']),
  note: z.string().trim().max(1000).optional(),
});

/** Approve (publish), reject for good, or process again after a rule change. */
export async function decideQuarantine(
  id: string,
  input: z.infer<typeof quarantineDecisionSchema>,
  actorId: string
) {
  const link = await prisma.externalJobLink.findUnique({ where: { id }, select: { state: true } });
  if (!link) throw new AppError('Record not found', 404);
  if (input.decision === 'reject') {
    await rejectRecord(id, actorId, input.note);
    return { state: ExternalJobState.REJECTED };
  }
  if (input.decision === 'reprocess') return reprocessRecords([id], actorId);
  const result = await publishExisting(id, { actorId });
  if (!result.published) {
    throw new AppError(result.reason ?? 'Could not publish', 409, 'NOT_PUBLISHED');
  }
  return { state: ExternalJobState.ACTIVE, jobPostId: result.jobPostId };
}

export const companyDecisionSchema = z.union([
  z.object({ decision: z.literal('existing'), companyId: z.string().uuid() }),
  z.object({ decision: z.literal('new'), name: z.string().trim().min(2).max(200).optional() }),
]);

/**
 * Decide the company of a record waiting on a near match: the same company
 * as an existing profile (its name and board are mapped to it, so later
 * jobs resolve on their own), or a different one (a new unclaimed profile).
 * The record then goes live if its source publishes on its own.
 */
export async function decideCompany(
  id: string,
  input: z.infer<typeof companyDecisionSchema>,
  actorId: string
) {
  const link = await prisma.externalJobLink.findUnique({
    where: { id },
    include: { source: { include: { route: true } }, board: { select: { boardKey: true } } },
  });
  if (!link) throw new AppError('Record not found', 404);
  const job = normalisedOf(link);
  if (!job) throw new AppError('The record has no normalised job', 409);
  let companyId: string;
  if (input.decision === 'existing') {
    const company = await prisma.companyProfile.findUnique({
      where: { id: input.companyId },
      select: { id: true, mergedIntoId: true },
    });
    if (!company) throw new AppError('Company not found', 404);
    companyId = company.mergedIntoId ?? company.id;
    await addCompanyAlias(companyId, 'NAME', job.companyName, actorId);
    if (job.companyDomain) await addCompanyAlias(companyId, 'DOMAIN', job.companyDomain, actorId);
  } else {
    const name = input.name ?? job.companyName;
    if (!normaliseCompanyName(name)) throw new AppError('Give the company a name', 400);
    companyId = await createUnclaimedCompany({
      name,
      domain: job.companyDomain,
      website: job.companyWebsite,
      industry: job.companyIndustry ?? job.industry,
      companySize: job.companySize,
      city: job.city,
      state: job.region,
      sourceKey: link.source.key,
      boardKey: link.board?.boardKey ?? null,
    });
    // Its logo where the record's source allows one, and its cover (companies/branding.ts).
    await brandNewCompany(companyId, {
      id: link.id,
      sourceId: link.sourceId,
      boardId: link.boardId,
      sourceUrl: link.sourceUrl,
      normalised: link.normalised,
    });
  }
  if (link.board) {
    await addCompanyAlias(
      companyId,
      'SOURCE_REF',
      `${link.source.key}:${link.board.boardKey}`,
      actorId
    );
  }
  const mode = effectivePublishMode(link.source);
  await prisma.externalJobLink.update({
    where: { id },
    data: {
      companyId,
      decisions: {
        ...((link.decisions as object | null) ?? {}),
        stagedReason: mode,
        companyDecidedBy: actorId,
      } as Prisma.InputJsonValue,
    },
  });
  // Every other record waiting on the same company name follows the decision.
  const siblings = await prisma.externalJobLink.findMany({
    where: {
      id: { not: id },
      companyName: { equals: link.companyName, mode: 'insensitive' },
      state: ExternalJobState.STAGED,
      decisions: { path: ['stagedReason'], equals: 'COMPANY_REVIEW' },
    },
    select: { id: true, decisions: true },
    take: 1000,
  });
  for (const s of siblings) {
    await prisma.externalJobLink.update({
      where: { id: s.id },
      data: {
        companyId,
        decisions: {
          ...((s.decisions as object | null) ?? {}),
          stagedReason: mode,
          companyDecidedBy: actorId,
        } as Prisma.InputJsonValue,
      },
    });
  }
  // A company can have a thousand records waiting: they go live in the background.
  let jobId: string | undefined;
  if (mode === 'AUTO_PUBLISH' && link.source.status === 'ACTIVE') {
    ({ jobId } = await startBulk(
      {
        action: 'publish',
        selection: { ids: [id, ...siblings.map((s) => s.id)] },
        params: { respectCaps: true },
      },
      actorId
    ));
  }
  return { companyId, records: siblings.length + 1, jobId };
}

export async function unmappedValues(f: { field?: string; sourceId?: string; days?: number }) {
  const rows = await topUnmapped({ ...f, limit: 300 });
  const byField: Record<string, number> = {};
  for (const r of rows) byField[r.field] = (byField[r.field] ?? 0) + r.count;
  return { values: rows, byField };
}

/** Counts for the Review tabs. */
export async function reviewCounts() {
  const [byState] = await Promise.all([
    prisma.externalJobLink.groupBy({
      by: ['state'],
      where: {
        state: {
          in: [ExternalJobState.QUARANTINED, ExternalJobState.STAGED, ExternalJobState.HELD],
        },
      },
      _count: { _all: true },
    }),
  ]);
  return countsBy(byState, 'state');
}
