import { EmployerNoticeStatus, JobBoardStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { consentBoard, noticeSourceName, optOutBoard } from './notices';
import { readToken } from './tokens';

/**
 * The employer's side of a notice email (free-routes §3.7): the page behind
 * its one-click links shows what is listed and the choice; the choice
 * is recorded against the notice. A link from a superseded notice still
 * works (it names the board), so an employer is never stuck.
 */

async function noticeFor(token: string) {
  const id = readToken(token, 'notice');
  if (!id) {
    throw new AppError(
      'This link is invalid or has expired. Write to takedown@hireadda.in instead.',
      400,
      'NOTICE_TOKEN_INVALID'
    );
  }
  const notice = await prisma.employerNotice.findUnique({
    where: { id },
    include: {
      board: {
        select: {
          id: true,
          boardKey: true,
          displayName: true,
          status: true,
          careersUrl: true,
          lastIndiaCount: true,
          noticePeriodEndsAt: true,
          legalBasis: true,
          source: { select: { displayName: true, kind: true } },
        },
      },
    },
  });
  if (!notice) throw new AppError('Notice not found', 404);
  return notice;
}

/** What the page shows: whose jobs, from where, and where things stand. */
export async function noticeSummary(token: string) {
  const notice = await noticeFor(token);
  const b = notice.board;
  const live = await prisma.externalJobLink.count({ where: { boardId: b.id, state: 'ACTIVE' } });
  return {
    company: b.displayName ?? b.boardKey,
    source: noticeSourceName(b),
    careersUrl: b.careersUrl,
    indiaJobs: b.lastIndiaCount ?? 0,
    liveJobs: live,
    listingStarts: b.status === JobBoardStatus.NOTICE_PERIOD ? b.noticePeriodEndsAt : null,
    status:
      b.status === JobBoardStatus.OPTED_OUT
        ? 'opted_out'
        : b.legalBasis === 'EMPLOYER_CONSENT'
          ? 'consented'
          : b.status === JobBoardStatus.NOTICE_PERIOD
            ? 'notice_period'
            : 'listed',
  };
}

/** The employer's choice from the email: opt out (purge and block) or consent. */
export async function noticeChoice(
  token: string,
  input: { choice: 'opt-out' | 'consent'; name?: string; reason?: string }
) {
  const notice = await noticeFor(token);
  const evidence = { via: 'notice-link', noticeId: notice.id, name: input.name ?? null };
  const current = notice.status === EmployerNoticeStatus.SUPERSEDED ? null : notice.id;
  if (input.choice === 'opt-out') {
    if (notice.board.status === JobBoardStatus.OPTED_OUT) return { status: 'opted_out' as const };
    await optOutBoard({
      boardId: notice.board.id,
      channel: 'EMAIL_LINK',
      reason: input.reason?.slice(0, 1000) ?? 'Opt-out from the notice email',
      evidence,
      noticeId: current,
    });
    return { status: 'opted_out' as const };
  }
  if (notice.board.status === JobBoardStatus.OPTED_OUT) {
    throw new AppError(
      'Your company opted out earlier. Write to takedown@hireadda.in to list your jobs again.',
      409,
      'NOTICE_OPTED_OUT'
    );
  }
  await consentBoard({
    boardId: notice.board.id,
    channel: 'EMAIL_LINK',
    reason: input.reason?.slice(0, 1000) ?? 'Consent from the notice email',
    evidence,
    noticeId: current,
  });
  return { status: 'consented' as const };
}
