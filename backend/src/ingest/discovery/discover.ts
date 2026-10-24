import { getDomain } from 'tldts';
import { JobBoardStatus, JobSourceKind, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ingestHttp } from '../http/client';
import { connectorFor } from '../connectors/registry';
import type { FetchContext } from '../connectors/types';
import type { BoardRef, RawJob } from '../types';
import { isIndiaJob } from '../geo/india-location';
import type { AtsKind } from './ats-fingerprints';
import { fingerprintWebsite } from './fingerprint';
import { slugVariants } from './names';

/**
 * Board discovery v1 (task 1.8; free-routes §4.7)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A repeatable pipeline from the census: careers-page fingerprinting of seed
 * employers (the census list, employers added by a super-admin, employers who
 * submit their careers page), company-name probes against the public APIs,
 * and the Workable feed (its connector's own listBoards). Every board found
 * lands in the candidate-board review queue (CANDIDATE): nothing is polled
 * until a super-admin approves it (and any notice period its source sets
 * passes). Accounts
 * that post for other employers (staffing firms, job platforms) are flagged
 * for that decision (rule L2 bars a job board's listings, not its own hiring).
 */

/** The source kind that reads each ATS's boards. */
export const ATS_SOURCE_KIND: Partial<Record<AtsKind, JobSourceKind>> = {
  WORKABLE: JobSourceKind.WORKABLE_FEED,
  LEVER: JobSourceKind.LEVER,
  ASHBY: JobSourceKind.ASHBY,
  GREENHOUSE: JobSourceKind.GREENHOUSE,
  SMARTRECRUITERS: JobSourceKind.SMARTRECRUITERS,
  WORKDAY: JobSourceKind.WORKDAY_SITEMAP,
  PERSONIO: JobSourceKind.PERSONIO,
  BREEZY: JobSourceKind.BREEZY,
  BAMBOOHR: JobSourceKind.BAMBOOHR,
  TEAMTAILOR: JobSourceKind.TEAMTAILOR,
  RECRUITEE: JobSourceKind.RECRUITEE,
  JAZZHR: JobSourceKind.JAZZHR,
  ORACLE_RECRUITING: JobSourceKind.ORACLE_RECRUITING,
};

/** Kinds whose public API answers a board-name guess cheaply. */
const NAME_PROBE_KINDS = new Set<JobSourceKind>([
  JobSourceKind.LEVER,
  JobSourceKind.ASHBY,
  JobSourceKind.GREENHOUSE,
  JobSourceKind.PERSONIO,
  JobSourceKind.BREEZY,
]);

const POSTS_FOR_OTHERS =
  /\b(staffing|recruit(ment|ing|ers?)?|placements?|manpower|hr\s+(services|solutions|consult\w*)|talent\s+(solutions|acquisition|partners)|consultan(cy|ts)|outsourcing|executive\s+search|headhunt\w*|jobs?\s+(portal|platform|board)|hiring\s+platform|apna|weekday|cutshort|instahyre|hirect|foundit|naukri|workindia|quess|teamlease|randstad|adecco|ciel\s+hr)\b/i;

/** Does a board's name suggest it posts for other employers? */
export function postsForOthers(name: string | null | undefined): boolean {
  return Boolean(name && POSTS_FOR_OTHERS.test(name));
}

function silentContext(info: FetchContext['info'], workDir: string): FetchContext {
  return {
    info,
    http: ingestHttp,
    log: () => {},
    issue: () => {},
    observe: () => {},
    conditional: { etag: null, lastModified: null, set: () => {}, notModified: () => {} },
    workDir,
  };
}

/** Read a board once to count its India jobs (and those posted within the window). */
export async function probeBoardCounts(
  kind: JobSourceKind,
  boardKey: string,
  sourceInfo: { sourceId: string; sourceKey: string; config: Record<string, unknown> },
  workDir: string,
  freshDays = 45
): Promise<{
  found: boolean;
  total: number;
  india: number;
  freshIndia: number;
  displayName?: string | null;
}> {
  const connector = connectorFor(kind);
  const ctx = silentContext(
    {
      sourceId: sourceInfo.sourceId,
      sourceKey: sourceInfo.sourceKey,
      kind,
      medium: connector.mediums[0],
      config: sourceInfo.config,
      credentials: null,
      board: {
        id: 'probe',
        boardKey,
        etag: null,
        lastModified: null,
        careersUrl: null,
        primaryDomain: null,
        displayName: null,
      },
    },
    workDir
  );
  let total = 0;
  let india = 0;
  let freshIndia = 0;
  let displayName: string | null = null;
  try {
    for await (const item of connector.fetch({
      ...ctx,
      itemLimit: 3000,
    }) as AsyncIterable<RawJob>) {
      total++;
      displayName ??= item.fields.companyName ?? null;
      const locs = item.fields.locations ?? [];
      const inIndia = isIndiaJob({
        countries: locs.map((l) => l.country),
        texts: locs.map((l) => l.text ?? [l.city, l.region].filter(Boolean).join(', ')),
      });
      if (!inIndia) continue;
      india++;
      const posted = item.fields.postedAt
        ? new Date(item.fields.postedAt as string).getTime()
        : NaN;
      if (Number.isFinite(posted) && Date.now() - posted <= freshDays * 86_400_000) freshIndia++;
      if (total >= 3000) break;
    }
    return { found: true, total, india, freshIndia, displayName };
  } catch {
    return { found: false, total: 0, india: 0, freshIndia: 0 };
  }
}

/**
 * Add or refresh a board found by discovery. A board a person rejected, or
 * one that opted out, is never brought back.
 */
export async function upsertDiscoveredBoard(
  sourceId: string,
  ref: BoardRef
): Promise<'created' | 'updated' | 'skipped'> {
  const existing = await prisma.jobSourceBoard.findUnique({
    where: { sourceId_boardKey: { sourceId, boardKey: ref.boardKey } },
    select: { id: true, status: true },
  });
  if (existing) {
    if (
      existing.status === JobBoardStatus.REJECTED ||
      existing.status === JobBoardStatus.OPTED_OUT
    ) {
      return 'skipped';
    }
    await prisma.jobSourceBoard.update({
      where: { id: existing.id },
      data: {
        ...(ref.displayName ? { displayName: ref.displayName } : {}),
        ...(ref.careersUrl ? { careersUrl: ref.careersUrl } : {}),
        ...(ref.primaryDomain ? { primaryDomain: ref.primaryDomain } : {}),
        ...(ref.indiaJobs !== undefined ? { lastIndiaCount: ref.indiaJobs } : {}),
        ...(ref.freshIndiaJobs !== undefined ? { lastFreshIndiaCount: ref.freshIndiaJobs } : {}),
      },
    });
    return 'updated';
  }
  try {
    await prisma.jobSourceBoard.create({
      data: {
        sourceId,
        boardKey: ref.boardKey,
        displayName: ref.displayName ?? null,
        careersUrl: ref.careersUrl ?? null,
        primaryDomain: ref.primaryDomain ?? null,
        discoveredVia: ref.discoveredVia,
        status: JobBoardStatus.CANDIDATE,
        postsForOthers: ref.postsForOthers ?? postsForOthers(ref.displayName),
        lastIndiaCount: ref.indiaJobs ?? null,
        lastFreshIndiaCount: ref.freshIndiaJobs ?? null,
      },
    });
    return 'created';
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return 'updated';
    }
    throw err;
  }
}

/**
 * Fingerprint the seeds due for it (never, or more than 30 days ago) and file
 * every ATS board found under the source that reads it. Daily, a batch at a time.
 */
export async function fingerprintSeeds(opts: {
  batch?: number;
  workDir: string;
}): Promise<{ seeds: number; boards: number }> {
  const due = await prisma.ingestDiscoverySeed.findMany({
    where: {
      website: { not: null },
      OR: [
        { lastFingerprintAt: null },
        { lastFingerprintAt: { lt: new Date(Date.now() - 30 * 86_400_000) } },
      ],
    },
    orderBy: [{ lastFingerprintAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }],
    take: opts.batch ?? 150,
  });
  if (due.length === 0) return { seeds: 0, boards: 0 };
  const sources = await prisma.jobSource.findMany({
    where: {
      kind: { in: Object.values(ATS_SOURCE_KIND) as JobSourceKind[] },
      status: { not: 'REMOVED' },
    },
    select: { id: true, key: true, kind: true, config: true },
  });
  const sourceByKind = new Map(sources.map((s) => [s.kind, s]));
  let boards = 0;
  for (const seed of due) {
    let result;
    try {
      result = await fingerprintWebsite(ingestHttp, seed.website!);
    } catch (err) {
      logger.debug('Fingerprinting failed', {
        seed: seed.name,
        err: err instanceof Error ? err.message : err,
      });
      result = { status: 'unreachable' as const, ats: [], jobBoards: [] };
    }
    await prisma.ingestDiscoverySeed.update({
      where: { id: seed.id },
      data: {
        lastFingerprintAt: new Date(),
        lastStatus: result.status,
        atsRefs: result.ats.map((r) => ({
          ats: r.ats,
          board: r.board,
          url: r.url,
        })) as Prisma.InputJsonValue,
        jobBoards: result.jobBoards,
        careersUrl: 'careersUrl' in result ? (result.careersUrl ?? null) : null,
      },
    });
    for (const ref of result.ats) {
      const kind = ATS_SOURCE_KIND[ref.ats];
      const source = kind ? sourceByKind.get(kind) : undefined;
      if (!source) continue;
      const outcome = await upsertDiscoveredBoard(source.id, {
        boardKey: ref.board,
        displayName: seed.name,
        careersUrl: 'careersUrl' in result ? (result.careersUrl ?? seed.website) : seed.website,
        primaryDomain: seed.domain,
        discoveredVia: 'fingerprint',
      });
      if (outcome === 'created') boards++;
    }
  }
  return { seeds: due.length, boards };
}

/**
 * Name probes for one source's ATS: each seed's likely board names against
 * the public API. A board that answers with jobs is filed as a candidate,
 * with its India counts. Paced by the HTTP client, a batch per run.
 */
export async function nameProbeBoards(args: {
  sourceId: string;
  sourceKey: string;
  kind: JobSourceKind;
  config: Record<string, unknown>;
  workDir: string;
  batch?: number;
}): Promise<number> {
  if (!NAME_PROBE_KINDS.has(args.kind)) return 0;
  const variants =
    args.kind === JobSourceKind.PERSONIO || args.kind === JobSourceKind.BREEZY ? 1 : 2;
  const seeds = await prisma.ingestDiscoverySeed.findMany({
    where: { NOT: { probedKinds: { has: args.kind } } },
    orderBy: { createdAt: 'asc' },
    take: args.batch ?? 100,
  });
  let created = 0;
  for (const seed of seeds) {
    for (const guess of slugVariants(seed.name).slice(0, variants)) {
      const counts = await probeBoardCounts(args.kind, guess, args, args.workDir);
      if (!counts.found || counts.total === 0) continue;
      const outcome = await upsertDiscoveredBoard(args.sourceId, {
        boardKey: guess,
        displayName: counts.displayName ?? seed.name,
        careersUrl: seed.website,
        primaryDomain: seed.domain ?? (seed.website ? getDomain(seed.website) : null),
        discoveredVia: 'probe',
        indiaJobs: counts.india,
        freshIndiaJobs: counts.freshIndia,
      });
      if (outcome === 'created') created++;
      break;
    }
    await prisma.ingestDiscoverySeed.update({
      where: { id: seed.id },
      data: { probedKinds: { push: args.kind }, lastProbeAt: new Date() },
    });
  }
  return created;
}
