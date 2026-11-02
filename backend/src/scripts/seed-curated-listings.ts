/**
 * Idempotent seed for the CuratedListing table. Re-running this script
 * upserts every entry by slug — safe in CI / on every deploy.
 *
 * Run:
 *   npx ts-node src/scripts/seed-curated-listings.ts
 *
 * The entries live in `data/curated-listings.ts`.
 */
import dotenv from 'dotenv';
dotenv.config();

import { prisma, disconnectPrisma } from '../config/prisma';
import logger from '../config/logger';
import { CURATED_LISTINGS } from '../data/curated-listings';

async function main() {
  let inserted = 0;
  let updated = 0;
  for (const entry of CURATED_LISTINGS) {
    const existing = await prisma.curatedListing.findUnique({ where: { slug: entry.slug } });
    if (existing) {
      await prisma.curatedListing.update({
        where: { slug: entry.slug },
        data: { ...entry, filterPreset: entry.filterPreset as object },
      });
      updated += 1;
    } else {
      await prisma.curatedListing.create({
        data: { ...entry, filterPreset: entry.filterPreset as object },
      });
      inserted += 1;
    }
  }
  logger.info(
    `seed-curated-listings — ${inserted} inserted, ${updated} updated, total ${CURATED_LISTINGS.length}`
  );
}

main()
  .then(async () => {
    await disconnectPrisma();
    process.exit(0);
  })
  .catch(async (err) => {
    logger.error('seed-curated-listings — fatal', err);
    await disconnectPrisma();
    process.exit(1);
  });
