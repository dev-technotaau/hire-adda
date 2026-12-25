import { prisma } from '../config/prisma';

/**
 * What a team member made for a company someone else owns stays with that
 * company: contacts unlocked with its credits, shared candidate lists,
 * webhooks and connect requests. Each row names who made it and would go with
 * their account (the company would pay for the same contacts again), so it
 * names the company's owner from now on. An owner's own rows go with the
 * company. Safe to run again.
 *
 * Assisted Hiring requests are moved the same way by
 * assisted-hiring.service.ts prepareAccountDeletion.
 */
export async function handOverToCompanies(userId: string): Promise<void> {
  await prisma.$transaction([
    // Credits used on the company's plan: a CV unlock is only known by this row
    prisma.$executeRaw`
      UPDATE "ResourceLedger" AS l SET "userId" = e."userId", "ipAddress" = NULL, "userAgent" = NULL
      FROM "EntitlementResource" AS r, "Entitlement" AS e
      WHERE r."id" = l."entitlementResourceId" AND e."id" = r."entitlementId"
        AND l."userId" = ${userId} AND e."userId" <> ${userId}`,
    // Not as the owner's default list: they have their own
    prisma.$executeRaw`
      UPDATE "CandidateList" AS l SET "employerId" = c."userId", "isDefault" = FALSE
      FROM "CompanyProfile" AS c
      WHERE c."id" = l."companyId" AND l."employerId" = ${userId}
        AND c."userId" IS NOT NULL AND c."userId" <> ${userId}`,
    // After the lists themselves: people they added to anyone's list
    prisma.$executeRaw`
      UPDATE "CandidateListMember" AS m SET "addedByUserId" = l."employerId"
      FROM "CandidateList" AS l
      WHERE l."id" = m."listId" AND m."addedByUserId" = ${userId}
        AND l."employerId" <> ${userId}`,
    prisma.$executeRaw`
      UPDATE "WebhookEndpoint" AS w SET "userId" = c."userId"
      FROM "CompanyProfile" AS c
      WHERE c."id" = w."companyId" AND w."userId" = ${userId}
        AND c."userId" IS NOT NULL AND c."userId" <> ${userId}`,
    prisma.$executeRaw`
      UPDATE "CandidateConnectRequest" AS q SET "requestedById" = c."userId"
      FROM "CompanyProfile" AS c
      WHERE c."id" = q."companyId" AND q."requestedById" = ${userId}
        AND c."userId" IS NOT NULL AND c."userId" <> ${userId}`,
    // A seat names who sent its invitation, and refuses that account's
    // deletion: the owner, or the member themselves where the company has none
    prisma.$executeRaw`
      UPDATE "EmployerTeamMember" AS m SET "invitedById" = COALESCE(c."userId", m."userId")
      FROM "CompanyProfile" AS c
      WHERE c."id" = m."companyId" AND m."invitedById" = ${userId}
        AND COALESCE(c."userId", m."userId") <> ${userId}`,
    // Left: their own seat, or an invitation nobody took, where there is no owner
    prisma.employerTeamMember.deleteMany({ where: { invitedById: userId } }),
  ]);
}
