-- Who went to apply on an employer's site through us (9 Nov 2026,
-- ingest/apply-leads.ts): a guest's details from the apply form, a signed-in
-- candidate's from their account. Additive: one new table.

-- CreateTable
CREATE TABLE "ExternalApplyLead" (
    "id" TEXT NOT NULL,
    "jobPostId" TEXT NOT NULL,
    "userId" TEXT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "location" TEXT,
    "surface" TEXT,
    "clicks" INTEGER NOT NULL DEFAULT 1,
    "ipHash" TEXT,
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalApplyLead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExternalApplyLead_lastAt_idx" ON "ExternalApplyLead"("lastAt");

-- CreateIndex
CREATE INDEX "ExternalApplyLead_kind_lastAt_idx" ON "ExternalApplyLead"("kind", "lastAt");

-- CreateIndex
CREATE INDEX "ExternalApplyLead_userId_idx" ON "ExternalApplyLead"("userId");

-- CreateIndex
CREATE INDEX "ExternalApplyLead_email_idx" ON "ExternalApplyLead"("email");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalApplyLead_jobPostId_email_key" ON "ExternalApplyLead"("jobPostId", "email");

-- AddForeignKey
ALTER TABLE "ExternalApplyLead" ADD CONSTRAINT "ExternalApplyLead_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalApplyLead" ADD CONSTRAINT "ExternalApplyLead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


