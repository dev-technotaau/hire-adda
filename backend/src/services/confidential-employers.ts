import { TeamMemberStatus } from '@prisma/client';
import { prisma } from '../config/prisma';

/**
 * The companies behind the confidential jobs a candidate applied to or was
 * shortlisted for (22 Dec 2026). Naming one of them as having looked at the
 * candidate's profile, a day after they applied, would say whose job it was:
 * profile views leave these names out (profile-view.service.ts and the weekly
 * profile-views digest). By name only: the view still counts.
 */
export async function confidentialEmployersOf(candidateUserId: string): Promise<Set<string>> {
  const rows = await prisma.jobPost.findMany({
    where: {
      isConfidential: true,
      applications: { some: { candidate: { userId: candidateUserId } } },
    },
    select: { companyId: true },
    distinct: ['companyId'],
  });
  return new Set(rows.map((r) => r.companyId).filter((id): id is string => Boolean(id)));
}

/**
 * Of these users, the ones who work for one of `companyIds`: its owner, or a
 * member of its team whose seat is or was theirs (someone who left was there
 * when they looked).
 */
export async function peopleOfCompanies(
  userIds: string[],
  companyIds: ReadonlySet<string>
): Promise<Set<string>> {
  if (userIds.length === 0 || companyIds.size === 0) return new Set();
  const [owners, seats] = await Promise.all([
    prisma.companyProfile.findMany({
      where: { id: { in: [...companyIds] }, userId: { in: userIds } },
      select: { userId: true },
    }),
    prisma.employerTeamMember.findMany({
      where: {
        companyId: { in: [...companyIds] },
        userId: { in: userIds },
        status: { not: TeamMemberStatus.PENDING },
      },
      select: { userId: true },
    }),
  ]);
  return new Set([...owners, ...seats].map((r) => r.userId).filter((id): id is string => !!id));
}
