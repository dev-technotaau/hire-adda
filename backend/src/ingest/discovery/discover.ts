import { getDomain } from 'tldts';
import { JobBoardStatus, JobSourceKind, JobSourceStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { withLock } from '../../utils/distributed-lock';
import { ingestHttp } from '../http/client';
import { connectorFor, legalGate } from '../connectors/registry';
import { FetchError, type FetchContext } from '../connectors/types';
import type { BoardRef, RawJob } from '../types';
import { isIndiaJob } from '../geo/india-location';
import { loadBlocklist } from '../pipeline/blocklist';
import type { AtsKind } from './ats-fingerprints';
import { boardKeyProblem } from './board-key';
import { needsCareersSiteCheck } from './careers-check';
import { careersSiteSource, findCareersSite, type CareersSiteFinding } from './careers-site';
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

/**
 * Kinds whose public API answers a board-name guess cheaply. Workable joined
 * on 17 Nov 2026: its feed is cut before its newest jobs, and its India search
 * names employers but not their accounts (connectors/workable.ts), so a guess
 * of the account from the name is the way to them (paced: PACED_PROBES).
 */
export const NAME_PROBE_KINDS = new Set<JobSourceKind>([
  JobSourceKind.LEVER,
  JobSourceKind.ASHBY,
  JobSourceKind.GREENHOUSE,
  JobSourceKind.PERSONIO,
  JobSourceKind.BREEZY,
  JobSourceKind.WORKABLE_FEED,
]);

/**
 * Name probes that wait between guesses, take a few employers a batch, and only
 * those a platform's own search listed. Workable's first batch (17 Nov 2026) sent
 * 47 guesses in a minute, most of them 404s; Workable answered 429, its host
 * circuit opened and every Workable board run failed for the next 15 minutes
 * (it serves our board runs about 8 requests a minute). So a Workable guess goes
 * every 30 seconds, 20 employers a batch (about 20 minutes), and only for the
 * employers its India job search listed, who post on Workable. The wait is the
 * probe's own, so each request still takes one ordinary slot of the host's pace
 * (http/pacing.ts) and board runs never queue behind it.
 */
export const PACED_PROBES: Partial<
  Record<
    JobSourceKind,
    { gapMs: number; seedsPerBatch: number; seeds: Prisma.IngestDiscoverySeedWhereInput }
  >
> = {
  [JobSourceKind.WORKABLE_FEED]: {
    gapMs: 30_000,
    seedsPerBatch: 20,
    seeds: { workableListedAt: { not: null } },
  },
};

/**
 * Why a failed guess told nothing about the board, or null when it did (no such
 * board, or a reply that isn't one). A refusal (429, an open circuit, a
 * challenge) or a host not reached is no answer: the employer stays untried.
 */
export function probeUnanswered(err: unknown): string | null {
  if (!(err instanceof FetchError)) return err instanceof Error ? err.message : String(err);
  switch (err.outcome) {
    case 'not_found':
    case 'parse_error':
    case 'empty':
    case 'too_large':
    case 'unsafe_host':
      return null;
    case 'http_error':
      return err.status >= 400 && err.status < 500 && ![403, 408, 429].includes(err.status)
        ? null
        : err.message;
    default:
      return err.message;
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

/**
 * Read a board once to count its India jobs (and those posted within the
 * window). `unanswered` says why the platform gave no answer at all
 * (probeUnanswered): nothing is known about the board then.
 */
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
  unanswered?: string;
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
  } catch (err) {
    const unanswered = probeUnanswered(err);
    return {
      found: false,
      total: 0,
      india: 0,
      freshIndia: 0,
      ...(unanswered ? { unanswered } : {}),
    };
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
  // A key with a leftover of a page in it (`CX_1001&`) or a part missing reads
  // broken links, or nothing (discovery/board-key): it is never filed.
  const problem = boardKeyProblem(ref.boardKey);
  if (problem) {
    logger.warn('A board with a malformed key was not filed', {
      sourceId,
      boardKey: ref.boardKey.slice(0, 120),
      problem,
      via: ref.discoveredVia,
    });
    return 'skipped';
  }
  const existing = await prisma.jobSourceBoard.findUnique({
    where: { sourceId_boardKey: { sourceId, boardKey: ref.boardKey } },
    select: { id: true, status: true, config: true },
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
        ...(ref.jobCount !== undefined ? { lastJobCount: ref.jobCount } : {}),
        // A board's own settings (a person's edits) are never overwritten.
        ...(ref.config && existing.config === null
          ? { config: ref.config as Prisma.InputJsonValue }
          : {}),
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
        lastJobCount: ref.jobCount ?? null,
        ...(ref.config ? { config: ref.config as Prisma.InputJsonValue } : {}),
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
 * Websites checked at once: each is its own host, paced by the engine's HTTP
 * client. A check takes 5–60 seconds (a careers site's sitemap pages), so at 4
 * an hour's batch of 1,000 didn't finish within the hour, the next hours were
 * skipped, and 3,263 were done in the day to 18 Nov 2026 against 24,000 allowed.
 * At 16, about 50,000–70,000 a day.
 */
const FINGERPRINT_PARALLEL = 16;
const FINGERPRINT_LOCK = 'ingest:discovery-fingerprint';
/** A website is checked again after this long, whatever it answered last time. */
const RECHECK_MS = 30 * 86_400_000;

/** An ATS reference as a seed stores it. */
interface SeedAtsRef {
  ats: string;
  board?: string;
  url?: string;
}

function seedAtsRefs(value: Prisma.JsonValue | null): SeedAtsRef[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter(
        (r): r is SeedAtsRef =>
          Boolean(r) && typeof r === 'object' && typeof (r as SeedAtsRef).ats === 'string'
      )
    : [];
}

/** Bump to send once more to a website check every seed whose ATSs no running source reads. */
const UNREAD_ATS_RECHECK_VERSION = 1;
const UNREAD_ATS_MARKER = 'ingest.discovery.unreadAtsRecheck';

/**
 * Once per UNREAD_ATS_RECHECK_VERSION: the seeds whose website answered but
 * whose careers site was never checked, because an ATS no running source reads
 * was found there, are made due again, so the next batches check it.
 */
async function requeueUnreadAtsSeeds(readable: (ats: string) => boolean): Promise<number> {
  const marker = await prisma.systemConfig.findUnique({ where: { key: UNREAD_ATS_MARKER } });
  if ((marker?.value as { version?: number } | null)?.version === UNREAD_ATS_RECHECK_VERSION) {
    return 0;
  }
  const seeds = await prisma.ingestDiscoverySeed.findMany({
    where: {
      lastStatus: 'ok',
      website: { not: null },
      NOT: [{ atsRefs: { equals: Prisma.DbNull } }, { probedKinds: { has: JobSourceKind.JSONLD } }],
    },
    select: { id: true, atsRefs: true },
  });
  const ids = seeds
    .filter((s) => needsCareersSiteCheck(seedAtsRefs(s.atsRefs), readable))
    .map((s) => s.id);
  if (ids.length > 0) {
    await prisma.ingestDiscoverySeed.updateMany({
      where: { id: { in: ids } },
      data: { lastFingerprintAt: null },
    });
  }
  const value = {
    version: UNREAD_ATS_RECHECK_VERSION,
    requeued: ids.length,
    at: new Date().toISOString(),
  };
  await prisma.systemConfig.upsert({
    where: { key: UNREAD_ATS_MARKER },
    create: { key: UNREAD_ATS_MARKER, value, updatedBy: 'system' },
    update: { value, updatedBy: 'system' },
  });
  logger.info('Discovery: employers on an ATS no source reads sent back to a website check', {
    requeued: ids.length,
  });
  return ids.length;
}

/** Run `fn` over `items`, at most `limit` at a time. */
async function eachLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

/**
 * Fingerprint the seeds due for it (never, or more than 30 days ago) and file
 * every ATS board found under the source that reads it. An employer with no
 * ATS whose own careers site carries JobPosting markup becomes a board of the
 * careers-site reader (D31), unless it opted out. Hourly, a batch at a time
 * (Settings → website checks a day), a few websites at once; one batch runs
 * at a time, so a slow one is never doubled by the next.
 */
export async function fingerprintSeeds(opts: {
  batch?: number;
  workDir: string;
}): Promise<{ seeds: number; boards: number; careersSites: number; skipped?: string }> {
  const done = await withLock(FINGERPRINT_LOCK, 2 * 60 * 60, () =>
    fingerprintBatch(opts.batch ?? 150)
  );
  return (
    done ?? { seeds: 0, boards: 0, careersSites: 0, skipped: 'Another website check is running' }
  );
}

async function fingerprintBatch(
  batch: number
): Promise<{ seeds: number; boards: number; careersSites: number }> {
  const sources = await prisma.jobSource.findMany({
    where: {
      kind: { in: Object.values(ATS_SOURCE_KIND) as JobSourceKind[] },
      status: { not: 'REMOVED' },
    },
    select: { id: true, key: true, kind: true, config: true, status: true },
  });
  const sourceByKind = new Map(sources.map((s) => [s.kind, s]));
  /** An ATS a running source reads (a draft one files boards, but never reads them). */
  const readable = (ats: string): boolean => {
    const kind = ATS_SOURCE_KIND[ats as AtsKind];
    return kind !== undefined && sourceByKind.get(kind)?.status === JobSourceStatus.ACTIVE;
  };
  await requeueUnreadAtsSeeds(readable);
  const due = await prisma.ingestDiscoverySeed.findMany({
    where: {
      website: { not: null },
      OR: [
        { lastFingerprintAt: null },
        { lastFingerprintAt: { lt: new Date(Date.now() - RECHECK_MS) } },
      ],
    },
    orderBy: [{ lastFingerprintAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }],
    take: batch,
  });
  if (due.length === 0) return { seeds: 0, boards: 0, careersSites: 0 };
  const careers = await careersSiteSource();
  const blocklist = careers ? await loadBlocklist(null) : null;
  let boards = 0;
  let careersSites = 0;
  await eachLimit(due, FINGERPRINT_PARALLEL, async (seed) => {
    try {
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
      const careersUrl = 'careersUrl' in result ? (result.careersUrl ?? null) : null;
      // No ATS a running source reads: its own careers site, when it has one
      // with the markup (D31).
      const checkSite =
        careers &&
        result.status === 'ok' &&
        needsCareersSiteCheck(result.ats, readable) &&
        !blocklist?.companyDomain(seed.domain);
      let site: CareersSiteFinding | null = null;
      if (checkSite) {
        site = await findCareersSite(ingestHttp, {
          website: ('homeUrl' in result ? result.homeUrl : undefined) ?? seed.website!,
          careersUrl,
        }).catch((err: unknown) => {
          logger.debug('Careers-site check failed', {
            seed: seed.name,
            err: err instanceof Error ? err.message : err,
          });
          return null;
        });
        // Its site may live on another domain than the seed's (a redirect): never an opted-out one.
        if (site && blocklist?.companyDomain(site.domain)) site = null;
      }
      await prisma.ingestDiscoverySeed.update({
        where: { id: seed.id },
        data: {
          lastFingerprintAt: new Date(),
          lastStatus: result.status,
          atsRefs: [
            ...result.ats.map((r) => ({ ats: r.ats, board: r.board, url: r.url })),
            ...(site
              ? [{ ats: 'CAREERS_SITE', board: site.domain, url: site.sitemapUrls[0] }]
              : []),
          ] as Prisma.InputJsonValue,
          jobBoards: result.jobBoards,
          careersUrl,
          ...(checkSite && !seed.probedKinds.includes(JobSourceKind.JSONLD)
            ? { probedKinds: { push: JobSourceKind.JSONLD }, lastProbeAt: new Date() }
            : {}),
        },
      });
      if (site && careers) {
        const outcome = await upsertDiscoveredBoard(careers.id, {
          boardKey: site.domain,
          displayName: seed.name,
          careersUrl: careersUrl ?? seed.website,
          primaryDomain: site.domain,
          discoveredVia: 'fingerprint',
          jobCount: site.jobPages,
          indiaJobs: site.indiaEstimate,
          freshIndiaJobs: site.freshIndiaEstimate,
          config: {
            sitemapUrls: site.sitemapUrls,
            urlPattern: site.urlPattern,
            discovery: {
              at: new Date().toISOString(),
              jobPages: site.jobPages,
              pagesRead: site.pagesRead,
              withMarkup: site.withMarkup,
              postings: site.postings,
              india: site.india,
              freshIndia: site.freshIndia,
              employer: site.employer,
            },
          },
        });
        if (outcome === 'created') careersSites++;
      }
      for (const ref of result.ats) {
        const kind = ATS_SOURCE_KIND[ref.ats];
        const source = kind ? sourceByKind.get(kind) : undefined;
        if (!source) continue;
        const outcome = await upsertDiscoveredBoard(source.id, {
          boardKey: ref.board,
          displayName: seed.name,
          careersUrl: careersUrl ?? seed.website,
          primaryDomain: seed.domain,
          discoveredVia: 'fingerprint',
        });
        if (outcome === 'created') boards++;
      }
    } catch (err) {
      // One employer's trouble (a database error) never stops the batch.
      logger.warn('Discovery could not check an employer', {
        seed: seed.name,
        err: err instanceof Error ? err.message : err,
      });
    }
  });
  return { seeds: due.length, boards, careersSites };
}

/**
 * Name probes for one source's ATS: each seed's likely board names against
 * the public API. A board that answers with jobs is filed as a candidate,
 * with its India counts. Paced by the HTTP client, a batch per run; some
 * platforms more slowly, and only for the employers they list (PACED_PROBES).
 * A guess the platform doesn't answer (a 429, an open circuit) ends the batch
 * and leaves that employer untried: on 17 Nov 2026 Workable's refusals marked
 * about 1,225 employers as tried that it was never asked about.
 */
export async function nameProbeBoards(args: {
  sourceId: string;
  sourceKey: string;
  kind: JobSourceKind;
  config: Record<string, unknown>;
  workDir: string;
  batch?: number;
  /** The wait between a paced platform's guesses (tests) */
  gapMs?: number;
}): Promise<number> {
  if (!NAME_PROBE_KINDS.has(args.kind)) return 0;
  const variants =
    args.kind === JobSourceKind.PERSONIO || args.kind === JobSourceKind.BREEZY ? 1 : 2;
  const paced = PACED_PROBES[args.kind];
  const take = Math.min(args.batch ?? 100, paced?.seedsPerBatch ?? Number.POSITIVE_INFINITY);
  const gapMs = args.gapMs ?? paced?.gapMs ?? 0;
  const pending: Prisma.IngestDiscoverySeedWhereInput = {
    NOT: { probedKinds: { has: args.kind } },
    ...(paced?.seeds ?? {}),
  };
  // India's employers first (owner decision, 5 Nov 2026): three in four of the
  // census's have no website to fingerprint, so a name is their only way in.
  const india = await prisma.ingestDiscoverySeed.findMany({
    where: { ...pending, scope: 'INDIA' },
    orderBy: { createdAt: 'asc' },
    take,
  });
  const seeds =
    india.length < take
      ? [
          ...india,
          ...(await prisma.ingestDiscoverySeed.findMany({
            where: { ...pending, scope: { not: 'INDIA' } },
            orderBy: { createdAt: 'asc' },
            take: take - india.length,
          })),
        ]
      : india;
  let created = 0;
  let guesses = 0;
  let unanswered: string | null = null;
  for (const seed of seeds) {
    for (const guess of slugVariants(seed.name).slice(0, variants)) {
      if (gapMs > 0 && guesses > 0) await sleep(gapMs);
      guesses++;
      const counts = await probeBoardCounts(args.kind, guess, args, args.workDir);
      if (counts.unanswered) {
        unanswered = counts.unanswered;
        break;
      }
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
    if (unanswered) {
      // This employer stays untried, and the rest wait for the next batch
      logger.info('Name probes stopped: the platform gave no answer', {
        source: args.sourceKey,
        reason: unanswered,
        tried: guesses,
      });
      break;
    }
    await prisma.ingestDiscoverySeed.update({
      where: { id: seed.id },
      data: { probedKinds: { push: args.kind }, lastProbeAt: new Date() },
    });
  }
  return created;
}

/**
 * Name probes for every running source whose ATS answers a name guess (the
 * hourly `discovery-name-probes` housekeeping; owner decision, 5 Nov 2026).
 * They used to run only inside each source's weekly discovery run, 100 seeds a
 * week, so 200 of 6,414 seeds had been tried. A source is skipped as its own
 * run would be: not ACTIVE, its route paused, or its legal gate closed (a
 * Greenhouse without its clearance). One batch per source at a time.
 */
export async function probeNamesForAll(args: {
  perSource: number;
  workDir: string;
}): Promise<{ sources: number; boards: number; skipped: string[] }> {
  const sources = await prisma.jobSource.findMany({
    where: { kind: { in: [...NAME_PROBE_KINDS] }, status: JobSourceStatus.ACTIVE },
    include: { route: { select: { status: true } } },
    orderBy: { key: 'asc' },
  });
  let probed = 0;
  let boards = 0;
  const skipped: string[] = [];
  for (const source of sources) {
    const gate = source.route.status !== 'ACTIVE' ? 'the route is paused' : legalGate(source);
    if (gate) {
      skipped.push(`${source.key}: ${gate}`);
      continue;
    }
    try {
      const created = await withLock(`ingest:discovery-probe:${source.id}`, 2 * 60 * 60, () =>
        nameProbeBoards({
          sourceId: source.id,
          sourceKey: source.key,
          kind: source.kind,
          config: (source.config ?? {}) as Record<string, unknown>,
          workDir: args.workDir,
          batch: args.perSource,
        })
      );
      if (created === null) {
        skipped.push(`${source.key}: a batch is already running`);
        continue;
      }
      probed++;
      boards += created;
    } catch (err) {
      // One ATS's trouble never stops the others.
      logger.warn('Name probes failed for a source', {
        source: source.key,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (boards > 0) logger.info('Discovery: name probes filed new boards', { boards });
  return { sources: probed, boards, skipped };
}
