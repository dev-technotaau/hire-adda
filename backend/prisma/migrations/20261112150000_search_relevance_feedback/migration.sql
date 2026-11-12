-- Relevance feedback on search results (12 Nov 2026,
-- services/search-events.service.ts): "How relevant do you find these jobs?"
-- on the public job search, answered not useful / neutral / very useful, is
-- kept as a FEEDBACK row of the search it rates (same searchId), read at
-- /super-admin/search-insights (Relevance feedback). Additive: a new enum
-- value, not used in this migration, so ADD VALUE is safe inside its
-- transaction (PostgreSQL 12+), and a nullable column. Old pods never send it.

-- AlterEnum
ALTER TYPE "SearchEventKind" ADD VALUE 'FEEDBACK';

-- AlterTable
ALTER TABLE "SearchEvent" ADD COLUMN "rating" INTEGER;
