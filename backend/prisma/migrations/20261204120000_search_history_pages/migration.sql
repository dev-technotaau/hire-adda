-- Popular searches: each search's page (4 Dec 2026)
--
-- The popular searches sitemap read the top 5,000 searches with one more
-- query for each to work out its page. Now each search keeps its page's
-- address, and the MD5 of it, which the sitemap is split by as the other
-- landing pages are (utils/sitemap-buckets.ts). So the sitemap lists every
-- page people searched, a file at a time, and searches that differ only in
-- a filter the address doesn't show count as the one page they show.
--
-- New searches get both when recorded. Rows recorded before stay null until
-- the search-history sweep (every 30 minutes) fills them, a batch at a time,
-- without touching their dates. The code live during the rollout never reads
-- or writes these columns. Running this again changes nothing.
ALTER TABLE "SearchHistory" ADD COLUMN IF NOT EXISTS "pagePath" TEXT;
ALTER TABLE "SearchHistory" ADD COLUMN IF NOT EXISTS "pageHash" TEXT;

CREATE INDEX IF NOT EXISTS "SearchHistory_pageHash_idx" ON "SearchHistory"("pageHash");
