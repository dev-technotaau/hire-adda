import { z } from 'zod';
import { AtsConnectRequestStatus, ExternalJobState, type Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { connectorFor } from '../connectors/registry';
import { approveConnectRequest, declineConnectRequest } from '../connect-ownership';
import { listOrderBy } from '../../utils/list-sort';
import { countsBy, pageArgs, paged, tableSort } from './util';

/**
 * Connection requests (External Jobs → Boards → Connection requests):
 * "Connect your ATS" asks that weren't applied at once, because nothing
 * showed the board is the company's or it is listed under another company
 * (connect-ownership.ts). A reviewer approves (the connection is applied, or
 * refused while another company has the board) or declines with a reason the
 * employer is sent.
 */

export const connectRequestFilterSchema = z.object({
  status: z.nativeEnum(AtsConnectRequestStatus).optional(),
  /** One company's requests (its page in Companies) */
  companyId: z.string().uuid().optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const connectApproveSchema = z.object({
  note: z.string().trim().max(2000).optional(),
});

export const connectDeclineSchema = z.object({
  /** Sent to the employer */
  note: z.string().trim().min(3, 'Say why: the employer is sent it').max(2000),
});

export async function listConnectRequests(f: z.infer<typeof connectRequestFilterSchema>) {
  const p = pageArgs(f);
  // The company and search narrow the tab counts too; the status picks the tab.
  const scope: Prisma.AtsConnectRequestWhereInput = {
    ...(f.companyId ? { companyId: f.companyId } : {}),
    ...(f.q
      ? {
          OR: [
            { boardKey: { contains: f.q, mode: 'insensitive' } },
            { value: { contains: f.q, mode: 'insensitive' } },
            { company: { companyName: { contains: f.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const where: Prisma.AtsConnectRequestWhereInput = {
    ...scope,
    ...(f.status ? { status: f.status } : {}),
  };
  // A column picked in the table header, else waiting ones first (oldest first), then the rest newest first
  const orderBy = listOrderBy<Prisma.AtsConnectRequestOrderByWithRelationInput>(
    tableSort(f),
    {
      company: (o) => ({ company: { companyName: o } }),
      board: (o) => ({ boardKey: o }),
      status: (o) => ({ status: o }),
      createdAt: (o) => ({ createdAt: o }),
      decidedAt: (o) => ({ decidedAt: { sort: o, nulls: 'last' } }),
    },
    [{ status: 'asc' }, { createdAt: f.status === 'PENDING' ? 'asc' : 'desc' }],
    (o) => ({ id: o })
  );
  const [rows, total, byStatus] = await Promise.all([
    prisma.atsConnectRequest.findMany({
      where,
      orderBy,
      skip: p.skip,
      take: p.take,
      omit: { credentialsEnc: true, config: true },
      include: {
        company: {
          select: {
            id: true,
            companyName: true,
            slug: true,
            primaryDomain: true,
            website: true,
            isVerified: true,
          },
        },
        source: { select: { id: true, key: true, displayName: true, kind: true } },
      },
    }),
    prisma.atsConnectRequest.count({ where }),
    prisma.atsConnectRequest.groupBy({
      by: ['status'],
      where: scope,
      _count: { _all: true },
      orderBy: { status: 'asc' },
    }),
  ]);

  // The board each request names, when it exists, and who asked.
  const boards = rows.length
    ? await prisma.jobSourceBoard.findMany({
        where: { OR: rows.map((r) => ({ sourceId: r.sourceId, boardKey: r.boardKey })) },
        select: {
          id: true,
          sourceId: true,
          boardKey: true,
          status: true,
          careersUrl: true,
          discoveredVia: true,
          lastIndiaCount: true,
          company: {
            select: { id: true, companyName: true, slug: true, claimStatus: true, userId: true },
          },
          _count: { select: { links: { where: { state: ExternalJobState.ACTIVE } } } },
        },
      })
    : [];
  const boardOf = new Map(boards.map((b) => [`${b.sourceId}|${b.boardKey}`, b]));
  const people = await prisma.user.findMany({
    where: {
      id: {
        in: [
          ...new Set(rows.flatMap((r) => [r.requestedBy, r.decidedBy]).filter(Boolean) as string[]),
        ],
      },
    },
    select: { id: true, email: true, firstName: true, lastName: true, isEmailVerified: true },
  });
  const personOf = new Map(people.map((u) => [u.id, u]));
  const name = (id: string | null) => {
    if (!id) return null;
    if (id === 'system') return 'Website check';
    const u = personOf.get(id);
    return u ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email : null;
  };

  const items = rows.map((r) => {
    const board = boardOf.get(`${r.sourceId}|${r.boardKey}`) ?? null;
    const requester = personOf.get(r.requestedBy);
    return {
      ...r,
      requester: requester
        ? {
            id: requester.id,
            email: requester.email,
            name: name(requester.id),
            isEmailVerified: requester.isEmailVerified,
          }
        : null,
      decidedByName: name(r.decidedBy),
      boardUrl: connectorFor(r.source.kind).boardUrl?.(r.boardKey) ?? null,
      board: board
        ? {
            id: board.id,
            status: board.status,
            careersUrl: board.careersUrl,
            discoveredVia: board.discoveredVia,
            lastIndiaCount: board.lastIndiaCount,
            liveJobs: board._count.links,
            company: board.company
              ? {
                  id: board.company.id,
                  companyName: board.company.companyName,
                  slug: board.company.slug,
                  claimStatus: board.company.claimStatus,
                  unclaimed: board.company.userId === null,
                }
              : null,
          }
        : null,
    };
  });
  return { ...paged(items, total, p), statusCounts: countsBy(byStatus, 'status') };
}

export function approveRequest(
  id: string,
  input: z.infer<typeof connectApproveSchema>,
  actorId: string
) {
  return approveConnectRequest(id, actorId, input.note ?? null);
}

export function declineRequest(
  id: string,
  input: z.infer<typeof connectDeclineSchema>,
  actorId: string
) {
  return declineConnectRequest(id, actorId, input.note);
}
