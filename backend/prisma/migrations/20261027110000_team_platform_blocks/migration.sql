-- Hire Adda's support team's holds on a company's team, marked as theirs
-- (telling them by who made them stops working once that admin's account
-- is deleted). Additive: old pods ignore the new column and table.

-- A suspension only the support team can lift
ALTER TABLE "EmployerTeamMember" ADD COLUMN     "suspendedByPlatform" BOOLEAN NOT NULL DEFAULT false;

-- Someone the support team removed and keeps off the company's team
CREATE TABLE "CompanyTeamPlatformBlock" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT,
    "emails" TEXT[],
    "reason" TEXT NOT NULL,
    "seatId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyTeamPlatformBlock_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CompanyTeamPlatformBlock_companyId_idx" ON "CompanyTeamPlatformBlock"("companyId");

CREATE INDEX "CompanyTeamPlatformBlock_userId_idx" ON "CompanyTeamPlatformBlock"("userId");

ALTER TABLE "CompanyTeamPlatformBlock" ADD CONSTRAINT "CompanyTeamPlatformBlock_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Suspensions the support team made before the column existed
UPDATE "EmployerTeamMember" m
SET "suspendedByPlatform" = true
FROM "User" u
WHERE u."id" = m."suspendedById"
  AND u."role" IN ('ADMIN', 'SUPER_ADMIN')
  AND m."status" = 'SUSPENDED';
