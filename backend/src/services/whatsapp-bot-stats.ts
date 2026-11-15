import { prisma } from '../config/prisma';
import logger from '../config/logger';

/**
 * How far customers get in each bot flow: per step and day, how many reached
 * the step and how many left the flow there without finishing it (they gave up
 * after wrong answers, typed an exit word, went quiet past the timeout, a human
 * took over, or another flow replaced it). Fire-and-forget counters.
 */

function bump(flowId: string, stepKey: string, column: 'reached' | 'dropped'): void {
  if (!flowId || !stepKey) return;
  const reached = column === 'reached' ? 1 : 0;
  const dropped = column === 'dropped' ? 1 : 0;
  // A counter must never break the flow it counts: not a failed write, and not
  // a client that cannot run raw SQL at all
  try {
    void prisma.$executeRaw`
    INSERT INTO "WaBotStepStat" ("id", "flowId", "stepKey", "day", "reached", "dropped")
    VALUES (md5(random()::text || clock_timestamp()::text), ${flowId}, ${stepKey}, CURRENT_DATE, ${reached}, ${dropped})
    ON CONFLICT ("flowId", "stepKey", "day") DO UPDATE
      SET "reached" = "WaBotStepStat"."reached" + ${reached},
          "dropped" = "WaBotStepStat"."dropped" + ${dropped}`.catch((e: Error) =>
      logger.debug(`Bot step stat not counted: ${e.message}`)
    );
  } catch (e) {
    logger.debug(`Bot step stat not counted: ${(e as Error).message}`);
  }
}

/** A session arrived at a step */
export function stepReached(flowId: string, stepKey: string): void {
  bump(flowId, stepKey, 'reached');
}

/** A session ended at a step without finishing the flow */
export function stepDropped(flowId: string, stepKey: string): void {
  bump(flowId, stepKey, 'dropped');
}

export interface StepReportRow {
  stepKey: string;
  reached: number;
  dropped: number;
  /** dropped / reached, 0 to 1 */
  dropRate: number;
}

/** Each step's reach and drop-off over the last `days` days */
export async function stepReport(flowId: string, days = 30): Promise<StepReportRow[]> {
  const since = new Date(Date.now() - Math.max(1, Math.min(365, days)) * 24 * 60 * 60 * 1000);
  const rows = await prisma.waBotStepStat.groupBy({
    by: ['stepKey'],
    where: { flowId, day: { gte: since } },
    _sum: { reached: true, dropped: true },
  });
  return rows.map((r) => {
    const reached = r._sum.reached ?? 0;
    const dropped = r._sum.dropped ?? 0;
    return { stepKey: r.stepKey, reached, dropped, dropRate: reached ? dropped / reached : 0 };
  });
}

/** Daily: counters older than a year go */
export async function pruneStepStats(): Promise<number> {
  const res = await prisma.waBotStepStat.deleteMany({
    where: { day: { lt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000) } },
  });
  return res.count;
}
