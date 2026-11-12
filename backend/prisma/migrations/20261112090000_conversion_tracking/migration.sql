-- Conversion tracking (12 Nov 2026): Hire Adda's own record of funnel steps,
-- forms, calls and conversions (src/tracking), and the tag settings staff keep
-- at /super-admin/conversions. Additive: two new tables.

-- CreateTable
CREATE TABLE "TrackingEvent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subject" TEXT,
    "step" TEXT,
    "stepIndex" INTEGER,
    "visitorId" TEXT,
    "sessionId" TEXT,
    "userId" TEXT,
    "role" TEXT,
    "source" TEXT NOT NULL DEFAULT 'WEB',
    "dedupeKey" TEXT,
    "path" TEXT,
    "referrer" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmTerm" TEXT,
    "utmContent" TEXT,
    "clickIdType" TEXT,
    "landingPath" TEXT,
    "device" TEXT,
    "value" DECIMAL(14,2),
    "currency" TEXT,
    "props" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrackingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrackingSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackingSetting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "TrackingEvent_dedupeKey_key" ON "TrackingEvent"("dedupeKey");
CREATE INDEX "TrackingEvent_name_createdAt_idx" ON "TrackingEvent"("name", "createdAt");
CREATE INDEX "TrackingEvent_category_createdAt_idx" ON "TrackingEvent"("category", "createdAt");
CREATE INDEX "TrackingEvent_subject_name_createdAt_idx" ON "TrackingEvent"("subject", "name", "createdAt");
CREATE INDEX "TrackingEvent_sessionId_idx" ON "TrackingEvent"("sessionId");
CREATE INDEX "TrackingEvent_visitorId_idx" ON "TrackingEvent"("visitorId");
CREATE INDEX "TrackingEvent_userId_createdAt_idx" ON "TrackingEvent"("userId", "createdAt");
CREATE INDEX "TrackingEvent_source_name_createdAt_idx" ON "TrackingEvent"("source", "name", "createdAt");
CREATE INDEX "TrackingEvent_createdAt_idx" ON "TrackingEvent"("createdAt");
