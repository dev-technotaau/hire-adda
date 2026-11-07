-- Enterprise audit trail (backend/src/audit), 6 Nov 2026.
-- Additive: new nullable AuditLog columns and indexes, new audit tables, and
-- AdminActivityLog keeps its rows (and who acted) when an admin account is
-- deleted: its foreign key goes from CASCADE to SET NULL. No existing row is
-- removed; the seal columns come from 20261106190000_audit_log_seal.

[dotenv@17.3.1] injecting env (199) from .env -- tip: ⚙️  load multiple .env files with { path: ['.env.local', '.env'] }
-- DropForeignKey
ALTER TABLE "AdminActivityLog" DROP CONSTRAINT "AdminActivityLog_adminId_fkey";

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "actorRole" TEXT,
ADD COLUMN     "actorType" TEXT,
ADD COLUMN     "category" TEXT,
ADD COLUMN     "chainHash" TEXT,
ADD COLUMN     "chainSeq" BIGINT,
ADD COLUMN     "changes" JSONB,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "integrity" TEXT,
ADD COLUMN     "integrityCheckedAt" TIMESTAMP(3),
ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "pseudonymisedAt" TIMESTAMP(3),
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "requestId" TEXT,
ADD COLUMN     "restoredFrom" TEXT,
ADD COLUMN     "retention" TEXT,
ADD COLUMN     "sessionId" TEXT,
ADD COLUMN     "severity" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "subjectId" TEXT;

-- AlterTable
ALTER TABLE "AdminActivityLog" ADD COLUMN     "actorId" TEXT,
ALTER COLUMN "adminId" DROP NOT NULL;

-- Who acted, kept when the admin account is deleted
UPDATE "AdminActivityLog" SET "actorId" = "adminId" WHERE "actorId" IS NULL;

-- CreateTable
CREATE TABLE "AuditSavedView" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditSavedView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditExport" (
    "id" TEXT NOT NULL,
    "requestedBy" TEXT,
    "filters" JSONB NOT NULL,
    "format" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "rowCount" INTEGER,
    "fileKey" TEXT,
    "fileData" BYTEA,
    "sha256" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "AuditExport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditArchive" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "retention" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,
    "sha256" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "restoredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditArchive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLegalHold" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "actorId" TEXT,
    "from" TIMESTAMP(3),
    "to" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedBy" TEXT,

    CONSTRAINT "AuditLegalHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditChainAnchor" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "seq" BIGINT NOT NULL,
    "hash" TEXT NOT NULL,
    "entries" INTEGER NOT NULL,
    "storedAt" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditChainAnchor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditIntegrityRun" (
    "id" TEXT NOT NULL,
    "checked" INTEGER NOT NULL,
    "counts" JSONB NOT NULL,
    "chainChecked" INTEGER NOT NULL DEFAULT 0,
    "chainBreaks" INTEGER NOT NULL DEFAULT 0,
    "gaps" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditIntegrityRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditSavedView_ownerId_idx" ON "AuditSavedView"("ownerId");

-- CreateIndex
CREATE INDEX "AuditExport_requestedBy_createdAt_idx" ON "AuditExport"("requestedBy", "createdAt");

-- CreateIndex
CREATE INDEX "AuditExport_status_idx" ON "AuditExport"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AuditArchive_month_retention_key" ON "AuditArchive"("month", "retention");

-- CreateIndex
CREATE INDEX "AuditLegalHold_releasedAt_idx" ON "AuditLegalHold"("releasedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuditChainAnchor_day_key" ON "AuditChainAnchor"("day");

-- CreateIndex
CREATE INDEX "AuditIntegrityRun_finishedAt_idx" ON "AuditIntegrityRun"("finishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_chainSeq_key" ON "AuditLog"("chainSeq");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_createdAt_idx" ON "AuditLog"("entity", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_outcome_createdAt_idx" ON "AuditLog"("outcome", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_category_createdAt_idx" ON "AuditLog"("category", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorType_createdAt_idx" ON "AuditLog"("actorType", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_requestId_idx" ON "AuditLog"("requestId");

-- CreateIndex
CREATE INDEX "AuditLog_integrity_idx" ON "AuditLog"("integrity");

-- CreateIndex
CREATE INDEX "AuditLog_ipAddress_createdAt_idx" ON "AuditLog"("ipAddress", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_sessionId_idx" ON "AuditLog"("sessionId");

-- CreateIndex
CREATE INDEX "AuditLog_actorRole_createdAt_idx" ON "AuditLog"("actorRole", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_severity_createdAt_idx" ON "AuditLog"("severity", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_source_createdAt_idx" ON "AuditLog"("source", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_subjectId_idx" ON "AuditLog"("subjectId");

-- AddForeignKey
ALTER TABLE "AdminActivityLog" ADD CONSTRAINT "AdminActivityLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
