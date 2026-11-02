import { ExternalJobState } from '@prisma/client';
import { prisma } from '../../config/prisma';

/**
 * Where an employer's notice points, and whether there's anything to point at yet.
 * Runs attach a company to each job record, not to the board, so a board learns its
 * company from its records. Before this no board ever had one (2 Nov 2026), so all 508
 * notices linked to a search for the employer's name, and a one-click opt-out couldn't
 * hide the company page the notice promises to remove.
 */

/** Boards given their company per sweep. */
const BOARDS_LINKED_AT_ONCE = 500;

interface BoardRef {
  id: string;
  companyId: string | null;
  /** A staffing firm or job platform: its jobs belong to other employers */
  postsForOthers: boolean;
}

/**
 * The company a board's jobs are listed under: the one set on the board, or the one
 * most of its records belong to, which is then saved on the board. A board that posts
 * for other employers has none, because opting it out must not hide a client's page.
 */
export async function linkBoardCompany(board: BoardRef): Promise<string | null> {
  if (board.companyId) return board.companyId;
  if (board.postsForOthers) return null;
  const [top] = await prisma.externalJobLink.groupBy({
    by: ['companyId'],
    where: { boardId: board.id, companyId: { not: null } },
    _count: { companyId: true },
    orderBy: { _count: { companyId: 'desc' } },
    take: 1,
  });
  if (!top?.companyId) return null;
  // A company set by a person meanwhile stays.
  await prisma.jobSourceBoard.updateMany({
    where: { id: board.id, companyId: null },
    data: { companyId: top.companyId },
  });
  return top.companyId;
}

/** Boards with job records and no company yet are given theirs. */
export async function linkBoardsToCompanies(): Promise<number> {
  const boards = await prisma.jobSourceBoard.findMany({
    where: {
      companyId: null,
      postsForOthers: false,
      links: { some: { companyId: { not: null } } },
    },
    select: { id: true, companyId: true, postsForOthers: true },
    take: BOARDS_LINKED_AT_ONCE,
  });
  let linked = 0;
  for (const board of boards) {
    if (await linkBoardCompany(board)) linked++;
  }
  return linked;
}

/** The Jobs tab of the board's company page, when the page is public. */
export async function companyJobsPath(board: BoardRef): Promise<string | null> {
  const companyId = await linkBoardCompany(board);
  if (!companyId) return null;
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { slug: true, publicSearchable: true },
  });
  return company?.slug && company.publicSearchable ? `/companies/${company.slug}?tab=jobs` : null;
}

/** Whether anything of the board's is live on the site. */
export async function boardHasLiveJob(boardId: string): Promise<boolean> {
  const live = await prisma.externalJobLink.findFirst({
    where: { boardId, state: ExternalJobState.ACTIVE, jobPostId: { not: null } },
    select: { id: true },
  });
  return Boolean(live);
}
