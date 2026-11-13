-- Search insights (12 Nov 2026): the filters a search ran with besides its
-- words and place, what its words found alone when it found nothing, and
-- the page it was shown on. All nullable: rows recorded before, and pages
-- older than this, leave them empty; the live code never reads them.

-- AlterTable
ALTER TABLE "SearchEvent" ADD COLUMN     "filters" JSONB,
ADD COLUMN     "path" TEXT,
ADD COLUMN     "wordsAlone" INTEGER;
