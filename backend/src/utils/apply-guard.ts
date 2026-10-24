import { ApplyMethod } from '@prisma/client';
import { AppError } from '../middleware/error';

/**
 * Candidates apply on Hire Adda only to jobs that take applications here
 * (task 0.6, rule L8). The others send candidates to the employer's own site,
 * an inbox or a walk-in, and external jobs (Phase 1) always do: an
 * application stored here would never reach anyone. Employers shortlisting
 * candidates for their own jobs are a different path and unaffected.
 *
 * A job with no method recorded is treated as IN_PLATFORM, the column default.
 */
export function assertAppliesOnPlatform(applyMethod: ApplyMethod | null | undefined): void {
  if ((applyMethod ?? ApplyMethod.IN_PLATFORM) === ApplyMethod.IN_PLATFORM) return;
  throw new AppError(
    'This job takes applications outside Hire Adda — use the apply option on the job page',
    400,
    'APPLY_OFF_PLATFORM'
  );
}
