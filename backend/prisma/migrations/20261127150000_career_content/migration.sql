-- Career content (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md
-- FP2, FP4): project briefs for freshers' missing skills and first-job
-- interview questions, drafted for review and approved on the super admin's
-- Career content page. Only approved rows reach candidates. Additive; every
-- statement can run again.

DO $$ BEGIN
  CREATE TYPE "CareerContentKind" AS ENUM ('PROJECT_BRIEF', 'INTERVIEW_QUESTION');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "CareerContentStatus" AS ENUM ('DRAFT', 'APPROVED', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "CareerContent" (
  "id" TEXT NOT NULL,
  "kind" "CareerContentKind" NOT NULL,
  "topic" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "extra" TEXT,
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "status" "CareerContentStatus" NOT NULL DEFAULT 'DRAFT',
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CareerContent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CareerContent_kind_status_topic_idx" ON "CareerContent"("kind", "status", "topic");
CREATE INDEX IF NOT EXISTS "CareerContent_kind_topic_sortOrder_idx" ON "CareerContent"("kind", "topic", "sortOrder");
