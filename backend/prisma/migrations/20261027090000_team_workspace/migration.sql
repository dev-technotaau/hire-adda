-- Team workspace (services/team.service.ts, config/team-permissions.ts):
-- more team roles, per-seat permission grants and revokes, invitation
-- tracking (hashed links, resends, answers), suspensions, blocked
-- requesters, the team activity log, and who posted each job. Additive:
-- new enum values, tables and nullable or defaulted columns only. The new
-- enum values are not used in this migration, so ADD VALUE is safe inside
-- its transaction (PostgreSQL 12+).

-- CreateEnum
CREATE TYPE "TeamSeatSource" AS ENUM ('INVITE', 'JOIN_REQUEST', 'OWNERSHIP_TRANSFER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TeamRole" ADD VALUE 'HIRING_MANAGER';
ALTER TYPE "TeamRole" ADD VALUE 'BILLING_MANAGER';
ALTER TYPE "TeamRole" ADD VALUE 'VIEWER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TeamMemberStatus" ADD VALUE 'SUSPENDED';
ALTER TYPE "TeamMemberStatus" ADD VALUE 'DECLINED';

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN     "createdById" TEXT;

-- AlterTable
ALTER TABLE "EmployerTeamMember" ADD COLUMN     "declineReason" TEXT,
ADD COLUMN     "inviteMessage" TEXT,
ADD COLUMN     "inviteTokenHash" TEXT,
ADD COLUMN     "lastActiveAt" TIMESTAMP(3),
ADD COLUMN     "lastSentAt" TIMESTAMP(3),
ADD COLUMN     "notificationPreferences" JSONB,
ADD COLUMN     "permissionGrants" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "permissionRevokes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "removeReason" TEXT,
ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "revokedById" TEXT,
ADD COLUMN     "sendCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "source" "TeamSeatSource",
ADD COLUMN     "suspendReason" TEXT,
ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "suspendedById" TEXT,
ADD COLUMN     "title" TEXT;

-- AlterTable
ALTER TABLE "CompanyJoinRequest" ADD COLUMN     "title" TEXT;

-- CreateTable
CREATE TABLE "CompanyTeamBlock" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyTeamBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamActivity" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "seatId" TEXT,
    "targetUserId" TEXT,
    "targetEmail" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompanyTeamBlock_companyId_idx" ON "CompanyTeamBlock"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyTeamBlock_companyId_email_key" ON "CompanyTeamBlock"("companyId", "email");

-- CreateIndex
CREATE INDEX "TeamActivity_companyId_createdAt_idx" ON "TeamActivity"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "TeamActivity_seatId_idx" ON "TeamActivity"("seatId");

-- CreateIndex
CREATE INDEX "JobPost_createdById_idx" ON "JobPost"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "EmployerTeamMember_inviteTokenHash_key" ON "EmployerTeamMember"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "EmployerTeamMember_companyId_status_idx" ON "EmployerTeamMember"("companyId", "status");

-- CreateIndex
CREATE INDEX "EmployerTeamMember_userId_status_idx" ON "EmployerTeamMember"("userId", "status");

-- AddForeignKey
ALTER TABLE "JobPost" ADD CONSTRAINT "JobPost_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyTeamBlock" ADD CONSTRAINT "CompanyTeamBlock_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamActivity" ADD CONSTRAINT "TeamActivity_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamActivity" ADD CONSTRAINT "TeamActivity_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Invitation links are kept hashed from now on: hash the ones already sent
-- (a link still works, its token is checked against the hash) and drop the
-- plain copy.
UPDATE "EmployerTeamMember"
SET "inviteTokenHash" = encode(sha256(convert_to("inviteToken", 'UTF8')), 'hex'),
    "inviteToken" = NULL
WHERE "inviteToken" IS NOT NULL AND "inviteTokenHash" IS NULL;

-- Jobs from before teams were posted by their company's owner.
UPDATE "JobPost" j
SET "createdById" = c."userId"
FROM "CompanyProfile" c
WHERE j."companyId" = c."id"
  AND j."createdById" IS NULL
  AND j."origin" = 'NATIVE'
  AND c."userId" IS NOT NULL;
