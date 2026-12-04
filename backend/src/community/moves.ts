import type { CommunityPostStatus } from '@prisma/client';
import { AppError } from '../middleware/error';

/**
 * Where a post can go from each list (PLAN.md 6.5, 7.3). Anything not here
 * is refused, whatever asked for it: a button, a bulk action or a job.
 */

export type PostMove =
  | 'publish'
  | 'schedule'
  | 'reschedule'
  | 'unschedule'
  | 'archive'
  | 'unarchive'
  | 'trash'
  | 'restore'
  | 'delete'
  | 'close'
  | 'reopen'
  | 'pin'
  | 'unpin'
  | 'moveToTop'
  | 'edit'
  | 'copy';

const FROM: Record<PostMove, readonly CommunityPostStatus[]> = {
  publish: ['DRAFT', 'SCHEDULED'],
  schedule: ['DRAFT'],
  reschedule: ['SCHEDULED'],
  unschedule: ['SCHEDULED'],
  archive: ['DRAFT', 'SCHEDULED', 'PUBLISHED'],
  unarchive: ['ARCHIVED'],
  trash: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
  restore: ['TRASHED'],
  delete: ['TRASHED'],
  close: ['PUBLISHED', 'ARCHIVED'],
  reopen: ['PUBLISHED', 'ARCHIVED'],
  pin: ['PUBLISHED'],
  unpin: ['PUBLISHED'],
  moveToTop: ['PUBLISHED'],
  edit: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
  copy: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
};

/** What each list calls a post in it, after "it's" */
const WHERE: Record<CommunityPostStatus, string> = {
  DRAFT: 'a draft',
  SCHEDULED: 'scheduled',
  PUBLISHED: 'published',
  ARCHIVED: 'in Archive',
  TRASHED: 'in Trash',
};

const DOING: Record<PostMove, string> = {
  publish: 'publish this post',
  schedule: 'schedule this post',
  reschedule: 'change this post’s time',
  unschedule: 'unschedule this post',
  archive: 'archive this post',
  unarchive: 'unarchive this post',
  trash: 'delete this post',
  restore: 'restore this post',
  delete: 'delete this post for good',
  close: 'close this post',
  reopen: 'reopen this post',
  pin: 'pin this post',
  unpin: 'unpin this post',
  moveToTop: 'move this post to the top',
  edit: 'edit this post',
  copy: 'copy this post',
};

export const canMove = (move: PostMove, status: CommunityPostStatus): boolean =>
  FROM[move].includes(status);

/** Refuse a move its status doesn't allow. */
export function assertMove(move: PostMove, status: CommunityPostStatus): void {
  if (canMove(move, status)) return;
  throw new AppError(
    `You can’t ${DOING[move]}: it’s ${WHERE[status]}.`,
    409,
    move === 'publish' && status === 'PUBLISHED' ? 'ALREADY_PUBLISHED' : 'COMMUNITY_MOVE_REFUSED'
  );
}
