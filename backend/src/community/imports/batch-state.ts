import type { CommunityImport, CommunityImportStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import type { Tx } from '../store';

/**
 * How far a Bulk Post batch has got (PLAN.md 6.7):
 *
 *   ADDING → READING → REVIEW → RUNNING → DONE
 *
 * It can be cancelled any time before it's done. It's FAILED if it had to
 * stop. Once it has ended, it can be opened again for what's left, or
 * UNDONE, which moves its posts to Trash.
 */

/** It has ended, and can be opened again or undone */
export const ENDED: readonly CommunityImportStatus[] = ['DONE', 'FAILED', 'CANCELLED'];
export const CAN_CANCEL: readonly CommunityImportStatus[] = [
  'ADDING',
  'READING',
  'REVIEW',
  'RUNNING',
];

export const noBatch = (): AppError =>
  new AppError('This batch doesn’t exist any more.', 404, 'COMMUNITY_BATCH_NOT_FOUND');

/** Someone else, or a background job, has moved it on. The page shows where it is now. */
export const movedOn = (): AppError =>
  new AppError(
    'This batch has moved on since you opened it. Here’s how it is now.',
    409,
    'COMMUNITY_BATCH_MOVED_ON'
  );

/** Change a batch while it's locked, if it's still at one of these steps. */
export function withBatch<T>(
  id: string,
  at: readonly CommunityImportStatus[],
  work: (tx: Tx, batch: CommunityImport) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "CommunityImport" WHERE "id" = ${id} FOR UPDATE`;
    const batch = await tx.communityImport.findUnique({ where: { id } });
    if (!batch) throw noBatch();
    if (!at.includes(batch.status)) throw movedOn();
    return work(tx, batch);
  });
}

const progress = z.object({
  /** While its posts are being made to check: how many there are, and how many are ready */
  total: z.number().catch(0).default(0),
  done: z.number().catch(0).default(0),
  /** Pictures that are only for rows, and that no row names */
  unused: z.array(z.string()).catch([]).default([]),
  /** Who's moving its posts to Trash, and whether that's finished */
  undo: z.object({ byId: z.string(), done: z.boolean() }).nullable().catch(null).default(null),
});

/** Kept in `CommunityImport.result`. How a batch went is counted from its posts instead. */
export type Progress = z.infer<typeof progress>;

export const readProgress = (value: unknown): Progress =>
  progress.safeParse(value).data ?? progress.parse({});
