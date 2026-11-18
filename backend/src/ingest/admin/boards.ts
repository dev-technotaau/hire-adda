import { getDomain } from 'tldts';
import { z } from 'zod';
import {
  ExternalJobState,
  IngestOperation,
  IngestTrigger,
  JobBoardStatus,
  JobSourceKind,
  JobSourceLegalBasis,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { connectorFor, usesBoards } from '../connectors/registry';
import { detectJobBoard } from '../discovery/ats-fingerprints';
import { boardKeyProblem } from '../discovery/board-key';
import { upsertDiscoveredBoard } from '../discovery/discover';
import { normaliseSeedWebsite } from '../discovery/seed-website';
import { approveBoard, pauseBoard, rejectBoard, resumeBoard } from '../notices/boards';
import { FEW_RUNS } from '../queues';
import { createRun } from '../scheduler/operations';
import { ExternalCloseReason, purgeRecords } from '../persist/lifecycle';
import { countsBy, csvList, pageArgs, paged, serialiseRun, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';

/**
 * Boards (free-routes §3.13, §4.7; master §9.1 "Boards" tab) and the
 * discovery seed list: the candidate-board review, cadence and contacts,
 * pause and resume, and the employers board discovery fingerprints.
 */

/** R1's minimum polling interval (§4.0). */
const MIN_CADENCE_MINUTES = 30;

export const boardFilterSchema = z.object({
  sourceId: z.string().uuid().optional(),
  routeId: z.string().uuid().optional(),
  status: csvList(z.nativeEnum(JobBoardStatus)).optional(),
  q: z.string().trim().max(200).optional(),
  discoveredVia: z.string().trim().max(40).optional(),
  postsForOthers: z.enum(['yes', 'no']).optional(),
  consent: z.enum(['yes', 'no']).optional(),
  sort: z.enum(['discovered', 'name', 'india', 'lastRun']).default('discovered'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export function boardWhere(f: z.infer<typeof boardFilterSchema>): Prisma.JobSourceBoardWhereInput {
  const where: Prisma.JobSourceBoardWhereInput = {};
  if (f.sourceId) where.sourceId = f.sourceId;
  if (f.routeId) where.source = { routeId: f.routeId };
  if (f.status?.length) where.status = { in: f.status };
  if (f.discoveredVia) where.discoveredVia = f.discoveredVia;
  if (f.postsForOthers) where.postsForOthers = f.postsForOthers === 'yes';
  if (f.consent === 'yes') where.legalBasis = JobSourceLegalBasis.EMPLOYER_CONSENT;
  if (f.consent === 'no') {
    where.OR = [
      { legalBasis: null },
      { legalBasis: { not: JobSourceLegalBasis.EMPLOYER_CONSENT } },
    ];
  }
  if (f.q) {
    where.AND = [
      {
        OR: [
          { boardKey: { contains: f.q, mode: 'insensitive' } },
          { displayName: { contains: f.q, mode: 'insensitive' } },
          { primaryDomain: { contains: f.q.toLowerCase() } },
        ],
      },
    ];
  }
  return where;
}

export async function listBoards(f: z.infer<typeof boardFilterSchema>) {
  const p = pageArgs(f);
  const where = boardWhere(f);
  const usual: Prisma.JobSourceBoardOrderByWithRelationInput[] =
    f.sort === 'name'
      ? [{ displayName: 'asc' }, { boardKey: 'asc' }]
      : f.sort === 'india'
        ? [{ lastIndiaCount: { sort: 'desc', nulls: 'last' } }]
        : f.sort === 'lastRun'
          ? [{ lastFetchAt: { sort: 'desc', nulls: 'last' } }]
          : [{ discoveredAt: 'desc' }];
  // A column picked in the table header wins over `sort`
  const orderBy = listOrderBy<Prisma.JobSourceBoardOrderByWithRelationInput>(
    tableSort(f),
    {
      board: (o) => [{ displayName: { sort: o, nulls: 'last' } }, { boardKey: o }],
      source: (o) => ({ source: { displayName: o } }),
      status: (o) => ({ status: o }),
      india: (o) => ({ lastIndiaCount: { sort: o, nulls: 'last' } }),
      noticeSentAt: (o) => ({ noticeSentAt: { sort: o, nulls: 'last' } }),
      lastFetchAt: (o) => ({ lastFetchAt: { sort: o, nulls: 'last' } }),
      discoveredAt: (o) => ({ discoveredAt: o }),
    },
    usual,
    (o) => ({ id: o })
  );
  const [rows, total, statuses] = await Promise.all([
    prisma.jobSourceBoard.findMany({
      where,
      orderBy,
      omit: { credentialsEnc: true },
      skip: p.skip,
      take: p.take,
      include: {
        source: {
          select: { id: true, key: true, displayName: true, kind: true, legalBasis: true },
        },
        company: { select: { id: true, companyName: true, slug: true, claimStatus: true } },
      },
    }),
    prisma.jobSourceBoard.count({ where }),
    prisma.jobSourceBoard.groupBy({
      by: ['status'],
      where: f.sourceId ? { sourceId: f.sourceId } : {},
      _count: { _all: true },
    }),
  ]);
  const live = rows.length
    ? countsBy(
        await prisma.externalJobLink.groupBy({
          by: ['boardId'],
          where: { boardId: { in: rows.map((r) => r.id) }, state: ExternalJobState.ACTIVE },
          _count: { _all: true },
        }),
        'boardId'
      )
    : {};
  const items = rows.map((b) => ({
    ...b,
    live: live[b.id] ?? 0,
    boardUrl: connectorFor(b.source.kind).boardUrl?.(b.boardKey) ?? null,
    effectiveLegalBasis: b.legalBasis ?? b.source.legalBasis,
  }));
  return { ...paged(items, total, p), statusCounts: countsBy(statuses, 'status') };
}

/** The most boards one "Approve all" takes; it says how many are left. */
const MAX_BOARD_IDS = 5_000;

/** Every board matching a filter, for an action on all of them ("Approve all"). */
export async function boardIds(f: z.infer<typeof boardFilterSchema>) {
  const where = boardWhere(f);
  const [rows, total] = await Promise.all([
    prisma.jobSourceBoard.findMany({
      where,
      select: { id: true },
      orderBy: { id: 'asc' },
      take: MAX_BOARD_IDS,
    }),
    prisma.jobSourceBoard.count({ where }),
  ]);
  return { ids: rows.map((r) => r.id), total };
}

export async function boardDetail(id: string) {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id },
    omit: { credentialsEnc: true },
    include: {
      source: {
        select: {
          id: true,
          key: true,
          displayName: true,
          kind: true,
          legalBasis: true,
          routeId: true,
        },
      },
      company: {
        select: { id: true, companyName: true, slug: true, claimStatus: true, origin: true },
      },
      notices: { orderBy: { createdAt: 'desc' }, take: 10 },
      noticeEvents: { orderBy: { createdAt: 'desc' }, take: 50 },
      runs: { orderBy: { startedAt: 'desc' }, take: 20, omit: { preview: true } },
    },
  });
  if (!board) throw new AppError('Board not found', 404);
  const states = countsBy(
    await prisma.externalJobLink.groupBy({
      by: ['state'],
      where: { boardId: id },
      _count: { _all: true },
    }),
    'state'
  );
  return {
    ...board,
    runs: board.runs.map(serialiseRun),
    records: states,
    boardUrl: connectorFor(board.source.kind).boardUrl?.(board.boardKey) ?? null,
    effectiveLegalBasis: board.legalBasis ?? board.source.legalBasis,
  };
}

export const boardCreateSchema = z.object({
  sourceId: z.string().uuid(),
  boardKey: z.string().trim().min(1).max(200),
  displayName: z.string().trim().max(200).optional(),
  careersUrl: z.string().url().max(500).optional(),
  /** A careers site's sitemap and job-page pattern (the careers-site reader, D31) */
  sitemapUrl: z.string().url().max(500).optional(),
  urlPattern: z.string().trim().max(300).optional(),
  approve: z.boolean().default(false),
});

/** A careers site's board key: the registrable domain of what was typed (a URL or a domain). */
function careersSiteKey(value: string): string {
  const { domain } = normaliseSeedWebsite(value);
  if (!domain) {
    throw new AppError("Give the careers site's domain, like acme.com", 400, 'BOARD_KEY_INVALID');
  }
  if (detectJobBoard(`https://${domain}/`)) {
    throw new AppError('That site is a job board (rule L2)', 400, 'JOB_BOARD_HOST');
  }
  return domain.toLowerCase();
}

function compiles(pattern: string): boolean {
  try {
    return new RegExp(pattern, 'i') instanceof RegExp;
  } catch {
    return false;
  }
}

/** A careers-site board's settings, checked: sitemaps on its own domain, a pattern that compiles. */
function careersSiteSettings(
  domain: string,
  sitemapUrls: string[],
  urlPattern: string | null | undefined
): { sitemapUrls: string[]; urlPattern?: string } {
  for (const url of sitemapUrls) {
    if (getDomain(url)?.toLowerCase() !== domain) {
      throw new AppError(`A sitemap must be on ${domain}`, 400, 'SITEMAP_DOMAIN');
    }
  }
  if (urlPattern && !compiles(urlPattern)) {
    throw new AppError(
      'The job page pattern is not a valid regular expression',
      400,
      'URL_PATTERN_INVALID'
    );
  }
  return { sitemapUrls, ...(urlPattern ? { urlPattern } : {}) };
}

/** A super-admin adds a board by hand (an employer's account they know, or its careers site). */
export async function createBoard(input: z.infer<typeof boardCreateSchema>, actorId: string) {
  const source = await prisma.jobSource.findUnique({ where: { id: input.sourceId } });
  if (!source) throw new AppError('Source not found', 404);
  const connector = connectorFor(source.kind);
  if (!usesBoards(source)) throw new AppError(`${connector.label} has no boards`, 400);
  if (input.careersUrl && detectJobBoard(input.careersUrl)) {
    throw new AppError('That careers URL is on a job board (rule L2)', 400, 'JOB_BOARD_HOST');
  }
  const careersSite = source.kind === JobSourceKind.JSONLD;
  const boardKey = careersSite ? careersSiteKey(input.boardKey) : input.boardKey;
  // Said here: discovery's own check would only answer "skipped".
  const problem = careersSite ? null : boardKeyProblem(boardKey);
  if (problem) {
    throw new AppError(`That board key can't be used: ${problem}`, 400, 'BOARD_KEY_INVALID');
  }
  const outcome = await upsertDiscoveredBoard(source.id, {
    boardKey,
    displayName: input.displayName ?? null,
    careersUrl: input.careersUrl ?? null,
    primaryDomain: careersSite ? boardKey : input.careersUrl ? getDomain(input.careersUrl) : null,
    discoveredVia: 'admin',
    ...(careersSite
      ? {
          config: careersSiteSettings(
            boardKey,
            input.sitemapUrl ? [input.sitemapUrl] : [],
            input.urlPattern
          ),
        }
      : {}),
  });
  if (outcome === 'skipped') {
    throw new AppError('This board was rejected or opted out; it is not brought back', 409);
  }
  const board = await prisma.jobSourceBoard.findUniqueOrThrow({
    where: { sourceId_boardKey: { sourceId: source.id, boardKey } },
  });
  if (input.approve && board.status === JobBoardStatus.CANDIDATE) {
    await approveBoard(board.id, actorId);
  }
  return prisma.jobSourceBoard.findUniqueOrThrow({
    where: { id: board.id },
    omit: { credentialsEnc: true },
  });
}

export const boardUpdateSchema = z.object({
  displayName: z.string().trim().max(200).nullable().optional(),
  careersUrl: z.string().url().max(500).nullable().optional(),
  primaryDomain: z.string().trim().toLowerCase().max(200).nullable().optional(),
  noticeContact: z.string().trim().toLowerCase().email().max(200).nullable().optional(),
  cadenceMinutes: z
    .number()
    .int()
    .min(MIN_CADENCE_MINUTES)
    .max(7 * 1440)
    .nullable()
    .optional(),
  companyId: z.string().uuid().nullable().optional(),
  postsForOthers: z.boolean().optional(),
  reviewNote: z.string().trim().max(2000).nullable().optional(),
  /** A careers site's sitemaps (none: those its robots.txt lists, else /sitemap.xml) */
  sitemapUrls: z.array(z.string().url().max(500)).max(20).optional(),
  /** A careers site's job-page pattern (none: the usual job paths) */
  urlPattern: z.string().trim().max(300).nullable().optional(),
});

export async function updateBoard(id: string, input: z.infer<typeof boardUpdateSchema>) {
  if (input.careersUrl && detectJobBoard(input.careersUrl)) {
    throw new AppError('That careers URL is on a job board (rule L2)', 400, 'JOB_BOARD_HOST');
  }
  let config: Prisma.InputJsonValue | undefined;
  if (input.sitemapUrls !== undefined || input.urlPattern !== undefined) {
    const board = await prisma.jobSourceBoard.findUnique({
      where: { id },
      select: { boardKey: true, config: true, source: { select: { kind: true } } },
    });
    if (!board) throw new AppError('Board not found', 404);
    if (board.source.kind !== JobSourceKind.JSONLD) {
      throw new AppError('Only a careers-site board has sitemaps and a job page pattern', 400);
    }
    // Discovery's findings stay; the sitemaps and the pattern are replaced.
    const {
      sitemapUrls: currentSitemaps,
      urlPattern: currentPattern,
      ...rest
    } = (board.config ?? {}) as { sitemapUrls?: string[]; urlPattern?: string };
    config = {
      ...rest,
      ...careersSiteSettings(
        board.boardKey,
        input.sitemapUrls ?? currentSitemaps ?? [],
        input.urlPattern === undefined ? currentPattern : input.urlPattern
      ),
    };
  }
  if (input.companyId) {
    const company = await prisma.companyProfile.findUnique({
      where: { id: input.companyId },
      select: { id: true },
    });
    if (!company) throw new AppError('Company not found', 404);
  }
  return prisma.jobSourceBoard.update({
    where: { id },
    omit: { credentialsEnc: true },
    data: {
      ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      ...(input.careersUrl !== undefined ? { careersUrl: input.careersUrl } : {}),
      ...(input.primaryDomain !== undefined ? { primaryDomain: input.primaryDomain } : {}),
      ...(input.noticeContact !== undefined ? { noticeContact: input.noticeContact } : {}),
      ...(input.cadenceMinutes !== undefined ? { cadenceMinutes: input.cadenceMinutes } : {}),
      ...(input.companyId !== undefined ? { companyId: input.companyId } : {}),
      ...(input.postsForOthers !== undefined ? { postsForOthers: input.postsForOthers } : {}),
      ...(input.reviewNote !== undefined ? { reviewNote: input.reviewNote } : {}),
      ...(config !== undefined ? { config } : {}),
    },
  });
}

export const boardActionSchema = z.object({
  action: z.enum(['approve', 'reject', 'pause', 'resume', 'run', 'purge']),
  note: z.string().trim().max(2000).optional(),
  until: z.string().datetime().optional(),
});

/** One board action; the bulk endpoint applies it to many. */
export async function boardAction(
  id: string,
  input: z.infer<typeof boardActionSchema>,
  actorId: string,
  opts: { background?: boolean } = {}
) {
  switch (input.action) {
    case 'approve':
      return approveBoard(id, actorId, input.note);
    case 'reject':
      await rejectBoard(id, actorId, input.note);
      return { status: JobBoardStatus.REJECTED };
    case 'pause':
      await pauseBoard(id, actorId, input.until ? new Date(input.until) : null);
      return { status: JobBoardStatus.PAUSED };
    case 'resume':
      await resumeBoard(id, actorId);
      return { status: JobBoardStatus.ACTIVE };
    case 'run': {
      const board = await prisma.jobSourceBoard.findUnique({ where: { id } });
      if (!board) throw new AppError('Board not found', 404);
      if (board.status !== JobBoardStatus.ACTIVE) {
        throw new AppError('Only an active board runs', 409);
      }
      return createRun({
        sourceId: board.sourceId,
        boardId: id,
        operation: IngestOperation.FETCH_NEW,
        trigger: IngestTrigger.MANUAL,
        triggeredBy: actorId,
        background: opts.background,
      });
    }
    case 'purge': {
      const purged = await purgeRecords({ boardId: id }, ExternalCloseReason.PURGED, actorId);
      return { purged };
    }
  }
}

export const boardBulkSchema = boardActionSchema.extend({
  ids: z.array(z.string().uuid()).min(1).max(500),
});

export async function bulkBoards(input: z.infer<typeof boardBulkSchema>, actorId: string) {
  let succeeded = 0;
  const failures: Array<{ id: string; error: string }> = [];
  const background = input.ids.length > FEW_RUNS;
  for (const id of input.ids) {
    try {
      await boardAction(id, input, actorId, { background });
      succeeded++;
    } catch (err) {
      failures.push({ id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { succeeded, failed: failures.length, failures: failures.slice(0, 50) };
}

// ── Discovery seeds (task 1.8) ─────────────────────────────────────────

export const seedFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  origin: z.string().trim().max(40).optional(),
  status: z.string().trim().max(40).optional(),
  found: z.enum(['ats', 'none', 'jobboards']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listSeeds(f: z.infer<typeof seedFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.IngestDiscoverySeedWhereInput = {};
  if (f.q) {
    where.OR = [
      { name: { contains: f.q, mode: 'insensitive' } },
      { domain: { contains: f.q.toLowerCase() } },
    ];
  }
  if (f.origin) where.origin = f.origin;
  if (f.status) where.lastStatus = f.status;
  if (f.found === 'ats') {
    where.NOT = [{ atsRefs: { equals: Prisma.DbNull } }, { atsRefs: { equals: [] } }];
  }
  if (f.found === 'none') {
    where.OR = [{ atsRefs: { equals: Prisma.DbNull } }, { atsRefs: { equals: [] } }];
  }
  if (f.found === 'jobboards') where.jobBoards = { isEmpty: false };
  const [items, total, origins] = await Promise.all([
    prisma.ingestDiscoverySeed.findMany({
      where,
      orderBy: listOrderBy<Prisma.IngestDiscoverySeedOrderByWithRelationInput>(
        tableSort(f),
        {
          name: (o) => ({ name: o }),
          origin: (o) => ({ origin: o }),
          createdAt: (o) => ({ createdAt: o }),
          lastProbeAt: (o) => ({ lastProbeAt: { sort: o, nulls: 'last' } }),
          lastFingerprintAt: (o) => ({ lastFingerprintAt: { sort: o, nulls: 'last' } }),
        },
        { createdAt: 'desc' },
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
    }),
    prisma.ingestDiscoverySeed.count({ where }),
    prisma.ingestDiscoverySeed.groupBy({ by: ['origin'], _count: { _all: true } }),
  ]);
  return { ...paged(items, total, p), originCounts: countsBy(origins, 'origin') };
}

export const seedCreateSchema = z.object({
  seeds: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(200),
        website: z.string().trim().max(500).optional(),
        scope: z.enum(['INDIA', 'GLOBAL']).default('INDIA'),
      })
    )
    .min(1)
    .max(5000),
});

/** Seeds per INSERT: well under Postgres's 65,535 bind parameters (8 columns a row) */
const SEED_INSERT_BATCH = 1000;

/** Add employers to fingerprint (one or a pasted list); known domains are skipped. */
export async function addSeeds(input: z.infer<typeof seedCreateSchema>, actorId: string) {
  const refused: string[] = [];
  const rows: Prisma.IngestDiscoverySeedCreateManyInput[] = [];
  for (const s of input.seeds) {
    const { website, domain } = normaliseSeedWebsite(s.website);
    if (website && detectJobBoard(website)) {
      refused.push(s.name);
      continue;
    }
    rows.push({
      name: s.name,
      website,
      domain,
      scope: s.scope,
      origin: 'admin',
      submittedBy: actorId,
    });
  }
  // One INSERT … ON CONFLICT DO NOTHING a batch: a known domain (or one listed
  // twice) is skipped by the database. A create per seed took 10–30 s for a
  // 5,000-row request, and logged every known domain as a Prisma error; two
  // sheets ran past the 30 s request limit on 18 Nov 2026, and the rest of
  // their files was never sent.
  let added = 0;
  for (let i = 0; i < rows.length; i += SEED_INSERT_BATCH) {
    const { count } = await prisma.ingestDiscoverySeed.createMany({
      data: rows.slice(i, i + SEED_INSERT_BATCH),
      skipDuplicates: true,
    });
    added += count;
  }
  return { added, skipped: rows.length - added, refused };
}

/** Fingerprint and probe a seed again at the next discovery run. */
export async function resetSeed(id: string) {
  return prisma.ingestDiscoverySeed.update({
    where: { id },
    data: { lastFingerprintAt: null, lastStatus: null, probedKinds: [], lastProbeAt: null },
  });
}

export async function deleteSeed(id: string) {
  await prisma.ingestDiscoverySeed.delete({ where: { id } });
}
