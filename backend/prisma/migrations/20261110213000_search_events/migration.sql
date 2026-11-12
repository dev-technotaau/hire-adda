-- Search insights (10 Nov 2026): each search people saw and each result they
-- opened from it, for /super-admin/search-insights. Written by the search
-- pages, read only in aggregate, purged after 180 days.
-- Additive only: two new enums and one new table.

-- CreateEnum
CREATE TYPE "SearchEventKind" AS ENUM ('SEARCH', 'CLICK');

-- CreateEnum
CREATE TYPE "SearchEventSurface" AS ENUM ('JOBS', 'CANDIDATE_JOBS', 'CANDIDATES', 'COMPANIES');

-- CreateTable
CREATE TABLE "SearchEvent" (
    "id" TEXT NOT NULL,
    "kind" "SearchEventKind" NOT NULL,
    "searchId" TEXT NOT NULL,
    "surface" "SearchEventSurface" NOT NULL,
    "query" TEXT,
    "location" TEXT,
    "resultCount" INTEGER,
    "page" INTEGER,
    "correctedQuery" TEXT,
    "relaxed" BOOLEAN NOT NULL DEFAULT false,
    "personalized" BOOLEAN NOT NULL DEFAULT false,
    "resultId" TEXT,
    "position" INTEGER,
    "userId" TEXT,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SearchEvent_kind_createdAt_idx" ON "SearchEvent"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "SearchEvent_surface_kind_createdAt_idx" ON "SearchEvent"("surface", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "SearchEvent_searchId_idx" ON "SearchEvent"("searchId");

-- CreateIndex
CREATE INDEX "SearchEvent_query_idx" ON "SearchEvent"("query");

-- CreateIndex
CREATE INDEX "SearchEvent_resultId_idx" ON "SearchEvent"("resultId");
