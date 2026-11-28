import type { Request, Response, NextFunction } from 'express';
import type { Prisma } from '@prisma/client';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { loadEmployerContext } from '../middleware/team-permission';
import type { EmployerContext } from '../services/employer-context.service';
import type {
  CreateListInput,
  UpdateListInput,
  AddCandidatesToListInput,
} from '../schemas/candidate-list.schema';

/**
 * Candidate lists are the company's: everyone on its team who may search
 * the CV database (the router requires `candidates.search`) sees and adds
 * to them, with who added each candidate (`addedByUserId`). The person who
 * made a list, the owner and those who manage the team may rename or delete
 * it. An employer outside any company keeps their own lists.
 *
 * Contacts follow the CV database's paywall: a list shows a candidate's
 * email only once the company unlocked them (or they applied to its jobs).
 */

interface ListScope {
  ctx: EmployerContext | null;
  where: Prisma.CandidateListWhereInput;
  companyId: string | null;
}

/** The lists this person works with: their company's, plus any they made before joining one. */
async function listScope(req: Request): Promise<ListScope> {
  const userId = req.user!.id;
  const ctx = await loadEmployerContext(req);
  if (!ctx) return { ctx, where: { employerId: userId, companyId: null }, companyId: null };
  return {
    ctx,
    where: { OR: [{ companyId: ctx.companyId }, { employerId: userId, companyId: null }] },
    companyId: ctx.companyId,
  };
}

async function findList(req: Request, listId: string) {
  const scope = await listScope(req);
  const list = await prisma.candidateList.findFirst({
    where: { AND: [{ id: listId }, scope.where] },
  });
  if (!list) throw new AppError('List not found', 404, 'LIST_NOT_FOUND');
  return { list, scope };
}

/** Renaming, recolouring, making default or deleting: the list's maker, the owner, or team managers. */
function assertCanChangeList(
  req: Request,
  list: { employerId: string; companyId: string | null },
  ctx: EmployerContext | null
): void {
  if (list.employerId === req.user!.id || !list.companyId || !ctx) return;
  if (ctx.isOwner || ctx.permissions.includes('team.manage')) return;
  throw new AppError(
    'Only the person who made this list, the owner or someone who manages the team can change or delete it.',
    403,
    'TEAM_PERMISSION_DENIED'
  );
}

const CREATOR_SELECT = { select: { id: true, firstName: true, lastName: true } } as const;

/**
 * Create a new candidate list
 */
export const createList = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const data: CreateListInput = req.body;
    const scope = await listScope(req);

    const list = await prisma.candidateList.create({
      data: {
        ...data,
        employerId: req.user.id,
        companyId: scope.companyId,
      },
      include: {
        employer: CREATOR_SELECT,
        _count: {
          select: { members: true },
        },
      },
    });

    res.status(201).json({ status: 'success', data: list });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all lists for the employer's company
 */
export const getLists = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const scope = await listScope(req);

    const lists = await prisma.candidateList.findMany({
      where: scope.where,
      include: {
        employer: CREATOR_SELECT,
        _count: {
          select: { members: true },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });

    res.json({
      status: 'success',
      data: lists.map((l) => ({
        ...l,
        canChange:
          l.employerId === req.user!.id ||
          !l.companyId ||
          !scope.ctx ||
          scope.ctx.isOwner ||
          scope.ctx.permissions.includes('team.manage'),
      })),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get a single list with members
 */
export const getList = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const listId = req.params.listId as string;
    const page = Number(req.query.page) || 1;
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const { scope } = await findList(req, listId);

    const list = await prisma.candidateList.findFirst({
      where: { AND: [{ id: listId }, scope.where] },
      include: {
        employer: CREATOR_SELECT,
        members: {
          take: limit,
          skip: (page - 1) * limit,
          orderBy: { addedAt: 'desc' },
          include: {
            candidate: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatar: true,
                candidateProfile: {
                  select: {
                    headline: true,
                    currentRole: true,
                    currentCompany: true,
                    currentLocation: true,
                    experienceYears: true,
                    skills: true,
                    expectedSalaryMin: true,
                    expectedSalaryMax: true,
                    salaryCurrency: true,
                    noticePeriod: true,
                  },
                },
              },
            },
            addedBy: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
        _count: {
          select: { members: true },
        },
      },
    });

    if (!list) {
      throw new AppError('List not found', 404, 'LIST_NOT_FOUND');
    }

    // Only candidates the company may still open (candidate-visibility.ts):
    // one who closed their account, was suspended or now hides from the
    // company drops off, unless they applied to one of its jobs
    const { openRowsOnly } = await import('../services/candidate-visibility');
    const shownMembers = await openRowsOnly(req.user.id, list.members, (m) => m.candidateId);

    // The CV database's paywall: emails only for candidates the company unlocked
    let visible = new Set<string>();
    let allVisible = false;
    try {
      const { getContactVisibilitySet } = await import('../services/cv-unlock.service');
      const res = await getContactVisibilitySet(
        req.user.id,
        shownMembers.map((m) => m.candidateId)
      );
      visible = res.visible;
      allVisible = res.all;
    } catch {
      /* fail closed: no emails */
    }
    // Anonymous candidates the employer may not see: the stand-in
    // (anonymous-profile.service.ts; STAGE-FEATURES §9.4)
    const { hiddenCandidates, maskIdentity } =
      await import('../services/anonymous-profile.service');
    const hidden = await hiddenCandidates(
      req.user.id,
      shownMembers.map((m) => m.candidateId)
    );
    const members = shownMembers.map((m) => {
      const unlocked = allVisible || visible.has(m.candidateId);
      const h = hidden.get(m.candidateId);
      if (h && m.candidate) {
        const profile = m.candidate.candidateProfile as Record<string, unknown> | null;
        return {
          ...m,
          contactUnlocked: false,
          connect: h.connect,
          anonymous: { label: h.label },
          candidate: {
            ...maskIdentity(m.candidate as unknown as Record<string, unknown>, h.label),
            candidateProfile: profile ? maskIdentity(profile, h.label) : profile,
          } as unknown as typeof m.candidate,
        };
      }
      return {
        ...m,
        contactUnlocked: unlocked,
        candidate: m.candidate
          ? { ...m.candidate, email: unlocked ? m.candidate.email : null }
          : m.candidate,
      };
    });

    const totalMembers = list._count.members;
    const totalPages = Math.ceil(totalMembers / limit);

    res.json({
      status: 'success',
      data: {
        ...list,
        members,
        canChange:
          list.employerId === req.user.id ||
          !list.companyId ||
          !scope.ctx ||
          scope.ctx.isOwner ||
          scope.ctx.permissions.includes('team.manage'),
        pagination: {
          page,
          limit,
          total: totalMembers,
          totalPages,
          hasMore: page < totalPages,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update a list
 */
export const updateList = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const listId = req.params.listId as string;
    const data: UpdateListInput = req.body;

    const { list, scope } = await findList(req, listId);
    assertCanChangeList(req, list, scope.ctx);

    const updated = await prisma.$transaction(async (tx) => {
      // One default list in the company (or for the person outside one)
      if (data.isDefault === true) {
        await tx.candidateList.updateMany({
          where: { AND: [scope.where, { id: { not: listId } }, { isDefault: true }] },
          data: { isDefault: false },
        });
      }
      return tx.candidateList.update({
        where: { id: listId },
        data,
        include: {
          employer: CREATOR_SELECT,
          _count: {
            select: { members: true },
          },
        },
      });
    });

    res.json({ status: 'success', data: updated });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete a list
 */
export const deleteList = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const listId = req.params.listId as string;

    const { list, scope } = await findList(req, listId);
    assertCanChangeList(req, list, scope.ctx);

    if (list.isDefault) {
      throw new AppError('Cannot delete default list', 400, 'CANNOT_DELETE_DEFAULT');
    }

    await prisma.candidateList.delete({
      where: { id: listId },
    });

    res.json({ status: 'success', message: 'List deleted successfully' });
  } catch (error) {
    next(error);
  }
};

/**
 * Add candidates to a list
 */
export const addCandidatesToList = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const listId = req.params.listId as string;
    const { candidateIds, notes }: AddCandidatesToListInput = req.body;

    await findList(req, listId);

    // Only candidates' accounts go on a list, and only ones the company may
    // open (candidate-visibility.ts: not kept away from it, unless they
    // applied to one of its jobs) and keep (an employer plan, or its own
    // applicants)
    const { openRowsOnly, collectableCandidateIds, COLLECT_PLAN_MESSAGE } =
      await import('../services/candidate-visibility');
    const openable = await openRowsOnly(
      req.user.id,
      await prisma.user.findMany({
        where: { id: { in: candidateIds }, role: Role.CANDIDATE },
        select: { id: true },
      }),
      (c) => c.id
    );
    if (openable.length === 0) {
      throw new AppError('None of these are candidates.', 400, 'NOT_CANDIDATES');
    }
    const keepable = await collectableCandidateIds(
      req.user.id,
      openable.map((c) => c.id)
    );
    const candidates = openable.filter((c) => keepable.has(c.id));
    if (candidates.length === 0) {
      throw new AppError(COLLECT_PLAN_MESSAGE, 402, 'PLAN_REQUIRED');
    }

    // Add candidates (skipDuplicates handles already-added candidates)
    await prisma.candidateListMember.createMany({
      data: candidates.map(({ id: candidateId }) => ({
        listId,
        candidateId,
        addedByUserId: req.user!.id,
        notes,
      })),
      skipDuplicates: true,
    });
    await prisma.candidateList.update({ where: { id: listId }, data: { updatedAt: new Date() } });

    // Get updated count
    const count = await prisma.candidateListMember.count({
      where: { listId },
    });

    res.json({
      status: 'success',
      message: `${candidates.length} candidate(s) added to list`,
      data: { totalMembers: count, skipped: candidateIds.length - candidates.length },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove a candidate from a list
 */
export const removeCandidateFromList = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const listId = req.params.listId as string;
    const candidateId = req.params.candidateId as string;

    await findList(req, listId);

    const member = await prisma.candidateListMember.findFirst({
      where: {
        listId,
        candidateId,
      },
    });

    if (!member) {
      throw new AppError('Candidate not in this list', 404, 'MEMBER_NOT_FOUND');
    }

    await prisma.candidateListMember.delete({
      where: { id: member.id },
    });

    res.json({ status: 'success', message: 'Candidate removed from list' });
  } catch (error) {
    next(error);
  }
};

/**
 * Update member notes
 */
export const updateMemberNotes = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const listId = req.params.listId as string;
    const candidateId = req.params.candidateId as string;
    const { notes } = req.body;

    await findList(req, listId);

    const member = await prisma.candidateListMember.findFirst({
      where: {
        listId,
        candidateId,
      },
    });

    if (!member) {
      throw new AppError('Candidate not in this list', 404, 'MEMBER_NOT_FOUND');
    }

    const updated = await prisma.candidateListMember.update({
      where: { id: member.id },
      data: { notes },
    });

    res.json({ status: 'success', data: updated });
  } catch (error) {
    next(error);
  }
};
