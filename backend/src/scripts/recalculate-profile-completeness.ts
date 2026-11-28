/**
 * Recalculate every candidate's stored profile score with version 2 of the
 * completion score (27 Nov 2026; services/profile-completeness.ts and
 * docs/candidate-career-stage/PLAN.md §5.3).
 *
 * Run once after the release that brings version 2. It only changes
 * `CandidateProfile.profileCompleteness`, and in SQL, so the profile's
 * `updatedAt` stays as the candidate left it (the untouched-profile
 * reminders measure it). The search-sync trigger then refreshes each changed
 * candidate in the index on its own. Re-runnable: a score already right is
 * left alone.
 *
 *   Dry run (prints what would change, writes nothing):
 *     node dist/scripts/recalculate-profile-completeness.js
 *   Write the new scores:
 *     node dist/scripts/recalculate-profile-completeness.js --apply
 *
 * Light on the server: 100 profiles a batch, one at a time.
 */
import dotenv from 'dotenv';
dotenv.config();

import { prisma, disconnectPrisma } from '../config/prisma';
import logger from '../config/logger';
import {
  COMPLETENESS_PROFILE_SELECT,
  computeProfileCompleteness,
} from '../services/profile-completeness';

const BATCH_SIZE = 100;

async function main() {
  const apply = process.argv.includes('--apply');
  let seen = 0;
  let changed = 0;
  let cursorId: string | undefined;
  const moves: Array<{ from: number; to: number; stage: string }> = [];

  for (;;) {
    const batch = await prisma.candidateProfile.findMany({
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: {
        id: true,
        userId: true,
        profileCompleteness: true,
        ...COMPLETENESS_PROFILE_SELECT,
        user: { select: { firstName: true, lastName: true, mobileNumber: true } },
      },
    });
    if (batch.length === 0) break;
    cursorId = batch[batch.length - 1].id;

    for (const row of batch) {
      seen += 1;
      const { user, ...profile } = row;
      const result = computeProfileCompleteness(profile, user);
      if (result.percentage === row.profileCompleteness) continue;
      changed += 1;
      moves.push({
        from: row.profileCompleteness,
        to: result.percentage,
        stage: result.stage.stage.toLowerCase(),
      });
      if (apply) {
        await prisma.$executeRaw`
          UPDATE "CandidateProfile" SET "profileCompleteness" = ${result.percentage}
          WHERE "id" = ${row.id}`;
      }
    }
  }

  // Counts only: no names, emails or ids
  const byStage = moves.reduce<Record<string, { count: number; up: number; down: number }>>(
    (acc, m) => {
      const s = (acc[m.stage] ??= { count: 0, up: 0, down: 0 });
      s.count += 1;
      if (m.to > m.from) s.up += 1;
      else s.down += 1;
      return acc;
    },
    {}
  );
  logger.info(
    `Profile scores: ${seen} profiles, ${changed} ${apply ? 'updated' : 'would change (dry run; --apply writes)'}`,
    { byStage }
  );
  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify(
      {
        apply,
        profiles: seen,
        changed,
        byStage,
        moves: moves.map((m) => `${m.stage}: ${m.from}% → ${m.to}%`),
      },
      null,
      2
    )
  );
}

// Disconnects either way; the chain ends in catch (promise/catch-or-return)
main()
  .finally(() => disconnectPrisma())
  .catch((err) => {
    logger.error('Recalculating profile scores failed', {
      err: err instanceof Error ? err.message : err,
    });
    process.exitCode = 1;
  });
