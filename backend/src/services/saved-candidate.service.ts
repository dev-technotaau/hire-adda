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

    const sanitized = kept.map((s) => {
      const unlocked = allVisible || visibleSet.has(s.candidateId);
      // What a card shows, not the whole profile (9 Nov 2026)
      const profile = s.candidate?.candidateProfile
        ? toCandidateCard({
            ...s.candidate.candidateProfile,
            ...(unlocked ? {} : { phone: null, alternatePhone: null, alternateEmail: null }),
          })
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

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      savedCandidates: sanitized,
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
