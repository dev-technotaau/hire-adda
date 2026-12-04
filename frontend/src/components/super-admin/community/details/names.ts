import { dateTimeLabel, longDay } from '@/lib/community/india-time';
import { partNames } from '@/lib/community/post-content';
import type { PostEvent, PostStatus, PostVersion } from '@/types/community-admin';
import { LISTS } from '../BackToList';

/** How a post's history reads. Anything new falls back to its name in the audit log. */

const EVENTS: Record<string, string> = {
  COMMUNITY_POST_CREATED: 'Started',
  COMMUNITY_POST_SAVED: 'Draft saved',
  COMMUNITY_POST_UPDATED: 'Updated',
  COMMUNITY_POST_EDITS_DISCARDED: 'Changes discarded',
  COMMUNITY_POST_COPIED: 'Copied from another post',
  COMMUNITY_POST_PUBLISHED: 'Published',
  COMMUNITY_POST_PUBLISHED_ON_SCHEDULE: 'Published on schedule',
  COMMUNITY_POST_CHECK_OVERRIDDEN: 'Published past the money or ID check',
  COMMUNITY_POST_SCHEDULED: 'Scheduled',
  COMMUNITY_POST_RESCHEDULED: 'Time changed',
  COMMUNITY_POST_UNSCHEDULED: 'Unscheduled',
  COMMUNITY_POST_SCHEDULE_HELD: 'Didn’t go out',
  COMMUNITY_POST_ARCHIVED: 'Archived',
  COMMUNITY_POST_ARCHIVED_AUTOMATICALLY: 'Archived, after it had been closed for long enough',
  COMMUNITY_POST_UNARCHIVED: 'Unarchived',
  COMMUNITY_POST_CLOSED: 'Closed',
  COMMUNITY_POST_CLOSED_AUTOMATICALLY: 'Closed on its end date',
  COMMUNITY_POST_REOPENED: 'Reopened',
  COMMUNITY_POST_TRASHED: 'Moved to Trash',
  COMMUNITY_POST_RESTORED: 'Restored from Trash',
  COMMUNITY_POST_PINNED: 'Pinned',
  COMMUNITY_POST_UNPINNED: 'Unpinned',
  COMMUNITY_POST_MOVED_TO_TOP: 'Moved to the top',
  COMMUNITY_POST_PUBLISHER_CHANGED: 'Publisher changed',
  COMMUNITY_POST_LABELS_CHANGED: 'Labels changed',
  COMMUNITY_POST_VERSION_RESTORED: 'Earlier version restored',
  COMMUNITY_POLL_ENDED: 'Poll ended early',
  COMMUNITY_POLL_REOPENED: 'Poll opened again',
  COMMUNITY_DETAILS_REMOVED: 'Someone’s details removed',
};

export const eventName = (event: PostEvent): string => EVENTS[event.action] ?? event.label;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What else there is to say about it: a time, what changed, or why */
export function eventNote(event: PostEvent): string {
  const { details, reason } = event;
  const notes: string[] = [];
  const at = text(details.at);
  if (at) notes.push(`For ${dateTimeLabel(at)}`);
  const due = text(details.for);
  if (due) notes.push(`It was due ${dateTimeLabel(due)}`);
  if (details.problem === 'MISSED') notes.push('It was too late when the server was back');
  if (details.problem === 'FAILED') notes.push('It couldn’t be published');
  const endsOn = text(details.endsOn);
  if (endsOn) notes.push(`Until ${longDay(endsOn)}`);
  if (event.action === 'COMMUNITY_POST_COPIED' && text(details.from)) {
    notes.push(`From ${text(details.from)}`);
  }
  if (event.action === 'COMMUNITY_POST_VERSION_RESTORED' && details.version !== undefined) {
    notes.push(`Version ${String(details.version)}`);
  }
  const to = details.to as PostStatus | undefined;
  if (to && LISTS[to]) notes.push(`To ${LISTS[to].name}`);
  if (Array.isArray(details.changed) && details.changed.length > 0) {
    notes.push(partNames(details.changed.map(String)));
  }
  if (reason) notes.push(`Reason: ${reason}`);
  return notes.join('. ');
}

const VERSIONS: Record<string, string> = {
  CREATED: 'Started',
  SAVED: 'Saved',
  SCHEDULED: 'Scheduled',
  PUBLISHED: 'Published',
  UPDATED: 'Updated',
  RESTORED: 'Restored from an earlier version',
  REOPENED: 'Reopened with a new end date',
  PUBLISHER_CHANGED: 'Publisher changed',
  LABELS_CHANGED: 'Labels changed',
  DETAILS_REMOVED: 'Contact details removed',
};

export const versionName = (version: Pick<PostVersion, 'action'>): string =>
  VERSIONS[version.action] ?? 'Saved';
