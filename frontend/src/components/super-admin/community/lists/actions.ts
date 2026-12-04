import {
  Archive,
  ArchiveRestore,
  ArrowUpToLine,
  CalendarClock,
  CalendarX2,
  Copy,
  Lock,
  LockOpen,
  Pin,
  PinOff,
  RotateCcw,
  Send,
  Share2,
  Tags,
  Trash2,
  UserRoundPen,
  type LucideIcon,
} from 'lucide-react';
import { PERM } from '@/constants/permissions';
import type { BulkAction, PostStatus, StaffRow } from '@/types/community-admin';

/**
 * What can be done to a post, and from which list (docs/community-feed/
 * PLAN.md 6.5). The API checks every one of these again, for every post:
 * this only decides which buttons to show.
 */

export type ListAction =
  | 'publish'
  | 'schedule'
  | 'reschedule'
  | 'unschedule'
  | 'share'
  | 'pin'
  | 'unpin'
  | 'top'
  | 'publisher'
  | 'labels'
  | 'close'
  | 'reopen'
  | 'copy'
  | 'archive'
  | 'unarchive'
  | 'restore'
  | 'trash'
  | 'delete';

interface ActionSpec {
  label: string;
  icon: LucideIcon;
  /** The lists it's in */
  on: PostStatus[];
  permission: string;
  /** Its name in the API, when it can be done to several posts at once */
  bulk?: BulkAction;
  /** Whether it fits this post as it is now */
  fits?: (row: StaffRow) => boolean;
  danger?: boolean;
}

const live = (row: StaffRow): boolean => row.publishedAt !== null;
const NOT_IN_TRASH: PostStatus[] = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'];

/** In the order they're shown */
export const ACTIONS: Record<ListAction, ActionSpec> = {
  publish: {
    label: 'Publish',
    icon: Send,
    on: ['DRAFT', 'SCHEDULED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'publish',
  },
  schedule: {
    label: 'Schedule',
    icon: CalendarClock,
    on: ['DRAFT'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'schedule',
  },
  reschedule: {
    label: 'Change time',
    icon: CalendarClock,
    on: ['SCHEDULED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'reschedule',
  },
  unschedule: {
    label: 'Unschedule',
    icon: CalendarX2,
    on: ['SCHEDULED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'unschedule',
  },
  share: {
    label: 'Share kit',
    icon: Share2,
    on: ['PUBLISHED'],
    permission: PERM.COMMUNITY_POSTS_VIEW,
  },
  pin: {
    label: 'Pin to the top',
    icon: Pin,
    on: ['PUBLISHED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    fits: (row) => !row.post.pinned && !row.post.closed,
  },
  unpin: {
    label: 'Unpin',
    icon: PinOff,
    on: ['PUBLISHED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    fits: (row) => row.post.pinned,
  },
  top: {
    label: 'Move to top',
    icon: ArrowUpToLine,
    on: ['PUBLISHED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    fits: (row) => !row.post.closed,
  },
  publisher: {
    label: 'Change publisher',
    icon: UserRoundPen,
    on: NOT_IN_TRASH,
    // Or their own post, with `create`: each row says (`canEdit`)
    permission: PERM.COMMUNITY_POSTS_EDIT,
    bulk: 'publisher',
  },
  labels: {
    label: 'Change labels',
    icon: Tags,
    on: NOT_IN_TRASH,
    permission: PERM.COMMUNITY_POSTS_EDIT,
    bulk: 'labels',
  },
  close: {
    label: 'Close',
    icon: Lock,
    on: ['PUBLISHED', 'ARCHIVED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'close',
    fits: (row) => live(row) && !row.post.closed,
  },
  reopen: {
    label: 'Reopen',
    icon: LockOpen,
    on: ['PUBLISHED', 'ARCHIVED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'reopen',
    fits: (row) => live(row) && row.post.closed,
  },
  copy: {
    label: 'Copy as a new draft',
    icon: Copy,
    on: NOT_IN_TRASH,
    permission: PERM.COMMUNITY_POSTS_CREATE,
  },
  archive: {
    label: 'Archive',
    icon: Archive,
    on: ['DRAFT', 'SCHEDULED', 'PUBLISHED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'archive',
  },
  unarchive: {
    label: 'Unarchive',
    icon: ArchiveRestore,
    on: ['ARCHIVED'],
    permission: PERM.COMMUNITY_POSTS_PUBLISH,
    bulk: 'unarchive',
  },
  restore: {
    label: 'Restore',
    icon: RotateCcw,
    on: ['TRASHED'],
    permission: PERM.COMMUNITY_POSTS_DELETE,
    bulk: 'restore',
  },
  trash: {
    label: 'Delete',
    icon: Trash2,
    on: NOT_IN_TRASH,
    permission: PERM.COMMUNITY_POSTS_DELETE,
    bulk: 'trash',
    danger: true,
  },
  delete: {
    label: 'Delete for good',
    icon: Trash2,
    on: ['TRASHED'],
    permission: PERM.COMMUNITY_POSTS_DELETE,
    bulk: 'delete',
    danger: true,
  },
};

const ALL = Object.keys(ACTIONS) as ListAction[];

/** What an action is called in a list: a scheduled post is published now. */
export const actionLabel = (action: ListAction, status: PostStatus): string =>
  action === 'publish' && status === 'SCHEDULED' ? 'Publish now' : ACTIONS[action].label;

type Can = (permission: string) => boolean;

/** Changing a live or scheduled post changes what goes out, so it needs `publish` too. */
const mayChange = (row: StaffRow, can: Can): boolean =>
  row.canEdit &&
  (row.status === 'DRAFT' || row.status === 'ARCHIVED' || can(PERM.COMMUNITY_POSTS_PUBLISH));

/** What this person can do to this post now. */
export function actionsFor(row: StaffRow, can: Can): ListAction[] {
  return ALL.filter((action) => {
    const { on, permission, fits } = ACTIONS[action];
    if (!on.includes(row.status) || (fits && !fits(row))) return false;
    return action === 'publisher' || action === 'labels' ? mayChange(row, can) : can(permission);
  });
}

/** What this person can do to several posts in a list. */
export function bulkActionsFor(status: PostStatus, can: Can): ListAction[] {
  return ALL.filter((action) => {
    const { on, permission, bulk } = ACTIONS[action];
    if (!bulk || !on.includes(status)) return false;
    // With `create`, some of them may be their own posts
    const own = action === 'publisher' || action === 'labels';
    return can(permission) || (own && can(PERM.COMMUNITY_POSTS_CREATE));
  });
}

/** What's said once it's done: "archived", "3 posts archived" */
export const DONE: Record<Exclude<ListAction, 'share' | 'copy'>, string> = {
  publish: 'published',
  schedule: 'scheduled',
  reschedule: 'given a new time',
  unschedule: 'moved to Drafts',
  pin: 'pinned',
  unpin: 'unpinned',
  top: 'moved to the top',
  publisher: 'given the new publisher',
  labels: 'given the new labels',
  close: 'closed',
  reopen: 'reopened',
  archive: 'archived',
  unarchive: 'unarchived',
  restore: 'restored',
  trash: 'moved to Trash',
  delete: 'deleted for good',
};

/** What's said while it's being done: "Archiving posts" */
export const DOING: Partial<Record<ListAction, string>> = {
  publish: 'Publishing',
  schedule: 'Scheduling',
  reschedule: 'Changing the times of',
  unschedule: 'Unscheduling',
  publisher: 'Changing the publisher of',
  labels: 'Changing the labels of',
  close: 'Closing',
  reopen: 'Reopening',
  archive: 'Archiving',
  unarchive: 'Unarchiving',
  restore: 'Restoring',
  trash: 'Deleting',
  delete: 'Deleting',
};

/** The action that takes one back */
export const UNDO: Partial<Record<ListAction, 'unarchive' | 'archive' | 'restore'>> = {
  archive: 'unarchive',
  unarchive: 'archive',
  trash: 'restore',
};
