import { PERM } from '@/constants/permissions';
import type { PostStatus, StaffRow } from '@/types/community-admin';
import { eventName, eventNote } from '../../details/names';
import {
  ACTIONS,
  actionLabel,
  actionsFor,
  bulkActionsFor,
  DOING,
  DONE,
  type ListAction,
} from '../actions';
import { channelsText, contactsText, reasonsText } from '../Counts';
import { readSort, sortOptions, sortValue } from '../sorting';
import { readFilters } from '../use-post-list';

/** The lists' buttons, sorting and filters (docs/community-feed/PLAN.md 6.5). */

const everything = () => true;
const only =
  (...keys: string[]) =>
  (key: string) =>
    keys.includes(key);

const row = (
  status: PostStatus,
  {
    pinned = false,
    closed = false,
    live = status !== 'DRAFT' && status !== 'SCHEDULED',
    canEdit = true,
  } = {},
): StaffRow =>
  ({
    status,
    canEdit,
    publishedAt: live ? '2026-11-30T04:00:00.000Z' : null,
    post: { pinned, closed },
  }) as unknown as StaffRow;

describe('what each list can do (the table in 6.5)', () => {
  const ONE: Array<[string, StaffRow, ListAction[]]> = [
    [
      'Feed',
      row('PUBLISHED'),
      ['share', 'pin', 'top', 'publisher', 'labels', 'close', 'copy', 'archive', 'trash'],
    ],
    [
      'Feed, pinned',
      row('PUBLISHED', { pinned: true }),
      ['share', 'unpin', 'top', 'publisher', 'labels', 'close', 'copy', 'archive', 'trash'],
    ],
    [
      'Feed, closed',
      row('PUBLISHED', { closed: true }),
      ['share', 'publisher', 'labels', 'reopen', 'copy', 'archive', 'trash'],
    ],
    [
      'Drafts',
      row('DRAFT'),
      ['publish', 'schedule', 'publisher', 'labels', 'copy', 'archive', 'trash'],
    ],
    [
      'Scheduled',
      row('SCHEDULED'),
      ['publish', 'reschedule', 'unschedule', 'publisher', 'labels', 'copy', 'archive', 'trash'],
    ],
    ['Archive', row('ARCHIVED'), ['publisher', 'labels', 'close', 'copy', 'unarchive', 'trash']],
    [
      'Archive, closed',
      row('ARCHIVED', { closed: true }),
      ['publisher', 'labels', 'reopen', 'copy', 'unarchive', 'trash'],
    ],
    [
      // It was archived from Drafts: there's nothing to close
      'Archive, never published',
      row('ARCHIVED', { live: false }),
      ['publisher', 'labels', 'copy', 'unarchive', 'trash'],
    ],
    ['Trash', row('TRASHED'), ['restore', 'delete']],
  ];

  it.each(ONE)('%s: one post', (_name, post, expected) => {
    expect(actionsFor(post, everything)).toEqual(expected);
  });

  const MANY: Array<[PostStatus, ListAction[]]> = [
    ['PUBLISHED', ['publisher', 'labels', 'close', 'reopen', 'archive', 'trash']],
    ['DRAFT', ['publish', 'schedule', 'publisher', 'labels', 'archive', 'trash']],
    [
      'SCHEDULED',
      ['publish', 'reschedule', 'unschedule', 'publisher', 'labels', 'archive', 'trash'],
    ],
    ['ARCHIVED', ['publisher', 'labels', 'close', 'reopen', 'unarchive', 'trash']],
    ['TRASHED', ['restore', 'delete']],
  ];

  it.each(MANY)('%s: several posts', (status, expected) => {
    expect(bulkActionsFor(status, everything)).toEqual(expected);
  });

  it('says what happened, and what is happening, for each', () => {
    for (const [action, { bulk }] of Object.entries(ACTIONS) as Array<
      [ListAction, (typeof ACTIONS)[ListAction]]
    >) {
      if (action !== 'share' && action !== 'copy') expect(DONE[action]).toBeTruthy();
      if (bulk) expect(DOING[action]).toBeTruthy();
    }
  });

  it('publishes a scheduled post now', () => {
    expect(actionLabel('publish', 'SCHEDULED')).toBe('Publish now');
    expect(actionLabel('publish', 'DRAFT')).toBe('Publish');
  });
});

describe('only what someone may do', () => {
  it('shows nothing to someone who can only look', () => {
    const look = only(PERM.COMMUNITY_POSTS_VIEW);
    expect(actionsFor(row('DRAFT', { canEdit: false }), look)).toEqual([]);
    expect(actionsFor(row('PUBLISHED', { canEdit: false }), look)).toEqual(['share']);
    expect(bulkActionsFor('PUBLISHED', look)).toEqual([]);
  });

  it('lets a writer change their own draft, but not a live post', () => {
    const writer = only(PERM.COMMUNITY_POSTS_VIEW, PERM.COMMUNITY_POSTS_CREATE);
    expect(actionsFor(row('DRAFT'), writer)).toEqual(['publisher', 'labels', 'copy']);
    expect(actionsFor(row('PUBLISHED'), writer)).toEqual(['share', 'copy']);
    expect(actionsFor(row('DRAFT', { canEdit: false }), writer)).toEqual(['copy']);
    // Some of the chosen posts may be theirs; the API skips the rest
    expect(bulkActionsFor('DRAFT', writer)).toEqual(['publisher', 'labels']);
  });

  it('needs its own permission to delete', () => {
    const publisher = only(
      PERM.COMMUNITY_POSTS_VIEW,
      PERM.COMMUNITY_POSTS_EDIT,
      PERM.COMMUNITY_POSTS_PUBLISH,
    );
    expect(actionsFor(row('PUBLISHED'), publisher)).not.toContain('trash');
    expect(bulkActionsFor('TRASHED', publisher)).toEqual([]);
  });
});

describe('sorting', () => {
  it("starts with each list's usual order, which needs nothing in the address", () => {
    expect(sortOptions('PUBLISHED', '')[0]).toEqual({ value: '', label: 'Newest first' });
    expect(sortOptions('SCHEDULED', '')[0]).toEqual({ value: '', label: 'Next to go out' });
    expect(sortValue({ sortBy: 'date', sortOrder: 'desc' }, 'PUBLISHED')).toBe('');
    expect(sortValue({ sortBy: 'date', sortOrder: 'asc' }, 'SCHEDULED')).toBe('');
    expect(sortValue({ sortBy: 'date', sortOrder: 'desc' }, 'SCHEDULED')).toBe('date:desc');
    expect(sortValue({ sortBy: 'anything', sortOrder: 'desc' }, 'PUBLISHED')).toBe('');
  });

  it('offers every count where posts have been live, and none elsewhere', () => {
    const values = (status: PostStatus) => sortOptions(status, '').map((o) => o.value);
    for (const count of [
      'views',
      'visitors',
      'useful',
      'notUseful',
      'shares',
      'shareOpens',
      'contacts',
      'calls',
      'whatsapps',
      'emails',
      'applies',
      'links',
      'votes',
      'reports',
    ]) {
      expect(values('PUBLISHED')).toContain(`${count}:desc`);
      expect(values('ARCHIVED')).toContain(`${count}:desc`);
      expect(values('DRAFT')).not.toContain(`${count}:desc`);
    }
  });

  it("shows a table heading's other way round too", () => {
    expect(sortOptions('PUBLISHED', 'views:asc')).toContainEqual({
      value: 'views:asc',
      label: 'Fewest views',
    });
    expect(readSort('views:asc')).toEqual({ sortBy: 'views', sortOrder: 'asc' });
    expect(readSort('')).toBeNull();
    expect(readSort('views:sideways')).toBeNull();
  });
});

describe('filters in the address', () => {
  it('reads the ones it knows, and leaves out anything else', () => {
    const id = '3f2b8c1e-7a45-4d0e-9b61-5f0c2a7d8e90';
    expect(
      readFilters(
        new URLSearchParams({
          type: 'REQUIREMENT',
          label: ' Urgent ',
          media: 'yes',
          author: id,
          from: '2026-11-01',
          batch: 'not-an-id',
          open: 'maybe',
          to: 'yesterday',
          other: 'x',
        }),
      ),
    ).toEqual({
      type: 'REQUIREMENT',
      label: 'Urgent',
      media: 'yes',
      author: id,
      from: '2026-11-01',
    });
    expect(readFilters(new URLSearchParams('type=EVERYTHING'))).toEqual({});
  });
});

describe('what the counts are made of', () => {
  const counts = {
    reasons: { EXPIRED: 2, NONE: 1, NO_REPLY: 0 },
    channels: {
      WHATSAPP: { shares: 12, opens: 30 },
      QR: { shares: 0, opens: 4 },
      COPY_LINK: { shares: 0, opens: 0 },
    },
    calls: 5,
    whatsapps: 0,
    emails: 1,
  } as unknown as Parameters<typeof reasonsText>[0];

  it('names each reason, channel and kind of tap that has any', () => {
    expect(reasonsText(counts)).toBe('It has expired 2, No reason given 1');
    expect(contactsText(counts)).toBe('Call 5, Email 1');
  });

  it("counts only opens for the share kit's own links", () => {
    expect(channelsText(counts)).toBe('WhatsApp 12 (30 opened), Share kit’s QR code (4 opened)');
  });
});

describe("a post's history", () => {
  const event = (action: string, details = {}, reason: string | null = null) => ({
    action,
    label: 'From the audit log',
    at: '2026-11-30T04:00:00.000Z',
    by: null,
    reason,
    details,
  });

  it('says what happened, in India time', () => {
    const held = event('COMMUNITY_POST_SCHEDULE_HELD', {
      problem: 'MISSED',
      for: '2026-12-01T04:00:00.000Z',
    });
    expect(eventName(held)).toBe('Didn’t go out');
    expect(eventNote(held)).toContain('1 Dec, 9:30 AM');
    expect(eventNote(held)).toContain('too late');
    expect(eventNote(event('COMMUNITY_POST_UPDATED', { changed: ['headline', 'roles'] }))).toBe(
      'Headline, Roles',
    );
    expect(
      eventNote(event('COMMUNITY_POST_CHECK_OVERRIDDEN', {}, 'The fee goes to the college')),
    ).toBe('Reason: The fee goes to the college');
    expect(eventNote(event('COMMUNITY_POST_UNARCHIVED', { to: 'PUBLISHED' }))).toBe('To Feed');
  });

  it("uses the audit log's name for anything new", () => {
    expect(eventName(event('COMMUNITY_SOMETHING_NEW'))).toBe('From the audit log');
  });
});
