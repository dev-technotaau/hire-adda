-- Our own copy of media a template sent (an uploaded header, a carousel card's
-- image or video), keyed by Meta's media id: Meta deletes uploaded media after
-- about 30 days. Additive only.
-- CreateTable
CREATE TABLE "WaMediaArchive" (
    "mediaId" TEXT NOT NULL,
    "mediaMime" TEXT,
    "mediaUrl" TEXT,
    "mediaThumbUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaMediaArchive_pkey" PRIMARY KEY ("mediaId")
);

-- CreateIndex
CREATE INDEX "WaMediaArchive_status_createdAt_idx" ON "WaMediaArchive"("status", "createdAt");

-- CreateIndex
CREATE INDEX "WaMediaArchive_createdAt_idx" ON "WaMediaArchive"("createdAt");

