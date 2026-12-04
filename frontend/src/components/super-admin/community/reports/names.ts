import { PERM } from '@/constants/permissions';
import type { ReportOutcome, ReportReason, StaffReport } from '@/types/community-admin';

/** What reports and decisions are called (docs/community-feed/PLAN.md 6.9). */

export const REASON_NAMES: Record<ReportReason, string> = {
  ASKS_FOR_MONEY: 'Asks for money',
  LOOKS_FAKE: 'Looks fake',
  WRONG_DETAILS: 'Wrong details',
  ALREADY_FILLED: 'Already filled',
  OFFENSIVE: 'Offensive',
  REMOVE_DETAILS: 'Remove my details',
  OTHER: 'Something else',
};

interface OutcomeSpec {
  /** The choice, in the window */
  label: string;
  about: string;
  /** What was decided, on a handled report */
  done: string;
  /** Needed besides permission to act on reports */
  permissions: string[];
  /** Whether it can still be done to the post */
  fits: (post: NonNullable<StaffReport['post']>) => boolean;
}

const inFeed = (post: NonNullable<StaffReport['post']>) =>
  post.status !== 'TRASHED' && post.status !== 'ARCHIVED';

/** In the order they're offered */
export const OUTCOMES: Record<ReportOutcome, OutcomeSpec> = {
  KEPT: {
    label: 'Keep the post as it is',
    about: 'You checked it, and nothing needs to change.',
    done: 'Post kept as it was',
    permissions: [],
    fits: () => true,
  },
  EDITED: {
    label: 'I’ve edited the post',
    about: 'You’ve already fixed what was wrong.',
    done: 'Post edited',
    permissions: [],
    fits: (post) => post.status !== 'TRASHED',
  },
  DETAILS_REMOVED: {
    label: 'Remove someone’s details',
    about: 'Choose what to remove next. First check that the details are theirs.',
    done: 'Details removed',
    permissions: [PERM.COMMUNITY_POSTS_EDIT],
    fits: () => true,
  },
  CLOSED: {
    label: 'Close the post',
    about: 'It’s marked Closed, and its contact and apply buttons are removed.',
    done: 'Post closed',
    permissions: [PERM.COMMUNITY_POSTS_PUBLISH],
    fits: (post) => post.status === 'PUBLISHED' && !post.closed,
  },
  ARCHIVED: {
    label: 'Archive the post',
    about: 'Visitors won’t see it any more. You can unarchive it later.',
    done: 'Post archived',
    permissions: [PERM.COMMUNITY_POSTS_PUBLISH],
    fits: inFeed,
  },
  DELETED: {
    label: 'Delete the post',
    about: 'It moves to Trash, where you can restore it for a while.',
    done: 'Post deleted',
    permissions: [PERM.COMMUNITY_POSTS_DELETE],
    fits: (post) => post.status !== 'TRASHED',
  },
};

/** The decisions someone can make about a report's post as it is now */
export function outcomesFor(
  report: Pick<StaffReport, 'post'>,
  can: (permission: string) => boolean,
): ReportOutcome[] {
  const { post } = report;
  // With the post gone, there's only the report to close
  if (!post) return ['KEPT'];
  return (Object.keys(OUTCOMES) as ReportOutcome[]).filter((outcome) => {
    const { permissions, fits } = OUTCOMES[outcome];
    // Removing details from a live or scheduled post changes it for visitors
    const live =
      outcome === 'DETAILS_REMOVED' && (post.status === 'PUBLISHED' || post.status === 'SCHEDULED');
    const needed = live ? [...permissions, PERM.COMMUNITY_POSTS_PUBLISH] : permissions;
    return fits(post) && needed.every(can);
  });
}
