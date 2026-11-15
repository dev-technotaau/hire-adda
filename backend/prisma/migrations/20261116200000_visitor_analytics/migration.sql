-- Visitor analytics (16 Nov 2026): every page shown, the clicks behind the
-- heatmaps, staff's campaign links and the needs-attention alerts. Additive.

CREATE TABLE "PageView" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT,
    "role" TEXT,
    "level" TEXT NOT NULL DEFAULT 'BASIC',
    "path" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "pageType" TEXT NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 1,
    "entry" BOOLEAN NOT NULL DEFAULT false,
    "fromPath" TEXT,
    "viaCta" TEXT,
    "viaLabel" TEXT,
    "viaPlace" TEXT,
    "referrer" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmTerm" TEXT,
    "utmContent" TEXT,
    "clickIdType" TEXT,
    "landingPath" TEXT,
    "channel" TEXT NOT NULL,
    "device" TEXT,
    "browser" TEXT,
    "os" TEXT,
    "viewport" INTEGER,
    "country" TEXT,
    "region" TEXT,
    "city" TEXT,
    "geoLat" DOUBLE PRECISION,
    "geoLon" DOUBLE PRECISION,
    "status" INTEGER NOT NULL DEFAULT 200,
    "activeMs" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "maxScroll" INTEGER NOT NULL DEFAULT 0,
    "docHeight" INTEGER,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "rageClicks" INTEGER NOT NULL DEFAULT 0,
    "deadClicks" INTEGER NOT NULL DEFAULT 0,
    "jsErrors" INTEGER NOT NULL DEFAULT 0,
    "lcpMs" INTEGER,
    "inpMs" INTEGER,
    "cls" DOUBLE PRECISION,
    "ttfbMs" INTEGER,
    "fcpMs" INTEGER,
    "nextPath" TEXT,
    "exitKind" TEXT,
    "leftAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PageView_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PageView_createdAt_idx" ON "PageView"("createdAt");
CREATE INDEX "PageView_sessionId_seq_idx" ON "PageView"("sessionId", "seq");
CREATE INDEX "PageView_route_createdAt_idx" ON "PageView"("route", "createdAt");
CREATE INDEX "PageView_path_createdAt_idx" ON "PageView"("path", "createdAt");
CREATE INDEX "PageView_entry_createdAt_idx" ON "PageView"("entry", "createdAt");
CREATE INDEX "PageView_channel_createdAt_idx" ON "PageView"("channel", "createdAt");
CREATE INDEX "PageView_country_createdAt_idx" ON "PageView"("country", "createdAt");
CREATE INDEX "PageView_visitorId_idx" ON "PageView"("visitorId");
CREATE INDEX "PageView_userId_createdAt_idx" ON "PageView"("userId", "createdAt");

CREATE TABLE "PageClick" (
    "id" TEXT NOT NULL,
    "pageViewId" TEXT,
    "path" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "viewport" INTEGER NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" INTEGER NOT NULL,
    "docHeight" INTEGER,
    "kind" TEXT NOT NULL DEFAULT 'click',
    "element" TEXT,
    "label" TEXT,
    "cta" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PageClick_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PageClick_path_device_createdAt_idx" ON "PageClick"("path", "device", "createdAt");
CREATE INDEX "PageClick_route_createdAt_idx" ON "PageClick"("route", "createdAt");
CREATE INDEX "PageClick_createdAt_idx" ON "PageClick"("createdAt");

CREATE TABLE "TrackingCampaignLink" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "utmSource" TEXT NOT NULL,
    "utmMedium" TEXT NOT NULL,
    "utmCampaign" TEXT NOT NULL,
    "utmTerm" TEXT,
    "utmContent" TEXT,
    "notes" TEXT,
    "createdBy" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackingCampaignLink_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TrackingCampaignLink_utmCampaign_idx" ON "TrackingCampaignLink"("utmCampaign");
CREATE INDEX "TrackingCampaignLink_createdAt_idx" ON "TrackingCampaignLink"("createdAt");

CREATE TABLE "AnalyticsAlert" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "subject" TEXT,
    "metric" DOUBLE PRECISION,
    "baseline" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'open',
    "snoozedUntil" TIMESTAMP(3),
    "acknowledgedBy" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timesSeen" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AnalyticsAlert_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AnalyticsAlert_key_key" ON "AnalyticsAlert"("key");
CREATE INDEX "AnalyticsAlert_status_severity_idx" ON "AnalyticsAlert"("status", "severity");
CREATE INDEX "AnalyticsAlert_lastSeenAt_idx" ON "AnalyticsAlert"("lastSeenAt");
