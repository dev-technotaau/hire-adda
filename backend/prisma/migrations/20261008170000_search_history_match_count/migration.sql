-- SearchHistory.matchCount: open jobs matching a keyword search, counted by
-- the server when the search is recorded, for the admin "searches that found
-- nothing" card. Null means not counted, so existing rows stay out of the card.
-- A new column rather than reusing resultsCount: the running code writes 0
-- into resultsCount, which would read as "found nothing" during a rollout.

-- AlterTable
ALTER TABLE "SearchHistory" ADD COLUMN     "matchCount" INTEGER;
