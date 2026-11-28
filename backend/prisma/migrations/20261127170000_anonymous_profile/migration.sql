-- Anonymous profile (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md
-- EP4 and §9.4): a candidate on Candidate Premium can be anonymous to
-- employers until they accept an employer's request to connect. Staff are
-- never affected. Additive; every statement can run again. Nobody is
-- anonymous until they turn it on.

ALTER TABLE "CandidateProfile" ADD COLUMN IF NOT EXISTS "anonymousToEmployers" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CandidateProfile" ADD COLUMN IF NOT EXISTS "anonymousSince" TIMESTAMP(3);

DO $$ BEGIN
  CREATE TYPE "ConnectRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "CandidateConnectRequest" (
  "id" TEXT NOT NULL,
  "candidateUserId" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "jobId" TEXT,
  "message" TEXT,
  "status" "ConnectRequestStatus" NOT NULL DEFAULT 'PENDING',
  "respondedAt" TIMESTAMP(3),
  "unlockedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CandidateConnectRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CandidateConnectRequest_candidateUserId_companyId_key" ON "CandidateConnectRequest"("candidateUserId", "companyId");
CREATE INDEX IF NOT EXISTS "CandidateConnectRequest_candidateUserId_status_idx" ON "CandidateConnectRequest"("candidateUserId", "status");
CREATE INDEX IF NOT EXISTS "CandidateConnectRequest_companyId_status_idx" ON "CandidateConnectRequest"("companyId", "status");

DO $$ BEGIN
  ALTER TABLE "CandidateConnectRequest" ADD CONSTRAINT "CandidateConnectRequest_candidateUserId_fkey" FOREIGN KEY ("candidateUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "CandidateConnectRequest" ADD CONSTRAINT "CandidateConnectRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "CandidateConnectRequest" ADD CONSTRAINT "CandidateConnectRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
