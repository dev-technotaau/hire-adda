import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { PAGINATION } from '@/constants';

class SavedCandidateService {
  /**
   * Toggle save/unsave a candidate for an employer.
   * If already saved, removes the bookmark. If not saved, creates one.
   */
  async toggleSaveCandidate(employerId: string, candidateUserId: string, notes?: string) {
    const existing = await prisma.savedCandidate.findUnique({
      where: {
        employerId_candidateId: {
          employerId,
          candidateId: candidateUserId,
        },
      },
    });

    if (existing) {
      await prisma.savedCandidate.delete({
        where: { id: existing.id },
      });
      return { saved: false };
    }

    // Verify the candidate user exists
    const candidateUser = await prisma.user.findUnique({
      where: { id: candidateUserId },
      select: { id: true, role: true },
    });

    if (!candidateUser || candidateUser.role !== 'CANDIDATE') {
      throw new AppError('Candidate not found', 404);
    }

    // Only a candidate the employer may open and keep (candidate-visibility.ts,
    // 9 Nov 2026): not one kept away from it, and with an employer plan, or
    // their own applicant. Removing a saved candidate is always allowed.
    const { assertCandidateOpenTo, collectableCandidateIds, COLLECT_PLAN_MESSAGE } =
      await import('./candidate-visibility');
    await assertCandidateOpenTo(employerId, candidateUserId);
    if (!(await collectableCandidateIds(employerId, [candidateUserId])).has(candidateUserId)) {
      throw new AppError(COLLECT_PLAN_MESSAGE, 402, 'PLAN_REQUIRED');
    }

    await prisma.savedCandidate.create({
      data: {
        employerId,
        candidateId: candidateUserId,
        notes,
      },
    });

    return { saved: true };
  }

  /**
   * Save many candidates at once (Find Candidates' bulk bar). Only ever saves:
   * one already saved stays saved, where toggling it would have removed it.
   * The same checks as saving one: a candidate, open to this employer, and
   * one it may keep (candidate-visibility.ts); the rest are skipped. With no
   * plan and none of them its applicants, the plan refusal, as for one.
   */
  async saveCandidates(employerId: string, candidateUserIds: string[]) {
    const unique = [...new Set(candidateUserIds)];
    const { candidatesOpenTo, collectableCandidateIds, COLLECT_PLAN_MESSAGE } =
      await import('./candidate-visibility');
    const [users, open, collectable] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: unique }, role: 'CANDIDATE' },
        select: { id: true },
      }),
      candidatesOpenTo(employerId, unique),
      collectableCandidateIds(employerId, unique),
    ]);
    const openIds = users.map((u) => u.id).filter((id) => open.has(id));
    const keep = openIds.filter((id) => collectable.has(id));
    if (openIds.length > 0 && keep.length === 0) {
      throw new AppError(COLLECT_PLAN_MESSAGE, 402, 'PLAN_REQUIRED');
    }
    const { count } =
      keep.length > 0
        ? await prisma.savedCandidate.createMany({
            data: keep.map((candidateId) => ({ employerId, candidateId })),
            skipDuplicates: true,
          })
        : { count: 0 };
    return {
      saved: count,
      alreadySaved: keep.length - count,
      skipped: unique.length - keep.length,
    };
  }

  /**
   * Remove many saved candidates at once (the saved list's bulk bar). Only
   * ever removes: one already gone from the list (removed in another tab, say)
   * is skipped, where toggling it would have saved it again.
   */
  async removeSavedCandidates(employerId: string, candidateUserIds: string[]) {
    const { count } = await prisma.savedCandidate.deleteMany({
      where: { employerId, candidateId: { in: candidateUserIds } },
    });
    return { removed: count };
  }

  /**
   * Get paginated list of saved/bookmarked candidates for an employer.
   */
  async getSavedCandidates(
    employerId: string,
    page: number = 1,
    limit: number = PAGINATION.DEFAULT_LIMIT
  ) {
    const skip = (page - 1) * limit;

    const [savedCandidates, total] = await prisma.$transaction([
      prisma.savedCandidate.findMany({
        where: { employerId },
        include: {
          candidate: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
              isEmailVerified: true,
              isMobileVerified: true,
              isWhatsappVerified: true,
              mobileNumber: true,
              whatsappNumber: true,
              lastActiveAt: true,
              candidateProfile: true,
            },
          },
        },
        orderBy: { savedAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.savedCandidate.count({ where: { employerId } }),
    ]);

    // Only candidates the employer may still open (candidate-visibility.ts):
    // one who closed their account, was suspended or now hides from the
    // company drops off the list, unless they applied to one of its jobs
    const { openRowsOnly, toCandidateCard } = await import('./candidate-visibility');
    const kept = await openRowsOnly(employerId, savedCandidates, (s) => s.candidateId);

    // Contact paywall — same rule as search/detail. Saving a candidate is
    // free, so the saved list must not hand out contacts (or raw resume
    // URLs) the employer hasn't paid to unlock.
    let visibleSet = new Set<string>();
    let allVisible = false;
    try {
      const { getContactVisibilitySet } = await import('./cv-unlock.service');
      const res = await getContactVisibilitySet(
        employerId,
        kept.map((s) => s.candidateId)
      );
      visibleSet = res.visible;
      allVisible = res.all;
    } catch {
      /* fail closed — strip everything */
    }

    // The resume a card's button opens: the one they sent this company, else
    // their profile's (sent-resume.ts)
    const { withResumeSentAt } = await import('./sent-resume');
    const cards = new Map(
      (
        await withResumeSentAt(
          employerId,
          kept
            .filter((s) => s.candidate?.candidateProfile)
            .map((s) => {
              const unlocked = allVisible || visibleSet.has(s.candidateId);
              // What a card shows, not the whole profile (9 Nov 2026)
              return toCandidateCard({
                ...s.candidate.candidateProfile,
                ...(unlocked ? {} : { phone: null, alternatePhone: null, alternateEmail: null }),
              });
            })
        )
      ).map((card) => [card.userId as string, card])
    );
    const sanitized = kept.map((s) => {
      const unlocked = allVisible || visibleSet.has(s.candidateId);
      const profile = s.candidate?.candidateProfile
        ? cards.get(s.candidateId)
        : s.candidate?.candidateProfile;
      return {
        ...s,
        candidate: s.candidate
          ? {
              ...s.candidate,
              ...(unlocked ? {} : { email: null, mobileNumber: null, whatsappNumber: null }),
              candidateProfile: profile,
            }
          : s.candidate,
        contactUnlocked: unlocked,
      };
    });

    // Anonymous candidates saved after they turned it on: the stand-in on the
    // candidate and their card (anonymous-profile.service.ts). Saved before:
    // seen as before.
    const { hiddenCandidates, maskIdentity } = await import('./anonymous-profile.service');
    const hidden = await hiddenCandidates(
      employerId,
      sanitized.map((s) => s.candidateId)
    );
    const shownRows = hidden.size
      ? sanitized.map((s) => {
          const h = hidden.get(s.candidateId);
          if (!h || !s.candidate) return s;
          const profile = s.candidate.candidateProfile as
            | Record<string, unknown>
            | null
            | undefined;
          return {
            ...s,
            contactUnlocked: false,
            connect: h.connect,
            anonymous: { label: h.label },
            candidate: {
              ...maskIdentity(s.candidate as unknown as Record<string, unknown>, h.label),
              candidateProfile: profile ? maskIdentity(profile, h.label) : profile,
            } as unknown as typeof s.candidate,
          };
        })
      : sanitized;

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      savedCandidates: shownRows,
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * Update notes on a saved candidate bookmark.
   */
  async updateNotes(employerId: string, candidateUserId: string, notes: string) {
    const existing = await prisma.savedCandidate.findUnique({
      where: {
        employerId_candidateId: {
          employerId,
          candidateId: candidateUserId,
        },
      },
    });

    if (!existing) {
      throw new AppError('Saved candidate not found', 404);
    }

    const updated = await prisma.savedCandidate.update({
      where: { id: existing.id },
      data: { notes },
    });

    return updated;
  }
}

export const savedCandidateService = new SavedCandidateService();
