import { getDomain } from 'tldts';
import { JobBoardStatus, JobSourceKind, JobSourceStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { withLock } from '../../utils/distributed-lock';
import { ingestHttp } from '../http/client';
import { isHeld, type CrawlHeldError } from '../http/held';
import { connectorFor, legalGate } from '../connectors/registry';
import { FetchError, type FetchContext } from '../connectors/types';
import type { BoardRef, RawJob } from '../types';
import { isIndiaJob } from '../geo/india-location';
import { loadBlocklist } from '../pipeline/blocklist';
import { getGlobalSettings } from '../policy/global-settings';
import { resolveSourcePolicy } from '../policy/source-policy';
import { approveBoard } from '../notices/boards';
import { platformBoardOf } from '../connectors/careers-platforms';
import type { AtsKind, AtsReference } from './ats-fingerprints';
import { boardKeyProblem } from './board-key';
import { needsCareersSiteCheck } from './careers-check';
import {
  careersSiteSource,
  findCareersSite,
  type CareersSiteCandidate,
  type CareersSiteFinding,
} from './careers-site';
import { fingerprintWebsite, type FingerprintResult } from './fingerprint';
import { slugVariants } from './names';
import { takeDue } from './pace';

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
 * (probeUnanswered): nothing is known about the board then. A request the
 * engine held back throws (http/held.ts).
 */
export async function probeBoardCounts(
  kind: JobSourceKind,
  boardKey: string,
  sourceInfo: { sourceId: string; sourceKey: string; config: Record<string, unknown> },
  workDir: string,
  freshDays = 45,
  /** The board's own settings (a careers-site board on a platform) */
  boardConfig: Record<string, unknown> | null = null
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
        config: boardConfig,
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
    if (isHeld(err)) throw err;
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
 * Websites checked at once. A batch is one or two now (discovery/pace.ts); at 16
 * at once, 10,000 unrelated websites a day saw the same address, and the server
 * was suspended for it (19 Nov 2026).
 */
const FINGERPRINT_PARALLEL = 2;
const FINGERPRINT_LOCK = 'ingest:discovery-fingerprint';
/** A check that hangs longer than this lost its worker: the next look may start */
const FINGERPRINT_LOCK_S = 30 * 60;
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

/**
 * Bump to send every website checked so far back to a check once, when the
 * check learns to find what it missed. Version 1 (19 Nov 2026): websites that
 * answer at their www or bare host or over http, chains completed, careers
 * hosts and script-built navigation, Keka and Zoho Recruit lists, Freshteam,
 * listing pages and page content (owner: "make the checked employers check
 * again to recover all").
 */
const RECHECK_ALL_VERSION = 1;
const RECHECK_ALL_MARKER = 'ingest.discovery.recheckAll';

/** Once per RECHECK_ALL_VERSION: every seed checked before is due again. */
async function requeueCheckedSeeds(): Promise<number> {
  const marker = await prisma.systemConfig.findUnique({ where: { key: RECHECK_ALL_MARKER } });
  if ((marker?.value as { version?: number } | null)?.version === RECHECK_ALL_VERSION) return 0;
  const { count } = await prisma.ingestDiscoverySeed.updateMany({
    where: { lastFingerprintAt: { not: null } },
    data: { lastFingerprintAt: null },
  });
  const value = { version: RECHECK_ALL_VERSION, requeued: count, at: new Date().toISOString() };
  await prisma.systemConfig.upsert({
    where: { key: RECHECK_ALL_MARKER },
    create: { key: RECHECK_ALL_MARKER, value, updatedBy: 'system' },
    update: { value, updatedBy: 'system' },
  });
  logger.info('Discovery: every website checked so far sent back to a check', { requeued: count });
  return count;
}

/**
 * The employer's accounts on ATSs no source reads whose job pages a careers-site
 * board can list: Jobvite's full job list, Freshteam's public job list (its
 * robots.txt allows only `/jobs`, not its widget's JSON), a SuccessFactors
 * career site. Not iCIMS: its robots.txt refuses every crawler (`Disallow: /`,
 * 19 Nov 2026).
 */
export function atsHostCandidates(refs: AtsReference[]): CareersSiteCandidate[] {
  const out: CareersSiteCandidate[] = [];
  for (const ref of refs) {
    let host: string;
    try {
      host = new URL(ref.url).hostname.toLowerCase();
    } catch {
      continue;
    }
    // Jobvite's own paths (`__assets__`, its iframe script) name no employer
    if (
      ref.ats === 'JOBVITE' &&
      host === 'jobs.jobvite.com' &&
      /^[a-z0-9][\w-]*$/i.test(ref.board)
    ) {
      const company = ref.board.toLowerCase();
      out.push({
        boardKey: `jobs.jobvite.com/${company}`,
        scope: { host, pathPrefix: `/${company}/` },
        // "/jobs" lists teams; "/jobs/viewall" every job, each linking to its page
        listingUrls: [`https://jobs.jobvite.com/${company}/jobs/viewall`],
        own: true,
        // Jobvite's sitemaps list every employer's jobs
        sitemaps: false,
      });
    } else if (ref.ats === 'FRESHTEAM' && host.endsWith('.freshteam.com')) {
      out.push({
        // Its reach is its job list (connectors/jsonld boardScope)
        boardKey: `${host}/jobs`,
        scope: { host, pathPrefix: '/jobs/' },
        listingUrls: [`https://${host}/jobs`],
        own: true,
        sitemaps: false,
      });
    } else if (ref.ats === 'SUCCESSFACTORS' && host.endsWith('.jobs2web.com')) {
      out.push({ boardKey: host, scope: { host }, own: true });
    }
  }
  return out.filter((c, i) => out.findIndex((o) => o.boardKey === c.boardKey) === i).slice(0, 3);
}

/** The careers-site board settings a finding gives (only what it has) */
function careersBoardConfig(site: CareersSiteFinding): Record<string, unknown> {
  return {
    ...(site.sitemapUrls.length ? { sitemapUrls: site.sitemapUrls } : {}),
    ...(site.urlPattern ? { urlPattern: site.urlPattern } : {}),
    ...(site.listingUrls.length ? { listingUrls: site.listingUrls } : {}),
    ...(site.extraction === 'page' ? { extraction: 'page' } : {}),
    ...(site.platform ? { platform: site.platform } : {}),
    ...(site.platformRef ? { platformRef: site.platformRef } : {}),
    ...(site.feedUrls?.length ? { feedUrls: site.feedUrls } : {}),
    ...(site.dataSource ? { dataSource: site.dataSource } : {}),
    discovery: {
      at: new Date().toISOString(),
      via: site.via,
      jobPages: site.jobPages,
      pagesRead: site.pagesRead,
      withMarkup: site.withMarkup,
      postings: site.postings,
      india: site.india,
      freshIndia: site.freshIndia,
      employer: site.employer,
      ...(site.own ? {} : { anotherCompanysSite: true }),
    },
  };
}

/** A thrown error's words, for a seed's last error */
function errorText(err: unknown): string {
  return (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 500);
}

/** A source discovery may approve boards of, as the approval rule needs it */
type ApprovingSource = Parameters<typeof legalGate>[0] & {
  id: string;
  status: JobSourceStatus;
  policy: Prisma.JsonValue;
  route: { defaults: Prisma.JsonValue };
};

/**
 * The sources whose policy approves discovered boards automatically (Routes or
 * Sources → Policy → Boards: "Approve discovered boards automatically"), with
 * the India jobs a board needs (at least one). Only a running source whose
 * legal gate is open: a draft's boards would never be read, yet approving one
 * sends its employer the listing notice.
 */
export async function autoApprovingSources(
  sources: ApprovingSource[]
): Promise<Map<string, number>> {
  const settings = await getGlobalSettings();
  const out = new Map<string, number>();
  for (const source of sources) {
    if (source.status !== JobSourceStatus.ACTIVE || legalGate(source)) continue;
    const policy = resolveSourcePolicy({
      category: source.category,
      routeDefaults: source.route.defaults,
      sourcePolicy: source.policy,
      licence: { legalBasis: source.legalBasis, publicApiFullText: settings.publicApiFullText },
      defaultWeight: settings.ranking.defaultExternalWeight,
    });
    if (policy.boards.autoApproveDiscovered) {
      out.set(source.id, Math.max(1, policy.boards.minIndiaJobs));
    }
  }
  return out;
}

/**
 * Approve a board discovery just filed or refreshed, when its source approves
 * discovered boards (autoApprovingSources): a candidate with the India jobs the
 * source asks for that doesn't post for other employers. As the source's weekly
 * Discover run does (runner/discover-run.ts), within the hour of the check that
 * found it. Approval lists it and notifies its employer as a person's does.
 */
export async function approveIfAllowed(
  sourceId: string,
  boardKey: string,
  approving: Map<string, number>
): Promise<boolean> {
  const minIndia = approving.get(sourceId);
  if (minIndia === undefined) return false;
  const board = await prisma.jobSourceBoard.findUnique({
    where: { sourceId_boardKey: { sourceId, boardKey } },
    select: { id: true, status: true, postsForOthers: true, lastIndiaCount: true },
  });
  if (!board || board.status !== JobBoardStatus.CANDIDATE || board.postsForOthers) return false;
  if ((board.lastIndiaCount ?? 0) < minIndia) return false;
  try {
    await approveBoard(board.id, 'system');
    return true;
  } catch (err) {
    logger.warn('Auto-approving a board failed', {
      sourceId,
      boardKey,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

/**
 * Whether a board discovery is filing could be approved: not filed yet, or a
 * candidate still, and not one posting for other employers (approveIfAllowed)
 */
async function awaitsApproval(
  sourceId: string,
  boardKey: string,
  employer: string
): Promise<boolean> {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { sourceId_boardKey: { sourceId, boardKey } },
    select: { status: true, postsForOthers: true },
  });
  if (!board) return !postsForOthers(employer);
  return board.status === JobBoardStatus.CANDIDATE && !board.postsForOthers;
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
 * every ATS board found under the source that reads it. An employer on Keka,
 * or Zoho Recruit gets a careers-site board reading the platform's
 * list of its jobs; one with no ATS a running source reads, a careers-site
 * board when its careers site lists jobs the reader can read (D31;
 * careers-site.ts), unless it opted out. The websites due by the clock every
 * five minutes (discovery/pace.ts; Settings → website checks a day); one batch
 * runs at a time, so a slow one is never doubled by the next. A check that
 * fails in our own code is recorded as `error` with its message (it used to
 * read as `unreachable`, hiding bugs among dead websites), and logged. A check
 * the engine holds back (a stop, a daily limit) ends the batch, and its website
 * stays due: `held` says why.
 */
export async function fingerprintSeeds(opts: {
  /** How many, or what says how many once no other batch runs (what is due by the clock) */
  batch: number | (() => Promise<number>);
  workDir: string;
  /** Approve boards found for sources that approve them (never in a dry run) */
  approve?: boolean;
}): Promise<{
  seeds: number;
  boards: number;
  careersSites: number;
  approved?: number;
  skipped?: string;
  held?: string;
}> {
  const done = await withLock(FINGERPRINT_LOCK, FINGERPRINT_LOCK_S, async () => {
    // Asked under the lock: what is due while another batch runs stays due
    const batch = typeof opts.batch === 'number' ? opts.batch : await opts.batch();
    if (batch <= 0) return { seeds: 0, boards: 0, careersSites: 0, skipped: 'None is due yet' };
    return fingerprintBatch(batch, opts.workDir, opts.approve ?? true);
  });
  return (
    done ?? { seeds: 0, boards: 0, careersSites: 0, skipped: 'Another website check is running' }
  );
}

async function fingerprintBatch(
  batch: number,
  workDir: string,
  mayApprove: boolean
): Promise<{
  seeds: number;
  boards: number;
  careersSites: number;
  approved: number;
  held?: string;
}> {
  const sources = await prisma.jobSource.findMany({
    where: {
      kind: { in: Object.values(ATS_SOURCE_KIND) as JobSourceKind[] },
      status: { not: 'REMOVED' },
    },
    select: {
      id: true,
      key: true,
      kind: true,
      config: true,
      status: true,
      category: true,
      policy: true,
      legalBasis: true,
      licenceRef: true,
      licenceEndsAt: true,
      route: { select: { defaults: true } },
    },
  });
  const sourceByKind = new Map(sources.map((s) => [s.kind, s]));
  /** An ATS a running source reads (a draft one files boards, but never reads them). */
  const readable = (ats: string): boolean => {
    const kind = ATS_SOURCE_KIND[ats as AtsKind];
    return kind !== undefined && sourceByKind.get(kind)?.status === JobSourceStatus.ACTIVE;
  };
  await requeueCheckedSeeds();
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
  if (due.length === 0) return { seeds: 0, boards: 0, careersSites: 0, approved: 0 };
  const careers = await careersSiteSource();
  const blocklist = careers ? await loadBlocklist(null) : null;
  const careersRoute =
    mayApprove && careers
      ? await prisma.jobRoute.findUnique({
          where: { id: careers.routeId },
          select: { defaults: true },
        })
      : null;
  // Sources whose policy approves what discovery files, at once
  const approving = mayApprove
    ? await autoApprovingSources([
        ...sources,
        ...(careers && careersRoute ? [{ ...careers, route: careersRoute }] : []),
      ])
    : new Map<string, number>();
  let seeds = 0;
  let boards = 0;
  let careersSites = 0;
  let approved = 0;
  let held: CrawlHeldError | null = null;
  const approve = async (sourceId: string, boardKey: string) => {
    if (await approveIfAllowed(sourceId, boardKey, approving)) approved++;
  };
  await eachLimit(due, FINGERPRINT_PARALLEL, async (seed) => {
    if (held) return;
    try {
      let result: FingerprintResult;
      let crashed: string | null = null;
      try {
        result = await fingerprintWebsite(ingestHttp, seed.website!);
      } catch (err) {
        if (isHeld(err)) throw err;
        // Our own code failed, not the website: told apart, and seen
        crashed = errorText(err);
        logger.warn('Discovery: a website check failed in our code', {
          seed: seed.name,
          website: seed.website,
          err: crashed,
        });
        result = { status: 'ok', ats: [], jobBoards: [] };
      }
      const careersUrl = result.careersUrl ?? null;
      const opted = (domain: string | null | undefined) =>
        Boolean(domain && blocklist?.companyDomain(domain));

      // Keka, Zoho Recruit: the platform's list of the employer's jobs
      let platformJobs = 0;
      if (careers && !crashed && !opted(seed.domain)) {
        const seen = new Set<string>();
        for (const ref of result.ats) {
          const platform = platformBoardOf(ref);
          if (!platform || seen.has(platform.host)) continue;
          seen.add(platform.host);
          const config = {
            platform: platform.platform,
            ...(platform.ref ? { platformRef: platform.ref } : {}),
          };
          const counts = await probeBoardCounts(
            JobSourceKind.JSONLD,
            platform.host,
            {
              sourceId: careers.id,
              sourceKey: careers.key,
              config: (careers.config ?? {}) as Record<string, unknown>,
            },
            workDir,
            45,
            // Counted from its list alone (Taleo: not each job's page)
            { ...config, listOnly: true }
          );
          if (!counts.found) continue;
          platformJobs += counts.total;
          const outcome = await upsertDiscoveredBoard(careers.id, {
            boardKey: platform.host,
            displayName: seed.name,
            careersUrl: careersUrl ?? seed.website,
            primaryDomain: seed.domain,
            discoveredVia: 'fingerprint',
            jobCount: counts.total,
            indiaJobs: counts.india,
            freshIndiaJobs: counts.freshIndia,
            config: { ...config, discovery: { at: new Date().toISOString(), via: 'platform' } },
          });
          if (outcome === 'created') careersSites++;
          if (outcome !== 'skipped') await approve(careers.id, platform.host);
        }
      }

      // No ATS a running source reads, and no platform list with jobs: its own
      // careers site (D31), or its pages on an ATS host no source reads
      const checkSite =
        careers &&
        !crashed &&
        result.status === 'ok' &&
        platformJobs === 0 &&
        needsCareersSiteCheck(result.ats, readable) &&
        !opted(seed.domain);
      let site: CareersSiteFinding | null = null;
      if (checkSite) {
        site = await findCareersSite(ingestHttp, {
          website: result.homeUrl ?? seed.website!,
          careersUrl,
          careersPage: result.careersPage,
          dataEndpoints: result.dataEndpoints,
          atsHosts: atsHostCandidates(result.ats.filter((r) => !readable(r.ats))),
          indiaDefault: seed.scope === 'INDIA',
        }).catch((err: unknown) => {
          if (isHeld(err)) throw err;
          crashed = errorText(err);
          logger.warn('Discovery: a careers-site check failed in our code', {
            seed: seed.name,
            website: seed.website,
            err: crashed,
          });
          return null;
        });
        // Its site may live on another domain than the seed's (a redirect): never an opted-out one.
        if (site && opted(site.domain)) site = null;
      }
      await prisma.ingestDiscoverySeed.update({
        where: { id: seed.id },
        data: {
          lastFingerprintAt: new Date(),
          lastStatus: crashed ? 'error' : result.status,
          lastError: crashed ?? result.error?.slice(0, 500) ?? null,
          atsRefs: [
            ...result.ats.map((r) => ({ ats: r.ats, board: r.board, url: r.url })),
            ...(site
              ? [
                  {
                    ats: 'CAREERS_SITE',
                    board: site.boardKey,
                    url: site.sitemapUrls[0] ?? site.listingUrls[0] ?? `https://${site.boardKey}`,
                  },
                ]
              : []),
          ] as Prisma.InputJsonValue,
          jobBoards: result.jobBoards,
          careersUrl,
          ...(checkSite && !seed.probedKinds.includes(JobSourceKind.JSONLD)
            ? { probedKinds: { push: JobSourceKind.JSONLD }, lastProbeAt: new Date() }
            : {}),
        },
      });
      seeds++;
      if (site && careers) {
        const outcome = await upsertDiscoveredBoard(careers.id, {
          boardKey: site.boardKey,
          // Another company's site (a group's) is named by the employer its jobs name
          displayName: site.own ? seed.name : (site.employer ?? seed.name),
          careersUrl: careersUrl ?? seed.website,
          primaryDomain: site.own ? (seed.domain ?? site.domain) : site.domain,
          discoveredVia: 'fingerprint',
          jobCount: site.jobPages,
          indiaJobs: site.indiaEstimate,
          freshIndiaJobs: site.freshIndiaEstimate,
          config: careersBoardConfig(site),
        });
        if (outcome === 'created') careersSites++;
        if (outcome !== 'skipped') await approve(careers.id, site.boardKey);
      }
      for (const ref of result.ats) {
        const kind = ATS_SOURCE_KIND[ref.ats];
        const source = kind ? sourceByKind.get(kind) : undefined;
        if (!source) continue;
        // A source that approves what it's given: a new candidate's India jobs
        // counted first, from its public list (one request); never a reader that
        // reads job by job (Workday, Oracle, SmartRecruiters, BambooHR: those wait
        // for a person), nor a board filed past a candidate (a seed checked again)
        const counts =
          approving.has(source.id) &&
          !connectorFor(source.kind).readsJobByJob &&
          (await awaitsApproval(source.id, ref.board, seed.name))
            ? await probeBoardCounts(
                source.kind,
                ref.board,
                {
                  sourceId: source.id,
                  sourceKey: source.key,
                  config: (source.config ?? {}) as Record<string, unknown>,
                },
                workDir
              )
            : null;
        const outcome = await upsertDiscoveredBoard(source.id, {
          boardKey: ref.board,
          displayName: seed.name,
          careersUrl: careersUrl ?? seed.website,
          primaryDomain: seed.domain,
          discoveredVia: 'fingerprint',
          ...(counts?.found
            ? { jobCount: counts.total, indiaJobs: counts.india, freshIndiaJobs: counts.freshIndia }
            : {}),
        });
        if (outcome === 'created') boards++;
        if (outcome !== 'skipped') await approve(source.id, ref.board);
      }
    } catch (err) {
      // Nothing was learned of this employer: it stays due, and so do the rest
      if (isHeld(err)) {
        held ??= err;
        return;
      }
      // One employer's trouble (a database error) never stops the batch.
      logger.warn('Discovery could not check an employer', {
        seed: seed.name,
        err: err instanceof Error ? err.message : err,
      });
    }
  });
  if (approved > 0) {
    logger.info('Discovery: boards approved as they were found (their source approves them)', {
      approved,
    });
  }
  const why = (held as CrawlHeldError | null)?.message;
  if (why) logger.info(`Discovery held back: ${why}`);
  return { seeds, boards, careersSites, approved, ...(why ? { held: why } : {}) };
}

/**
 * Name probes for one source's ATS: each seed's likely board names against
 * the public API. A board that answers with jobs is filed as a candidate,
 * with its India counts. Paced by the HTTP client, a batch per run; some
 * platforms more slowly, and only for the employers they list (PACED_PROBES).
 * A guess the platform doesn't answer (a 429, an open circuit), or that the
 * engine holds back (a stop, a daily limit), ends the batch and leaves that
 * employer untried: on 17 Nov 2026 Workable's refusals marked about 1,225
 * employers as tried that it was never asked about.
 */
export async function nameProbeBoards(args: {
  sourceId: string;
  sourceKey: string;
  kind: JobSourceKind;
  config: Record<string, unknown>;
  workDir: string;
  batch: number;
  /** The wait between a paced platform's guesses (tests) */
  gapMs?: number;
  /** Sources that approve what discovery files (autoApprovingSources): a board found is approved at once */
  approving?: Map<string, number>;
}): Promise<number> {
  if (!NAME_PROBE_KINDS.has(args.kind) || args.batch <= 0) return 0;
  const variants =
    args.kind === JobSourceKind.PERSONIO || args.kind === JobSourceKind.BREEZY ? 1 : 2;
  const paced = PACED_PROBES[args.kind];
  const take = Math.min(args.batch, paced?.seedsPerBatch ?? Number.POSITIVE_INFINITY);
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
      let counts: Awaited<ReturnType<typeof probeBoardCounts>>;
      try {
        counts = await probeBoardCounts(args.kind, guess, args, args.workDir);
      } catch (err) {
        if (!isHeld(err)) throw err;
        unanswered = err.message;
        break;
      }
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
      if (outcome !== 'skipped' && args.approving) {
        await approveIfAllowed(args.sourceId, guess, args.approving);
      }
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

/** The pace of a source's name probes (discovery/pace.ts) */
export const namesPace = (sourceKey: string): string => `names:${sourceKey}`;

/**
 * Name probes for every running source whose ATS answers a name guess (the
 * `discovery-name-probes` housekeeping; owner decision, 5 Nov 2026): the names
 * due by the clock, at most `perDay` a day for each ATS (100, owner decision,
 * 23 Nov 2026; it was 24,000 when the server was suspended). A source is
 * skipped as its own run would be: not ACTIVE, its route paused, or its legal
 * gate closed (a Greenhouse without its clearance). One batch per source at a
 * time.
 */
export async function probeNamesForAll(args: {
  perDay: number;
  workDir: string;
}): Promise<{ sources: number; boards: number; skipped: string[] }> {
  const sources = await prisma.jobSource.findMany({
    where: { kind: { in: [...NAME_PROBE_KINDS] }, status: JobSourceStatus.ACTIVE },
    include: { route: { select: { status: true, defaults: true } } },
    orderBy: { key: 'asc' },
  });
  // Sources that approve what discovery files: a board a guess finds is approved at once
  const approving = await autoApprovingSources(sources);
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
      const created = await withLock(`ingest:discovery-probe:${source.id}`, 30 * 60, async () =>
        nameProbeBoards({
          sourceId: source.id,
          sourceKey: source.key,
          kind: source.kind,
          config: (source.config ?? {}) as Record<string, unknown>,
          workDir: args.workDir,
          // Under the lock: what is due while its last batch still runs stays due
          batch: await takeDue(namesPace(source.key), args.perDay),
          approving,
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
