/**
 * One-off script to rebuild every search index from the database.
 *
 * Each index is rebuilt alongside the live one and the alias switches over
 * when it's complete, so search stays up throughout. Use it when the data
 * needs a full refresh; a changed index layout is picked up automatically on
 * the next deploy without it (see services/search-index-lifecycle.ts).
 *
 * Usage:
 *   cd backend
 *   npx tsx src/scripts/reindex-all.ts
 *
 * Requires: ELASTICSEARCH_URL, DATABASE_URL, REDIS_URL in .env
 */
import 'dotenv/config';
import { searchService } from '../services/search.service';

async function main() {
  console.log(
    'Rebuilding all search indices (search stays up; aliases switch when each is ready)...\n'
  );

  await searchService.reindexAll();

  console.log('\nReindex complete. Exiting.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Reindex failed:', err);
  process.exit(1);
});
