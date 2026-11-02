import { JobBoardStatus, JobSourceLegalBasis } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { addEvent, createNotice, noticeDays } from './notices';

/**
 * The candidate-board review (task 1.8) and board lifecycle. An approved
 * board goes live at once: employers are listed until they opt out (owner
 * decision, 23 Oct 2026). A public-API board's employer also gets the notice once
 * its first job is live, which says it is listed and how to opt out or consent.
 * Where a route or source sets a notice period, the board waits that many days
 * after the notice is sent instead.
 */

export async function approveBoard(
  boardId: string,
  actorId: string,
  note?: string
): Promise<{ status: JobBoardStatus; noticeId?: string }> {
  const board = await prisma.jobSourceBoard.findUnique({
    where: { id: boardId },
    include: { source: { select: { legalBasis: true } } },
  });
  if (!board) throw new AppError('Board not found', 404);
  if (board.status !== JobBoardStatus.CANDIDATE && board.status !== JobBoardStatus.REJECTED) {
    throw new AppError(
      `A ${board.status.toLowerCase().replace('_', ' ')} board can't be approved`,
      409
    );
  }
  const basis = board.legalBasis ?? board.source.legalBasis;
  const now = new Date();
  const notify = basis === JobSourceLegalBasis.PUBLIC_CAREERS_API;
  if (!notify || (await noticeDays(boardId)) === 0) {
    await prisma.jobSourceBoard.update({
      where: { id: boardId },
      data: {
        status: JobBoardStatus.ACTIVE,
        approvedBy: actorId,
        approvedAt: now,
        reviewNote: note ?? null,
        rejectedAt: null,
        rejectedBy: null,
        nextRunAt: now,
      },
    });
    if (!notify) return { status: JobBoardStatus.ACTIVE };
    try {
      const noticeId = await createNotice(boardId, actorId === 'system' ? null : actorId);
      return { status: JobBoardStatus.ACTIVE, noticeId };
    } catch (err) {
      // Listed all the same; the notice waits for a contact.
      if (!(err instanceof AppError) || err.code !== 'NOTICE_NO_CONTACT') throw err;
      await addEvent({
        boardId,
        type: 'NOTE',
        channel: 'SYSTEM',
        reason: "No contact for the notice: set the employer's careers or HR address and resend it",
      });
      return { status: JobBoardStatus.ACTIVE };
    }
  }
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: {
      status: JobBoardStatus.NOTICE_PERIOD,
      approvedBy: actorId,
      approvedAt: now,
      reviewNote: note ?? null,
      rejectedAt: null,
      rejectedBy: null,
      // The period starts when the notice is sent.
      noticePeriodEndsAt: null,
    },
  });
  const noticeId = await createNotice(boardId, actorId === 'system' ? null : actorId);
  return { status: JobBoardStatus.NOTICE_PERIOD, noticeId };
}

export async function rejectBoard(boardId: string, actorId: string, note?: string): Promise<void> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: boardId } });
  if (!board) throw new AppError('Board not found', 404);
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: {
      status: JobBoardStatus.REJECTED,
      rejectedBy: actorId,
      rejectedAt: new Date(),
      reviewNote: note ?? null,
      nextRunAt: null,
    },
  });
  await addEvent({
    boardId,
    type: 'NOTE',
    channel: 'CONSOLE',
    actorId,
    reason: `Rejected at review${note ? `: ${note}` : ''}`,
  });
}

export async function pauseBoard(
  boardId: string,
  actorId: string,
  until?: Date | null
): Promise<void> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: boardId } });
  if (!board) throw new AppError('Board not found', 404);
  if (board.status !== JobBoardStatus.ACTIVE) {
    throw new AppError('Only an active board can be paused', 409);
  }
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: { status: JobBoardStatus.PAUSED, pausedUntil: until ?? null },
  });
  await addEvent({
    boardId,
    type: 'NOTE',
    channel: 'CONSOLE',
    actorId,
    reason: `Paused${until ? ` until ${until.toISOString()}` : ''}`,
  });
}

export async function resumeBoard(boardId: string, actorId: string): Promise<void> {
  const board = await prisma.jobSourceBoard.findUnique({ where: { id: boardId } });
  if (!board) throw new AppError('Board not found', 404);
  if (board.status !== JobBoardStatus.PAUSED) throw new AppError('The board is not paused', 409);
  await prisma.jobSourceBoard.update({
    where: { id: boardId },
    data: { status: JobBoardStatus.ACTIVE, pausedUntil: null, nextRunAt: new Date() },
  });
  await addEvent({ boardId, type: 'NOTE', channel: 'CONSOLE', actorId, reason: 'Resumed' });
}
