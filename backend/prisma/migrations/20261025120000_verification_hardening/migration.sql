-- AlterTable
ALTER TABLE "VerificationRequest" ADD COLUMN     "documentKey" TEXT,
ADD COLUMN     "documentMimeType" TEXT,
ADD COLUMN     "documentName" TEXT,
ADD COLUMN     "documentSha256" TEXT,
ADD COLUMN     "documentSize" INTEGER,
ADD COLUMN     "resubmissionCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resubmittedAt" TIMESTAMP(3),
ADD COLUMN     "revocationReason" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3),
ADD COLUMN     "revokedBy" TEXT;

-- CreateTable
CREATE TABLE "VerificationEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actorId" TEXT,
    "type" TEXT NOT NULL,
    "comments" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerificationEvent_requestId_createdAt_idx" ON "VerificationEvent"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationEvent_actorId_idx" ON "VerificationEvent"("actorId");

-- CreateIndex
CREATE INDEX "VerificationRequest_status_slaDeadline_idx" ON "VerificationRequest"("status", "slaDeadline");

-- CreateIndex
CREATE INDEX "VerificationRequest_documentSha256_idx" ON "VerificationRequest"("documentSha256");

-- AddForeignKey
ALTER TABLE "VerificationEvent" ADD CONSTRAINT "VerificationEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationEvent" ADD CONSTRAINT "VerificationEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
