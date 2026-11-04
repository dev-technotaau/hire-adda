import { z } from 'zod';
import {
  AtsConnectRequestStatus,
  ExternalJobState,
  JobBoardStatus,
  JobSourceLegalBasis,
  JobSourceStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { connectorFor } from '../connectors/registry';
import { revokeApprovals } from '../connect-ownership';
import { CONNECT_OPTIONS, closeConnectedBoard, closeConnectedFeed } from '../employer-connect';
import { addEvent } from '../notices/notices';

/**
 * Employer connections (External Jobs → Boards → Employer connections, and a
 * company's page): every board and feed a registered employer connected with
 * Connect your ATS, how it was shown to be theirs, how it syncs, and Hire
 * Adda's Disconnect. Requests that still wait are in connect-requests.ts.
 *
 * A board is the employer's when someone connected it (`connectedBy`); a feed
 * is a source Connect your ATS created (`licenceRef` "employer-connect:…",
 * `config.connectedCompanyId`).
 */

export const connectionFilterSchema = z.object({
  companyId: z.string().uuid().optional(),
});

export const staffDisconnectSchema = z.object({
  /** Sent to the employer */
  reason: z.string().trim().min(3, 'Say why: the employer is told').max(1000),
});

/** More than Connect your ATS will see for a long while; the table filters and sorts in the browser. */
const MAX_ROWS = 2000;

/** Where a connection stands, in words the console and the employer share. */
export type ConnectionState =
  | 'syncing'
  | 'paused'
  | 'disconnected'
  | 'awaiting activation'
  | 'board not found'
  | 'opted out'
  | 'rejected'
  | 'pending'
  | 'removed'
  | 'failing';

function boardState(b: {
  status: JobBoardStatus;
  legalBasis: JobSourceLegalBasis | null;
  consentAt: Date | null;
}): ConnectionState {
  switch (b.status) {
    case JobBoardStatus.ACTIVE:
      return 'syncing';
    // Disconnecting clears the consent; a pause by staff keeps it
    case JobBoardStatus.PAUSED:
      return b.consentAt ? 'paused' : 'disconnected';
    case JobBoardStatus.DEAD:
      return 'board not found';
    case JobBoardStatus.OPTED_OUT:
      return 'opted out';
    case JobBoardStatus.REJECTED:
      return 'rejected';
    default:
      return 'pending';
  }
}

function feedState(s: { status: JobSourceStatus; pauseReason: string | null }): ConnectionState {
  switch (s.status) {
    case JobSourceStatus.ACTIVE:
      return 'syncing';
    case JobSourceStatus.TESTING:
      return 'awaiting activation';
    case JobSourceStatus.PAUSED:
      return s.pauseReason?.startsWith('Disconnected') ? 'disconnected' : 'paused';
    case JobSourceStatus.REMOVED:
    case JobSourceStatus.PURGING:
      return 'removed';
    default:
      return 'failing';
  }
}

const labelOf = (ats: string | undefined, fallback: string) =>
  CONNECT_OPTIONS.find((o) => o.ats === ats)?.label ?? fallback;

export async function listEmployerConnections(f: z.infer<typeof connectionFilterSchema>) {
  const [boards, feeds] = await Promise.all([
    prisma.jobSourceBoard.findMany({
      where: { connectedBy: { not: null }, ...(f.companyId ? { companyId: f.companyId } : {}) },
      orderBy: [{ consentAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
      take: MAX_ROWS,
      select: {
        id: true,
        sourceId: true,
        boardKey: true,
        status: true,
        legalBasis: true,
        consentAt: true,
        connectedBy: true,
        companyId: true,
        primaryDomain: true,
        lastSuccessAt: true,
        lastErrorAt: true,
        lastError: true,
        nextRunAt: true,
        createdAt: true,
        updatedAt: true,
        source: { select: { id: true, key: true, displayName: true, kind: true, status: true } },
      },
    }),
    prisma.jobSource.findMany({
      where: {
        licenceRef: { startsWith: 'employer-connect:' },
        ...(f.companyId ? { config: { path: ['connectedCompanyId'], equals: f.companyId } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_ROWS,
      select: {
        id: true,
        key: true,
        displayName: true,
        kind: true,
        status: true,
        config: true,
        createdBy: true,
        createdAt: true,
        lastSuccessAt: true,
        lastErrorAt: true,
        lastError: true,
        pausedAt: true,
        pauseReason: true,
      },
    }),
  ]);

  const feedConfig = (config: unknown) =>
    (config ?? {}) as {
      connectedCompanyId?: string;
      connectAts?: string;
      url?: string;
      sitemapUrls?: string[];
    };
  const companyIds = [
    ...new Set(
      [
        ...boards.map((b) => b.companyId),
        ...feeds.map((s) => feedConfig(s.config).connectedCompanyId),
      ].filter((id): id is string => Boolean(id))
    ),
  ];
  const userIds = [
    ...new Set(
      [...boards.map((b) => b.connectedBy), ...feeds.map((s) => s.createdBy)].filter(
        (id): id is string => Boolean(id)
      )
    ),
  ];
  const [companies, users, liveByBoard, liveBySource, decisions] = await Promise.all([
    companyIds.length
      ? prisma.companyProfile.findMany({
          where: { id: { in: companyIds } },
          select: {
            id: true,
            companyName: true,
            slug: true,
            primaryDomain: true,
            isVerified: true,
          },
        })
      : [],
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, email: true, firstName: true, lastName: true },
        })
      : [],
    boards.length
      ? prisma.externalJobLink.groupBy({
          by: ['boardId'],
          where: { boardId: { in: boards.map((b) => b.id) }, state: ExternalJobState.ACTIVE },
          _count: { _all: true },
        })
      : [],
    feeds.length
      ? prisma.externalJobLink.groupBy({
          by: ['sourceId'],
          where: { sourceId: { in: feeds.map((s) => s.id) }, state: ExternalJobState.ACTIVE },
          _count: { _all: true },
        })
      : [],
    // How each board was shown to be the company's: a reviewer's or the website
    // check's approval. None means it connected at once on a verified domain.
    boards.length
      ? prisma.atsConnectRequest.findMany({
          where: {
            status: { in: [AtsConnectRequestStatus.APPROVED, AtsConnectRequestStatus.REVOKED] },
            OR: boards.map((b) => ({ sourceId: b.sourceId, boardKey: b.boardKey })),
          },
          orderBy: { decidedAt: 'desc' },
          select: {
            sourceId: true,
            boardKey: true,
            companyId: true,
            status: true,
            proof: true,
            decidedBy: true,
            decidedAt: true,
            checks: true,
          },
        })
      : [],
  ]);
  const companyOf = new Map(companies.map((c) => [c.id, c]));
  const nameOf = (id: string | null | undefined) => {
    const u = id ? users.find((x) => x.id === id) : undefined;
    return u
      ? {
          id: u.id,
          email: u.email,
          name: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email,
        }
      : null;
  };
  const liveBoard = new Map(liveByBoard.map((g) => [g.boardId, g._count._all]));
  const liveFeed = new Map(liveBySource.map((g) => [g.sourceId, g._count._all]));
  const reviewerIds = [
    ...new Set(
      decisions.map((d) => d.decidedBy).filter((id): id is string => !!id && id !== 'system')
    ),
  ];
  const reviewers = reviewerIds.length
    ? await prisma.user.findMany({
        where: { id: { in: reviewerIds } },
        select: { id: true, email: true, firstName: true, lastName: true },
      })
    : [];
  const reviewerName = (id: string | null) => {
    if (!id) return null;
    if (id === 'system') return 'the website check';
    const u = reviewers.find((r) => r.id === id);
    return u ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email : 'a reviewer';
  };

  const boardRows = boards.map((b) => {
    const decision = decisions.find(
      (d) => d.sourceId === b.sourceId && d.boardKey === b.boardKey && d.companyId === b.companyId
    );
    const how = !decision
      ? `At once: on the company's verified domain${b.primaryDomain ? ` (${b.primaryDomain})` : ''}`
      : decision.status === AtsConnectRequestStatus.REVOKED
        ? `Disconnected by ${reviewerName(decision.decidedBy)}`
        : decision.decidedBy === 'system'
          ? "Found on the company's own website"
          : `Approved by ${reviewerName(decision.decidedBy)}`;
    return {
      kind: 'board' as const,
      id: b.id,
      ats: labelOf(
        CONNECT_OPTIONS.find((o) => o.kind === b.source.kind)?.ats,
        b.source.displayName
      ),
      value: b.boardKey,
      state: boardState(b),
      status: b.status as string,
      consented: b.legalBasis === JobSourceLegalBasis.EMPLOYER_CONSENT,
      company: b.companyId ? (companyOf.get(b.companyId) ?? null) : null,
      source: b.source,
      connectedBy: nameOf(b.connectedBy),
      connectedAt: b.consentAt ?? b.updatedAt,
      how,
      liveJobs: liveBoard.get(b.id) ?? 0,
      lastSuccessAt: b.lastSuccessAt,
      lastErrorAt: b.lastErrorAt,
      lastError: b.lastError,
      nextRunAt: b.nextRunAt,
      url: connectorFor(b.source.kind).boardUrl?.(b.boardKey) ?? null,
    };
  });
  const feedRows = feeds.map((s) => {
    const config = feedConfig(s.config);
    return {
      kind: 'feed' as const,
      id: s.id,
      ats: labelOf(config.connectAts, s.displayName),
      value: config.url ?? config.sitemapUrls?.[0] ?? s.key,
      state: feedState(s),
      status: s.status as string,
      consented: true,
      company: config.connectedCompanyId
        ? (companyOf.get(config.connectedCompanyId) ?? null)
        : null,
      source: { id: s.id, key: s.key, displayName: s.displayName, kind: s.kind, status: s.status },
      connectedBy: nameOf(s.createdBy),
      connectedAt: s.createdAt,
      how:
        s.status === JobSourceStatus.TESTING
          ? 'Waits for a super-admin to activate it after its dry run'
          : 'Activated by a super-admin',
      liveJobs: liveFeed.get(s.id) ?? 0,
      lastSuccessAt: s.lastSuccessAt,
      lastErrorAt: s.lastErrorAt,
      lastError: s.lastError,
      nextRunAt: null,
      url: config.url ?? config.sitemapUrls?.[0] ?? null,
      pauseReason: s.pauseReason,
    };
  });
  const items = [...boardRows, ...feedRows].sort(
    (a, b) => new Date(b.connectedAt).getTime() - new Date(a.connectedAt).getTime()
  );
  const counts: Record<string, number> = {};
  for (const row of items) counts[row.state] = (counts[row.state] ?? 0) + 1;
  return { items, total: items.length, counts, capped: boards.length + feeds.length >= MAX_ROWS };
}

/** Who to tell: the person who connected it, or the company's owner. */
async function recipientOf(userId: string | null, companyId: string | null) {
  const select = { id: true, email: true, firstName: true } as const;
  const direct = userId ? await prisma.user.findUnique({ where: { id: userId }, select }) : null;
  if (direct) return direct;
  if (!companyId) return null;
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { user: { select } },
  });
  return company?.user ?? null;
}

async function tellEmployer(args: {
  userId: string | null;
  companyId: string | null;
  companyName: string;
  atsLabel: string;
  board: string;
  reason: string;
  closed: number;
}): Promise<void> {
  const user = await recipientOf(args.userId, args.companyId);
  if (!user) return;
  const [{ env }, { notificationService }, { atsDisconnectedByStaffEmail }] = await Promise.all([
    import('../../config/env'),
    import('../../services/notification.service'),
    import('../../templates/email/external-jobs'),
  ]);
  const connectionsUrl = `${env.FRONTEND_URL ?? 'https://hireadda.in'}/employer/ats-connections`;
  const tmpl = atsDisconnectedByStaffEmail({
    recipientName: user.firstName,
    companyName: args.companyName,
    atsLabel: args.atsLabel,
    board: args.board,
    reason: args.reason,
    closed: args.closed,
    connectionsUrl,
  });
  await notificationService.send({
    userId: user.id,
    title: `We disconnected your ${args.atsLabel} job board`,
    message: `${args.board}: ${args.reason}`,
    category: 'ats_connection',
    link: connectionsUrl,
    channels: ['in_app', 'email', 'fcm', 'web_push'],
    emailOptions: { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text },
  });
}

/**
 * Hire Adda disconnects an employer's board: it stops syncing and the jobs it
 * brought close, as when the employer disconnects. Its approvals stop
 * counting, so connecting it again needs proof or a new review. The employer
 * is told why.
 */
export async function staffDisconnectBoard(id: string, actorId: string, reason: string) {
  const board = await prisma.jobSourceBoard.findFirst({
    where: { id, connectedBy: { not: null } },
    select: {
      id: true,
      sourceId: true,
      boardKey: true,
      status: true,
      consentAt: true,
      companyId: true,
      connectedBy: true,
      company: { select: { companyName: true } },
      source: { select: { kind: true, displayName: true } },
    },
  });
  if (!board) throw new AppError('Connection not found', 404);
  if (board.status === JobBoardStatus.PAUSED && !board.consentAt) {
    throw new AppError('This connection is already disconnected', 409);
  }
  const closed = await closeConnectedBoard(
    board.id,
    actorId,
    `Disconnected by Hire Adda: ${reason}`
  );
  if (board.companyId) {
    await revokeApprovals({
      sourceId: board.sourceId,
      boardKey: board.boardKey,
      companyId: board.companyId,
      actorId,
      reason,
    });
  }
  await addEvent({
    boardId: board.id,
    type: 'NOTE',
    channel: 'CONSOLE',
    actorId,
    reason: `Disconnected by Hire Adda (Connect your ATS): ${reason}`,
  });
  void tellEmployer({
    userId: board.connectedBy,
    companyId: board.companyId,
    companyName: board.company?.companyName ?? 'your company',
    atsLabel: labelOf(
      CONNECT_OPTIONS.find((o) => o.kind === board.source.kind)?.ats,
      board.source.displayName
    ),
    board: board.boardKey,
    reason,
    closed,
  }).catch((err) =>
    logger.warn('ATS disconnect: employer notification failed', {
      boardId: board.id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { disconnected: true, closed };
}

/** Hire Adda disconnects an employer's feed: paused with the reason, its jobs closed, the employer told. */
export async function staffDisconnectFeed(id: string, actorId: string, reason: string) {
  const source = await prisma.jobSource.findFirst({
    where: { id, licenceRef: { startsWith: 'employer-connect:' } },
    select: { id: true, key: true, status: true, pauseReason: true, config: true, createdBy: true },
  });
  if (!source) throw new AppError('Connection not found', 404);
  if (feedState(source) === 'disconnected' || feedState(source) === 'removed') {
    throw new AppError('This connection is already disconnected', 409);
  }
  const closed = await closeConnectedFeed(source.id, actorId, {
    pauseReason: `Disconnected by Hire Adda: ${reason}`.slice(0, 500),
    note: `Disconnected by Hire Adda: ${reason}`,
  });
  const config = (source.config ?? {}) as {
    connectedCompanyId?: string;
    connectAts?: string;
    url?: string;
    sitemapUrls?: string[];
  };
  const company = config.connectedCompanyId
    ? await prisma.companyProfile.findUnique({
        where: { id: config.connectedCompanyId },
        select: { companyName: true },
      })
    : null;
  void tellEmployer({
    userId: source.createdBy,
    companyId: config.connectedCompanyId ?? null,
    companyName: company?.companyName ?? 'your company',
    atsLabel: labelOf(config.connectAts, 'ATS'),
    board: config.url ?? config.sitemapUrls?.[0] ?? source.key,
    reason,
    closed,
  }).catch((err) =>
    logger.warn('ATS disconnect: employer notification failed', {
      sourceId: source.id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { disconnected: true, closed };
}
