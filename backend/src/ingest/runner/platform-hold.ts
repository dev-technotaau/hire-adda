import { JobSourceKind } from '@prisma/client';
import { circuitOpenUntil } from '../http/circuit';

/**
 * Platform-wide holds
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every Workday careers site sits on myworkdayjobs.com, paced as one bucket
 * (http/pacing.ts). After a challenge page that bucket's circuit stays open for
 * hours (http/circuit.ts), and every board's run would fail on it in turn,
 * each one a fresh request to a platform that is refusing us (16–17 Nov 2026:
 * 285 failed runs in two days). So when a board's run fails while the
 * platform's circuit is open, the whole source waits for it: the dispatcher
 * holds a source whose circuit is open, and the first run after it is the
 * probe. A run that succeeds clears the hold (execute.ts).
 */
const HOLD_BUCKET: Partial<Record<JobSourceKind, string>> = {
  [JobSourceKind.WORKDAY_SITEMAP]: 'workday',
};

/** Until when all of a source's boards wait for its platform's circuit, or null. */
export async function platformHoldUntil(kind: JobSourceKind): Promise<Date | null> {
  const bucket = HOLD_BUCKET[kind];
  if (!bucket) return null;
  const until = await circuitOpenUntil(bucket);
  return until ? new Date(until) : null;
}
