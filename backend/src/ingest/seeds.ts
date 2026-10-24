import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { CONFIG_KEY, DEFAULT_GLOBAL_SETTINGS } from './policy/global-settings';
import { ensureOperations } from './scheduler/operations';
import { ensureNoticeTemplate } from './notices/template';
import { importCensusSeeds } from './discovery/census-seeds';

/**
 * What the engine needs to exist, made if missing (idempotent, never
 * overwriting a person's choices): the global settings row, every source's
 * five operation rows, the notice template draft, and, once per database,
 * the census employer list as discovery seeds. The routes R1–R6, their
 * sources, the job-board deny-list and the starting mapping rules come with
 * the migration.
 */
export async function ensureEngineSeeds(): Promise<void> {
  const settings = await prisma.systemConfig.findUnique({ where: { key: CONFIG_KEY } });
  if (!settings) {
    await prisma.systemConfig.create({
      data: {
        key: CONFIG_KEY,
        value: DEFAULT_GLOBAL_SETTINGS as unknown as object,
        updatedBy: 'system',
      },
    });
  }
  const sources = await prisma.jobSource.findMany({
    select: { id: true, kind: true, medium: true, config: true },
  });
  for (const source of sources) await ensureOperations(source);
  await ensureNoticeTemplate().catch((err) =>
    logger.warn('Notice template could not be prepared', {
      err: err instanceof Error ? err.message : err,
    })
  );
  try {
    const census = await importCensusSeeds();
    if (census) {
      logger.info(
        `Census employers imported as discovery seeds (${census.version}): ${census.added} added, ${census.skipped} already known, ${census.refused} refused as job boards`
      );
    }
  } catch (err) {
    logger.warn('Census employers could not be imported; the next start tries again', {
      err: err instanceof Error ? err.message : err,
    });
  }
}
