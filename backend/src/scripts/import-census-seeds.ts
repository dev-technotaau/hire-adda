/**
 * Import the census employer list as discovery seeds (origin 'census'), and
 * the boards the census found as candidate boards (discovered via 'census').
 *
 * The ingest worker does both by itself, once, the first time it starts
 * (ingest/discovery/census-seeds.ts, census-boards.ts). Run this to do it by
 * hand, or with --force to go through them again: employers and boards
 * already on record are still skipped, so nothing is duplicated.
 *
 * Usage: npm run ingest:import-census [-- --force]
 *   (in the image: node dist/scripts/import-census-seeds.js [--force])
 */
import { prisma } from '../config/prisma';
import { importCensusBoards } from '../ingest/discovery/census-boards';
import { importCensusSeeds } from '../ingest/discovery/census-seeds';

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const result = await importCensusSeeds({ force });
  if (!result) {
    console.info('The census list is imported already. Run with --force to go through it again.');
  } else {
    console.info(
      `Census list ${result.version}: ${result.added} employers added, ${result.skipped} already known, ${result.refused} refused as job boards.`
    );
  }
  const boards = await importCensusBoards({ force });
  if (!boards) {
    console.info(
      "The census's boards are imported already (or another import is running). Run with --force to go through them again."
    );
  } else {
    console.info(
      `Census boards ${boards.version}: ${boards.added} filed for review, ${boards.skipped} skipped (known, opted out or unread).`
    );
  }
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error('Census import failed:', error);
  await prisma.$disconnect();
  process.exit(1);
});
