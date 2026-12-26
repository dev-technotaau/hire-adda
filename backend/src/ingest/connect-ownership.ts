import {
  AtsConnectRequestStatus,
  IngestTrigger,
  JobBoardStatus,
  JobSourceKind,
  JobSourceLegalBasis,
  JobSourceStatus,
  Prisma,
  TeamMemberStatus,
  type JobSource,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { withLock } from '../utils/distributed-lock';
import { workItem } from '../services/staff-work-items';
import { addCompanyAlias } from './companies/resolve';
import { isHeld } from './http/held';
import { notifyAdmins } from './notify/admin';
import { createRun } from './scheduler/operations';
import {
  ATS_OF_KIND,
  CONNECT_WAIT,
  boardAddressDomains,
  namesBoard,
  pagesToCheck,
  verifiedDomainsFrom,
  type ConnectWait,
} from './connect-proof';

/**
 * Connect your ATS: is the board the company's? (4 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A connection attaches every job the board syncs to the connecting company
 * (runner/context `consentedCompanyIdFor`, "whatever name the feed gives"),
 * and disconnecting closes them all. Until 4 Nov 2026 any employer could
 * connect any board, so it is now applied at once only when the board is
 * shown to be the company's (connect-proof.ts):
 *
 *   - its own address is on one of the company's verified domains (a careers
 *     site, an ATS on the company's host), or
 *   - a reviewer connected this board to this company before (it was
 *     disconnected since), or
 *   - a page of the company's own website, on such a domain, links to it: the
 *     ingest worker reads the site a minute or two later (`runConnectChecks`)
 *     and connects it when it finds the link.
 *
 * Anything else waits for a reviewer as an AtsConnectRequest (External Jobs →
 * Boards → Connection requests), and the board is left exactly as it is: a
 * live board keeps syncing, a new one isn't created. The employer's key, if
 * any, waits on the request.
 *
 * Never, from the employer's side: a board that opted out, or that a reviewer
 * rejected, can't be connected (409); one listed under another company isn't
 * taken over: it waits for a reviewer, who merges the companies or moves the
 * board first (approving refuses while it is still listed elsewhere).
 */

/** Who is connecting: the company the employer works in (employer-connect `ownedCompany`). */
export interface ConnectingCompany {
  id: string;
  companyName: string;
  primaryDomain: string | null;
}

/** The board asked for, as employer-connect read it. */
export interface ConnectTarget {
  source: Pick<JobSource, 'id' | 'key' | 'kind' | 'status'>;
  boardKey: string;
  /** The option picked in Connect your ATS (LEVER, WORKDAY, JSONLD…) and its label */
  ats: string;
  atsLabel: string;
  /** What the employer typed */
  value: string;
  /** A careers site (D31): its domain, and the settings it is read with */
  siteDomain: string | null;
  siteConfig: Prisma.InputJsonValue | null;
  /** The employer's own key for the board, already encrypted */
  credentialsEnc: string | null;
}

export type ConnectOutcome =
  | { id: string; type: 'board'; status: 'syncing' }
  | {
      id: string;
      type: 'request';
      status: 'checking' | 'awaiting review';
      reason: ConnectWait;
    };

const BOARD_SELECT = {
  id: true,
  status: true,
  companyId: true,
  careersUrl: true,
  company: { select: { id: true, companyName: true, mergedIntoId: true, userId: true } },
} satisfies Prisma.JobSourceBoardSelect;
type BoardRow = Prisma.JobSourceBoardGetPayload<{ select: typeof BOARD_SELECT }>;

function findBoard(sourceId: string, boardKey: string) {
  return prisma.jobSourceBoard.findUnique({
    where: { sourceId_boardKey: { sourceId, boardKey } },
    select: BOARD_SELECT,
  });
}

/** A board that opted out, or that a reviewer rejected, is never connected from here. */
function assertConnectable(board: Pick<BoardRow, 'status'> | null): void {
  if (board?.status === JobBoardStatus.OPTED_OUT) {
    throw new AppError(
      "This board was taken off Hire Adda at its employer's request, so it can't be connected from here. If it's yours and you'd like it listed again, contact support.",
      409,
      'ATS_CONNECT_OPTED_OUT'
    );
  }
  if (board?.status === JobBoardStatus.REJECTED) {
    throw new AppError(
      "Our team turned this board down, so it can't be connected from here. If it's yours, contact support and we'll look at it again.",
      409,
      'ATS_CONNECT_REJECTED'
    );
  }
}

/** The other company a board is listed under, or null (none, this one, or one merged into this one). */
function listedElsewhere(
  board: BoardRow | null,
  companyId: string
): { id: string; companyName: string; unclaimed: boolean } | null {
  if (!board?.companyId || !board.company) return null;
  if (board.companyId === companyId || board.company.mergedIntoId === companyId) return null;
  return {
    id: board.company.id,
    companyName: board.company.companyName,
    unclaimed: board.company.userId === null,
  };
}

/** The company's verified domains: work domains of verified emails on its account. */
export async function verifiedDomainsOf(companyId: string): Promise<string[]> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      user: { select: { email: true, isEmailVerified: true } },
      teamMembers: {
        where: { status: TeamMemberStatus.ACTIVE, userId: { not: null } },
        select: { user: { select: { email: true, isEmailVerified: true } } },
      },
    },
  });
  if (!company) return [];
  return verifiedDomainsFrom([company.user, ...company.teamMembers.map((m) => m.user)]);
}

/**
 * The employer asked to connect a board: connect it at once when it is shown
 * to be the company's, else file it for the website check or a reviewer.
 */
export async function connectBoard(
  userId: string,
  company: ConnectingCompany,
  target: ConnectTarget
): Promise<ConnectOutcome> {
  const board = await findBoard(target.source.id, target.boardKey);
  assertConnectable(board);
  const elsewhere = listedElsewhere(board, company.id);
  const verified = await verifiedDomainsOf(company.id);
  const own = boardAddressDomains({ siteDomain: target.siteDomain, value: target.value });
  const proofDomain = own.find((d) => verified.includes(d)) ?? null;
  // A reviewer already connected this board to this company (it was disconnected since).
  const approvedBefore =
    !proofDomain && !elsewhere
      ? await prisma.atsConnectRequest.findFirst({
          where: {
            sourceId: target.source.id,
            boardKey: target.boardKey,
            companyId: company.id,
            status: AtsConnectRequestStatus.APPROVED,
          },
          select: { id: true },
        })
      : null;

  if ((proofDomain || approvedBefore) && !elsewhere) {
    const boardId = await applyConnection({
      userId,
      company,
      target,
      proofDomain,
      verified,
    });
    logger.info('ATS board connected at once', {
      companyId: company.id,
      boardId,
      proof: proofDomain
        ? `verified domain ${proofDomain}`
        : `approved before (${approvedBefore?.id})`,
    });
    return { id: boardId, type: 'board', status: 'syncing' };
  }

  // The company's website may link to the board: the worker reads it.
  const canCheck =
    !proofDomain &&
    verified.length > 0 &&
    !target.siteDomain &&
    Boolean(ATS_OF_KIND[target.source.kind]);
  const reason: ConnectWait = elsewhere
    ? CONNECT_WAIT.LINKED_ELSEWHERE
    : canCheck
      ? CONNECT_WAIT.CHECKING
      : CONNECT_WAIT.NOT_PROVEN;
  const checks = {
    verifiedDomains: verified,
    boardDomains: own,
    proofDomain,
    listedUnder: elsewhere,
    boardStatus: board?.status ?? null,
  };
  const request = await fileRequest({
    userId,
    company,
    target,
    reason,
    proof: proofDomain ? 'DOMAIN' : null,
    checks,
    checked: !canCheck,
  });
  if (reason !== CONNECT_WAIT.CHECKING) {
    await tellReviewers({
      requestId: request.id,
      companyName: company.companyName,
      atsLabel: target.atsLabel,
      boardKey: target.boardKey,
      reason,
      verified,
      listedUnder: elsewhere?.companyName ?? null,
    });
  }
  return {
    id: request.id,
    type: 'request',
    status: reason === CONNECT_WAIT.CHECKING ? 'checking' : 'awaiting review',
    reason,
  };
}

/** One open request per company and board: asking again refreshes it. */
async function fileRequest(args: {
  userId: string;
  company: ConnectingCompany;
  target: ConnectTarget;
  reason: ConnectWait;
  proof: string | null;
  checks: Record<string, unknown>;
  /** Nothing for the worker to read */
  checked: boolean;
}) {
  const { target } = args;
  const data = {
    requestedBy: args.userId,
    ats: target.ats,
    value: target.value.slice(0, 500),
    reason: args.reason,
    proof: args.proof,
    checks: args.checks as Prisma.InputJsonValue,
    checkedAt: args.checked ? new Date() : null,
    credentialsEnc: target.credentialsEnc,
    config: target.siteConfig ?? Prisma.DbNull,
  };
  const open = await prisma.atsConnectRequest.findFirst({
    where: {
      sourceId: target.source.id,
      boardKey: target.boardKey,
      companyId: args.company.id,
      status: AtsConnectRequestStatus.PENDING,
    },
    select: { id: true },
  });
  if (open) {
    return prisma.atsConnectRequest.update({ where: { id: open.id }, data, select: { id: true } });
  }
  return prisma.atsConnectRequest.create({
    data: {
      ...data,
      sourceId: target.source.id,
      boardKey: target.boardKey,
      companyId: args.company.id,
    },
    select: { id: true },
  });
}

/**
 * Apply a connection: the board becomes the company's, with its consent, and
 * syncs. The rules are checked again here, at the last moment (a reviewer's
 * approval, the website check), so nothing is ever taken over.
 */
export async function applyConnection(args: {
  /** Who gave the consent (the employer who asked) */
  userId: string;
  company: ConnectingCompany;
  target: Pick<
    ConnectTarget,
    'source' | 'boardKey' | 'siteDomain' | 'siteConfig' | 'credentialsEnc'
  >;
  /** The verified domain that showed the board is the company's, if one did */
  proofDomain: string | null;
  /** The company's verified domains (their opt-out entries are lifted) */
  verified: string[];
}): Promise<string> {
  const { source, boardKey } = args.target;
  const board = await findBoard(source.id, boardKey);
  assertConnectable(board);
  const elsewhere = listedElsewhere(board, args.company.id);
  if (elsewhere) {
    throw new AppError(
      `This board is listed under ${elsewhere.companyName}. Merge that company into ${args.company.companyName} (Companies), or move the board to it, first.`,
      409,
      'ATS_CONNECT_TAKEN'
    );
  }
  const now = new Date();
  const consent = {
    companyId: args.company.id,
    status: JobBoardStatus.ACTIVE,
    legalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT,
    consentAt: now,
    consentBy: args.userId,
    connectedBy: args.userId,
    nextRunAt: now,
    ...(args.target.siteConfig ? { config: args.target.siteConfig } : {}),
    ...(args.target.credentialsEnc ? { credentialsEnc: args.target.credentialsEnc } : {}),
  };
  const saved = await prisma.jobSourceBoard.upsert({
    where: { sourceId_boardKey: { sourceId: source.id, boardKey } },
    create: {
      sourceId: source.id,
      boardKey,
      displayName: args.company.companyName,
      discoveredVia: 'employer',
      primaryDomain: args.target.siteDomain ?? args.proofDomain ?? args.company.primaryDomain,
      ...consent,
    },
    update: consent,
    select: { id: true },
  });
  // The company's own board from now on.
  await addCompanyAlias(args.company.id, 'SOURCE_REF', `${source.key}:${boardKey}`, args.userId);
  // Its domains no longer blocked by an earlier opt-out: only the verified ones
  // (a profile's website is the employer's say-so, and could be anyone's).
  if (args.verified.length) {
    await prisma.ingestBlocklist.deleteMany({
      where: { type: 'EMPLOYER_OPT_OUT', value: { in: args.verified } },
    });
  }
  if (source.status === JobSourceStatus.ACTIVE) {
    await createRun({
      sourceId: source.id,
      boardId: saved.id,
      operation: 'FETCH_NEW',
      trigger: 'MANUAL',
      triggeredBy: args.userId,
    }).catch(() => null);
  }
  return saved.id;
}

const REQUEST_INCLUDE = {
  company: { select: { id: true, companyName: true, primaryDomain: true } },
  source: { select: { id: true, key: true, kind: true, status: true } },
} satisfies Prisma.AtsConnectRequestInclude;

/** A reviewer (or the website check, as 'system') approves a waiting request: the connection is applied. */
export async function approveConnectRequest(
  id: string,
  actorId: string,
  note?: string | null
): Promise<{ boardId: string }> {
  const request = await prisma.atsConnectRequest.findUnique({
    where: { id },
    include: REQUEST_INCLUDE,
  });
  if (!request) throw new AppError('Request not found', 404);
  if (request.status !== AtsConnectRequestStatus.PENDING) {
    throw new AppError(`This request was already ${request.status.toLowerCase()}`, 409);
  }
  const verified = await verifiedDomainsOf(request.companyId);
  const boardId = await applyConnection({
    userId: request.requestedBy,
    company: request.company,
    target: {
      source: request.source,
      boardKey: request.boardKey,
      siteDomain: request.source.kind === JobSourceKind.JSONLD ? request.boardKey : null,
      siteConfig: (request.config ?? null) as Prisma.InputJsonValue | null,
      credentialsEnc: request.credentialsEnc,
    },
    proofDomain: (request.checks as { proofDomain?: string | null } | null)?.proofDomain ?? null,
    verified,
  });
  await prisma.atsConnectRequest.updateMany({
    where: { id, status: AtsConnectRequestStatus.PENDING },
    data: {
      status: AtsConnectRequestStatus.APPROVED,
      decidedBy: actorId,
      decidedAt: new Date(),
      decisionNote: note?.trim() || null,
      // The key is on the board now
      credentialsEnc: null,
    },
  });
  logger.info('ATS connection request approved', { requestId: id, boardId, by: actorId });
  void tellEmployer(id, 'approved').catch((err) =>
    logger.warn('ATS connection: employer notification failed', {
      requestId: id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { boardId };
}

/** A reviewer declines a waiting request; the employer is told why. */
export async function declineConnectRequest(id: string, actorId: string, note: string) {
  const done = await prisma.atsConnectRequest.updateMany({
    where: { id, status: AtsConnectRequestStatus.PENDING },
    data: {
      status: AtsConnectRequestStatus.DECLINED,
      decidedBy: actorId,
      decidedAt: new Date(),
      decisionNote: note.trim(),
      credentialsEnc: null,
    },
  });
  if (done.count === 0) {
    const exists = await prisma.atsConnectRequest.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!exists) throw new AppError('Request not found', 404);
    throw new AppError(`This request was already ${exists.status.toLowerCase()}`, 409);
  }
  void tellEmployer(id, 'declined').catch((err) =>
    logger.warn('ATS connection: employer notification failed', {
      requestId: id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { declined: true };
}

/** The employer withdraws its waiting request, or dismisses a declined one. */
export async function withdrawConnectRequest(companyId: string, id: string): Promise<boolean> {
  const done = await prisma.atsConnectRequest.updateMany({
    where: {
      id,
      companyId,
      status: { in: [AtsConnectRequestStatus.PENDING, AtsConnectRequestStatus.DECLINED] },
    },
    data: { status: AtsConnectRequestStatus.WITHDRAWN, credentialsEnc: null },
  });
  return done.count > 0;
}

/**
 * Hire Adda disconnected a board (admin/connections.ts): its approvals for
 * the company stop counting, so connecting again needs proof or a new review
 * (`connectBoard` accepts an earlier approval otherwise).
 */
export async function revokeApprovals(args: {
  sourceId: string;
  boardKey: string;
  companyId: string;
  actorId: string;
  reason: string;
}): Promise<number> {
  const done = await prisma.atsConnectRequest.updateMany({
    where: {
      sourceId: args.sourceId,
      boardKey: args.boardKey,
      companyId: args.companyId,
      status: AtsConnectRequestStatus.APPROVED,
    },
    data: {
      status: AtsConnectRequestStatus.REVOKED,
      decidedBy: args.actorId,
      decidedAt: new Date(),
      decisionNote: `Disconnected by Hire Adda: ${args.reason}`.slice(0, 2000),
    },
  });
  return done.count;
}

// ── The website check (ingest worker, housekeeping `connect-checks`) ────

const CHECK_LOCK = 'ingest:connect-checks';
/**
 * Requests whose website is read per run (every 2 minutes). Each reads at
 * most a dozen pages, usually two or three, paced and robots-checked by the
 * engine's HTTP client: a handful of fetches per connection, never a crawl.
 */
const CHECKS_PER_RUN = 3;

/**
 * Read the websites of companies waiting on the check for a link to the board
 * they asked for: found on their own verified domain, the board is connected;
 * not found, a reviewer decides. Then requests that waited because the board
 * was listed under another company: once a reviewer merged the companies or
 * moved the board, one the company had shown to be its own is connected.
 */
export async function runConnectChecks(): Promise<{
  checked: number;
  connected: number;
  toReview: number;
  skipped?: string;
}> {
  // It reads employers' sites: the switches a scheduled run follows.
  const { runAllowed } = await import('./engine');
  const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
  if (!allowed.ok) return { checked: 0, connected: 0, toReview: 0, skipped: allowed.reason };
  const outcome = await withLock(CHECK_LOCK, 20 * 60, async () => {
    let checked = 0;
    let connected = 0;
    let toReview = 0;
    const due = await prisma.atsConnectRequest.findMany({
      where: { status: AtsConnectRequestStatus.PENDING, checkedAt: null },
      orderBy: { createdAt: 'asc' },
      take: CHECKS_PER_RUN,
      select: { id: true },
    });
    for (const { id } of due) {
      try {
        const result = await checkWebsite(id);
        if (result === 'skipped') continue;
        checked++;
        if (result === 'connected') connected++;
        if (result === 'review') toReview++;
      } catch (err) {
        // Held back (a stop, a limit, the proxy): the request still waits for its check
        if (isHeld(err)) {
          logger.info(`ATS connection website check held back: ${err.message}`);
          break;
        }
        logger.warn('ATS connection website check failed', {
          requestId: id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
    connected += await settleListedElsewhere();
    return { checked, connected, toReview };
  });
  return outcome ?? { checked: 0, connected: 0, toReview: 0, skipped: 'Another check is running' };
}

async function checkWebsite(id: string): Promise<'connected' | 'review' | 'waiting' | 'skipped'> {
  const request = await prisma.atsConnectRequest.findUnique({
    where: { id },
    include: {
      ...REQUEST_INCLUDE,
      company: {
        select: {
          id: true,
          companyName: true,
          primaryDomain: true,
          careersPageUrl: true,
          website: true,
        },
      },
    },
  });
  if (!request || request.status !== AtsConnectRequestStatus.PENDING || request.checkedAt) {
    return 'skipped';
  }
  const ats = ATS_OF_KIND[request.source.kind];
  const verified = await verifiedDomainsOf(request.companyId);
  const board = await findBoard(request.sourceId, request.boardKey);
  const starts = ats
    ? pagesToCheck({
        verified,
        careersPageUrl: request.company.careersPageUrl,
        website: request.company.website,
        boardCareersUrl: board?.careersUrl,
      })
    : [];
  const pagesRead: Array<{ start: string; status: string; error?: string }> = [];
  let found: { page: string; link: string } | null = null;
  if (ats && starts.length) {
    const { fingerprintWebsite } = await import('./discovery/fingerprint');
    const { ingestHttp } = await import('./http/client');
    const target = { ats, boardKey: request.boardKey };
    for (const start of starts) {
      const result = await fingerprintWebsite(ingestHttp, start, {
        done: (refs) => refs.some((r) => namesBoard(r, target)),
      });
      pagesRead.push({
        start,
        status: result.status,
        ...(result.error ? { error: result.error.slice(0, 200) } : {}),
      });
      const ref = result.ats.find((r) => namesBoard(r, target));
      if (ref) {
        found = { page: result.careersUrl ?? result.homeUrl ?? start, link: ref.url };
        break;
      }
    }
  }
  const checks = {
    ...((request.checks as Record<string, unknown> | null) ?? {}),
    verifiedDomains: verified,
    website: { pagesRead, found },
  } as Prisma.InputJsonValue;
  const stillChecking = request.reason === CONNECT_WAIT.CHECKING;
  // Claimed with the write, so a second worker never decides the same request.
  const claimed = await prisma.atsConnectRequest.updateMany({
    where: { id, status: AtsConnectRequestStatus.PENDING, checkedAt: null },
    data: {
      checkedAt: new Date(),
      checks,
      ...(found ? { proof: 'WEBSITE' } : {}),
      ...(!found && stillChecking ? { reason: CONNECT_WAIT.NOT_PROVEN } : {}),
    },
  });
  if (claimed.count === 0) return 'skipped';
  if (found && stillChecking) {
    try {
      await approveConnectRequest(
        id,
        'system',
        `Linked from ${found.page}, on the company's own site`
      );
      return 'connected';
    } catch (err) {
      // Something changed meanwhile (the board opted out, or went to another company)
      await prisma.atsConnectRequest.updateMany({
        where: { id, status: AtsConnectRequestStatus.PENDING },
        data: { reason: CONNECT_WAIT.NOT_PROVEN },
      });
      logger.warn('ATS connection found on the website but not applied', {
        requestId: id,
        err: err instanceof Error ? err.message : err,
      });
      return 'review';
    }
  }
  if (!found && stillChecking) {
    await tellReviewers({
      requestId: id,
      companyName: request.company.companyName,
      atsLabel: await atsLabelOf(request.ats),
      boardKey: request.boardKey,
      reason: CONNECT_WAIT.NOT_PROVEN,
      verified,
      listedUnder: null,
      websiteRead: true,
    });
    return 'review';
  }
  // Listed under another company: a reviewer settles that first.
  return 'waiting';
}

/** Requests that waited only because another company had the board, once it doesn't. */
async function settleListedElsewhere(): Promise<number> {
  const waiting = await prisma.atsConnectRequest.findMany({
    where: {
      status: AtsConnectRequestStatus.PENDING,
      reason: CONNECT_WAIT.LINKED_ELSEWHERE,
      checkedAt: { not: null },
    },
    select: { id: true, sourceId: true, boardKey: true, companyId: true, proof: true },
    take: 50,
  });
  let connected = 0;
  for (const request of waiting) {
    const board = await findBoard(request.sourceId, request.boardKey);
    if (listedElsewhere(board, request.companyId)) continue;
    if (
      board &&
      (board.status === JobBoardStatus.OPTED_OUT || board.status === JobBoardStatus.REJECTED)
    ) {
      continue;
    }
    if (!request.proof) {
      // Nothing showed it is theirs: now a plain review.
      await prisma.atsConnectRequest.updateMany({
        where: { id: request.id, status: AtsConnectRequestStatus.PENDING },
        data: { reason: CONNECT_WAIT.NOT_PROVEN },
      });
      continue;
    }
    try {
      await approveConnectRequest(
        request.id,
        'system',
        request.proof === 'WEBSITE'
          ? "No longer listed elsewhere; linked from the company's own site"
          : "No longer listed elsewhere; on the company's verified domain"
      );
      connected++;
    } catch (err) {
      logger.warn('ATS connection request could not be applied', {
        requestId: request.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return connected;
}

// ── Telling people ──────────────────────────────────────────────────────

async function atsLabelOf(ats: string): Promise<string> {
  const { CONNECT_OPTIONS } = await import('./employer-connect');
  return CONNECT_OPTIONS.find((o) => o.ats === ats)?.label ?? ats;
}

const WHY: Record<ConnectWait, string> = {
  CHECKING: '',
  NOT_PROVEN: 'Nothing shows the board is theirs',
  LINKED_ELSEWHERE: 'The board is listed under another company',
};

async function tellReviewers(args: {
  requestId: string;
  companyName: string;
  atsLabel: string;
  boardKey: string;
  reason: ConnectWait;
  verified: string[];
  listedUnder: string | null;
  websiteRead?: boolean;
}): Promise<void> {
  const domains = args.verified.length
    ? `Their verified domains: ${args.verified.join(', ')}.`
    : 'No one on their account has a verified work email.';
  const detail =
    args.reason === CONNECT_WAIT.LINKED_ELSEWHERE
      ? `${WHY.LINKED_ELSEWHERE} (${args.listedUnder}): merge the companies or move the board, then approve; or decline.`
      : args.websiteRead
        ? `We read their website and found no link to it. ${domains}`
        : `${WHY.NOT_PROVEN}. ${domains}`;
  await notifyAdmins({
    kind: 'COMPANY_MATCH',
    title: `${args.companyName} asked to connect ${args.atsLabel} ${args.boardKey}`,
    message: detail,
    link: '/super-admin/external-jobs/boards?tab=connections',
    metadata: workItem('ats-connect', args.requestId),
  });
}

async function tellEmployer(requestId: string, outcome: 'approved' | 'declined'): Promise<void> {
  const request = await prisma.atsConnectRequest.findUnique({
    where: { id: requestId },
    select: {
      ats: true,
      boardKey: true,
      requestedBy: true,
      decisionNote: true,
      company: { select: { companyName: true } },
    },
  });
  if (!request) return;
  const user = await prisma.user.findUnique({
    where: { id: request.requestedBy },
    select: { id: true, email: true, firstName: true },
  });
  if (!user) return;
  const [{ env }, { notificationService }, templates, atsLabel] = await Promise.all([
    import('../config/env'),
    import('../services/notification.service'),
    import('../templates/email/external-jobs'),
    atsLabelOf(request.ats),
  ]);
  const connectionsUrl = `${env.FRONTEND_URL ?? 'https://hireadda.in'}/employer/ats-connections`;
  const common = {
    recipientName: user.firstName,
    companyName: request.company.companyName,
    atsLabel,
    board: request.boardKey,
    connectionsUrl,
  };
  const tmpl =
    outcome === 'approved'
      ? templates.atsConnectApprovedEmail(common)
      : templates.atsConnectDeclinedEmail({
          ...common,
          note: request.decisionNote ?? 'No reason given.',
        });
  await notificationService.send({
    userId: user.id,
    title:
      outcome === 'approved'
        ? `${atsLabel} connected: your jobs are syncing`
        : `We couldn't connect your ${atsLabel} board`,
    message:
      outcome === 'approved'
        ? `${request.boardKey} is connected to ${request.company.companyName}. Its open jobs appear on your company page within the hour.`
        : `${request.boardKey}: ${request.decisionNote ?? 'our team declined the connection.'}`,
    category: 'ats_connection',
    link: connectionsUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text },
  });
}
