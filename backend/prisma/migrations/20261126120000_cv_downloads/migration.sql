-- CVs taken out by employers (26 Nov 2026, services/cv-trace.service).
--
-- Every CV an employer downloads (dashboard, bulk export, API, webhook CV
-- link) now carries a footer: "Downloaded via Hire Adda by <company> ·
-- <date> · Ref HA-XXXX-XXXX". Each download is a row under that reference,
-- so a CV found elsewhere traces back to the company, the person and the
-- application. Re-runnable: IF NOT EXISTS throughout, the foreign keys only
-- when missing.

CREATE TABLE IF NOT EXISTS "CvDownload" (
    "id" TEXT NOT NULL,
    "reference" VARCHAR(16) NOT NULL,
    "companyId" TEXT,
    "userId" TEXT,
    "candidateUserId" TEXT NOT NULL,
    "applicationId" TEXT,
    "channel" VARCHAR(16) NOT NULL,
    "stamped" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CvDownload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CvDownload_reference_key" ON "CvDownload"("reference");
CREATE INDEX IF NOT EXISTS "CvDownload_companyId_createdAt_idx" ON "CvDownload"("companyId", "createdAt");
CREATE INDEX IF NOT EXISTS "CvDownload_candidateUserId_createdAt_idx" ON "CvDownload"("candidateUserId", "createdAt");
CREATE INDEX IF NOT EXISTS "CvDownload_userId_idx" ON "CvDownload"("userId");

DO $$
BEGIN
    ALTER TABLE "CvDownload" ADD CONSTRAINT "CvDownload_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE "CvDownload" ADD CONSTRAINT "CvDownload_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE "CvDownload" ADD CONSTRAINT "CvDownload_candidateUserId_fkey" FOREIGN KEY ("candidateUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
