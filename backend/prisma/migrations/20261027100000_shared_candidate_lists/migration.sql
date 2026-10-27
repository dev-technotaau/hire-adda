-- Candidate lists belong to the company whose team made them (shared by its
-- team); a list made outside a company keeps companyId NULL. Additive.

-- AlterTable
ALTER TABLE "CandidateList" ADD COLUMN     "companyId" TEXT;

-- CreateIndex
CREATE INDEX "CandidateList_companyId_idx" ON "CandidateList"("companyId");

-- AddForeignKey
ALTER TABLE "CandidateList" ADD CONSTRAINT "CandidateList_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing lists go to the company their creator works in: the one they own,
UPDATE "CandidateList" l
SET "companyId" = c."id"
FROM "CompanyProfile" c
WHERE c."userId" = l."employerId" AND l."companyId" IS NULL;

-- or the one whose team they're on
UPDATE "CandidateList" l
SET "companyId" = m."companyId"
FROM "EmployerTeamMember" m
WHERE m."userId" = l."employerId" AND m."status" = 'ACTIVE' AND l."companyId" IS NULL;
