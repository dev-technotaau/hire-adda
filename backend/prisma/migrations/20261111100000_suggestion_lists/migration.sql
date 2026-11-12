-- Suggestion lists (11 Nov 2026): the values every typed field suggests, one
-- list per category, kept in the database so admins can review, approve,
-- reject, merge, edit and add them (/super-admin/suggestions). The
-- `suggestions` search index is built from these tables
-- (backend/src/services/suggestions). Additive only: four new tables, three
-- new enums and a search-sync trigger on the new entry table.

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'MERGED');

-- CreateEnum
CREATE TYPE "SuggestionSource" AS ENUM ('SEED', 'ADMIN', 'USER', 'JOB_FEED');

-- CreateEnum
CREATE TYPE "SuggestionOwnerKind" AS ENUM ('CANDIDATE', 'COMPANY', 'JOB');

-- CreateTable
CREATE TABLE "SuggestionEntry" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "source" "SuggestionSource" NOT NULL,
    "mergedIntoId" TEXT,
    "region" TEXT,
    "parent" TEXT,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "candidateCount" INTEGER NOT NULL DEFAULT 0,
    "companyCount" INTEGER NOT NULL DEFAULT 0,
    "jobCount" INTEGER NOT NULL DEFAULT 0,
    "feedCount" INTEGER NOT NULL DEFAULT 0,
    "peopleCount" INTEGER NOT NULL DEFAULT 0,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "live" BOOLEAN NOT NULL DEFAULT false,
    "lastUsedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SuggestionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SuggestionUse" (
    "ownerKind" "SuggestionOwnerKind" NOT NULL,
    "ownerId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "rawEntryId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "fromFeed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SuggestionUse_pkey" PRIMARY KEY ("ownerKind","ownerId","field","rawEntryId")
);

-- CreateTable
CREATE TABLE "SuggestionGroupItem" (
    "groupKey" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SuggestionGroupItem_pkey" PRIMARY KEY ("groupKey","entryId")
);

-- CreateTable
CREATE TABLE "SuggestionSeedMark" (
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SuggestionSeedMark_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SuggestionEntry_category_live_useCount_idx" ON "SuggestionEntry"("category", "live", "useCount");

-- CreateIndex
CREATE INDEX "SuggestionEntry_status_source_createdAt_idx" ON "SuggestionEntry"("status", "source", "createdAt");

-- CreateIndex
CREATE INDEX "SuggestionEntry_mergedIntoId_idx" ON "SuggestionEntry"("mergedIntoId");

-- CreateIndex
CREATE INDEX "SuggestionEntry_updatedAt_idx" ON "SuggestionEntry"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SuggestionEntry_category_key_key" ON "SuggestionEntry"("category", "key");

-- CreateIndex
CREATE INDEX "SuggestionUse_entryId_ownerKind_idx" ON "SuggestionUse"("entryId", "ownerKind");

-- CreateIndex
CREATE INDEX "SuggestionUse_rawEntryId_idx" ON "SuggestionUse"("rawEntryId");

-- CreateIndex
CREATE INDEX "SuggestionGroupItem_groupKey_position_idx" ON "SuggestionGroupItem"("groupKey", "position");

-- CreateIndex
CREATE INDEX "SuggestionGroupItem_entryId_idx" ON "SuggestionGroupItem"("entryId");

-- AddForeignKey
ALTER TABLE "SuggestionEntry" ADD CONSTRAINT "SuggestionEntry_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "SuggestionEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuggestionUse" ADD CONSTRAINT "SuggestionUse_rawEntryId_fkey" FOREIGN KEY ("rawEntryId") REFERENCES "SuggestionEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuggestionUse" ADD CONSTRAINT "SuggestionUse_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "SuggestionEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuggestionGroupItem" ADD CONSTRAINT "SuggestionGroupItem_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "SuggestionEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─── Search sync ──────────────────────────────────────────────────────────
-- An entry's change reaches the suggestions index through the same queue as
-- jobs, candidates and companies (search_sync_note, 20261012180000): its own
-- document, plus the entry it is (or was) another spelling of, whose document
-- lists its spellings. The update stamp and the "last used" time alone change
-- no document.
CREATE FUNCTION search_sync_suggestion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM search_sync_note('suggestion', array_remove(ARRAY[OLD."id", OLD."mergedIntoId"], NULL));
    RETURN NULL;
  END IF;
  PERFORM search_sync_note('suggestion', array_remove(ARRAY[NEW."id", NEW."mergedIntoId"], NULL));
  IF TG_OP = 'UPDATE' AND OLD."mergedIntoId" IS NOT NULL
     AND OLD."mergedIntoId" IS DISTINCT FROM NEW."mergedIntoId" THEN
    PERFORM search_sync_note('suggestion', ARRAY[OLD."mergedIntoId"]);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER "SuggestionEntry_search_sync"
AFTER INSERT OR DELETE ON "SuggestionEntry"
FOR EACH ROW EXECUTE FUNCTION search_sync_suggestion();

CREATE TRIGGER "SuggestionEntry_search_sync_update"
AFTER UPDATE ON "SuggestionEntry"
FOR EACH ROW
WHEN ((to_jsonb(OLD) - ARRAY['updatedAt', 'lastUsedAt']) IS DISTINCT FROM
      (to_jsonb(NEW) - ARRAY['updatedAt', 'lastUsedAt']))
EXECUTE FUNCTION search_sync_suggestion();
