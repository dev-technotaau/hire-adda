/**
 * Import the census employer list as discovery seeds (origin 'census').
 *
 * The ingest worker does this by itself, once, the first time it starts
 * (ingest/discovery/census-seeds.ts). Run this to do it by hand, or with
 * --force to go through the list again: employers already on record, by
 * domain or by name, are still skipped, so nothing is duplicated.
 *
 * Usage: npm run ingest:import-census [-- --force]
 *   (in the image: node dist/scripts/import-census-seeds.js [--force])
 */
import { prisma } from '../config/prisma';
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
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error('Census import failed:', error);
  await prisma.$disconnect();
  process.exit(1);
});
