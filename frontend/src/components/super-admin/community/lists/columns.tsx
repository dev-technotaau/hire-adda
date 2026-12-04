'use client';

import type { ReactNode } from 'react';
import PostThumb from '@/components/community/PostThumb';
import type { DataTableColumn } from '@/components/ui/data-table';
import Checkbox from '@/components/ui/Checkbox';
import Tooltip from '@/components/ui/Tooltip';
import type { BulkSelect } from '@/hooks/use-bulk-select';
import { postNumber } from '@/lib/community/format';
import { dateTimeLabel, shortDate } from '@/lib/community/india-time';
import type { ListSort, PostStatus, StaffRow } from '@/types/community-admin';
import { channelsText, contactsText, reasonsText } from './Counts';
import { RowActions, RowNote, RowTitle, StatusBadges } from './RowParts';
import type { PostActions } from './use-post-actions';

/** The lists as a table (docs/community-feed/PLAN.md 6.5). Staff choose its columns. */

const DATE: Record<PostStatus, { name: string; read: (row: StaffRow) => string | null }> = {
  DRAFT: { name: 'Saved', read: (row) => row.updatedAt },
  SCHEDULED: { name: 'Goes out', read: (row) => row.scheduledAt },
  PUBLISHED: { name: 'Published', read: (row) => row.feedAt ?? row.publishedAt },
  ARCHIVED: { name: 'Archived', read: (row) => row.archivedAt },
  TRASHED: { name: 'Deleted', read: (row) => row.trashedAt },
};

/** What a list's own date is called, in its table, sorting and filters */
export const dateName = (status: PostStatus): string => DATE[status].name;

const NONE = (
  <span className="text-[var(--text-muted)]">
    <span aria-hidden="true">–</span>
    <span className="sr-only">None</span>
  </span>
);

const words = (text: string | null | undefined): ReactNode =>
  text ? (
    <span dir="auto" className="[overflow-wrap:anywhere]">
      {text}
    </span>
  ) : (
    NONE
  );

const time = (at: string | null): ReactNode =>
  at ? <span className="whitespace-nowrap">{dateTimeLabel(at)}</span> : NONE;

/** Only posts that have been live have counts: a dash isn't the same as 0. */
function count(
  id: string,
  name: string,
  sortKey: ListSort,
  read: (row: StaffRow) => number,
  opts: { more?: (row: StaffRow) => string; hidden?: boolean } = {},
): DataTableColumn<StaffRow> {
  return {
    id,
    header: name,
    type: 'number',
    sortKey,
    defaultHidden: opts.hidden,
    headerClassName: 'text-right',
    cellClassName: 'text-right tabular-nums',
    cell: (row) => {
      if (row.publishedAt === null) return NONE;
      const value = read(row).toLocaleString('en-IN');
      const more = opts.more?.(row);
      return more ? (
        <Tooltip content={more} inline>
          <span className="underline decoration-dotted underline-offset-4">
            {value}
            <span className="sr-only">: {more}</span>
          </span>
        </Tooltip>
      ) : (
        value
      );
    },
  };
}

const text = (
  id: string,
  header: string,
  read: (row: StaffRow) => string | null | undefined,
  hidden = true,
): DataTableColumn<StaffRow> => ({
  id,
  header,
  defaultHidden: hidden,
  cellClassName: 'min-w-36 max-w-64',
  cell: (row) => words(read(row)),
});

const placesOf = (row: StaffRow): string =>
  [
    ...new Set(
      [row.post.place, ...(row.post.requirement?.roles.flatMap((r) => r.places) ?? [])].filter(
        Boolean,
      ),
    ),
  ].join(', ');

const COUNTS: DataTableColumn<StaffRow>[] = [
  count('views', 'Views', 'views', (r) => r.counts.views),
  count('visitors', 'Visitors', 'visitors', (r) => r.counts.visitors),
  count('useful', 'Useful', 'useful', (r) => r.counts.useful),
  count('notUseful', 'Not useful', 'notUseful', (r) => r.counts.notUseful, {
    more: (r) => reasonsText(r.counts),
  }),
  text('reasons', 'Why not useful', (r) => reasonsText(r.counts)),
  count('shares', 'Shares', 'shares', (r) => r.counts.shares, {
    more: (r) => channelsText(r.counts),
  }),
  count('shareOpens', 'Shared link opens', 'shareOpens', (r) => r.counts.shareOpens, {
    hidden: true,
  }),
  text('channels', 'Shares by channel', (r) => channelsText(r.counts)),
  count('contacts', 'Contact taps', 'contacts', (r) => r.counts.contacts, {
    more: (r) => contactsText(r.counts),
  }),
  count('calls', 'Calls', 'calls', (r) => r.counts.calls, { hidden: true }),
  count('whatsapps', 'WhatsApp taps', 'whatsapps', (r) => r.counts.whatsapps, {
    hidden: true,
  }),
  count('emails', 'Emails', 'emails', (r) => r.counts.emails, { hidden: true }),
  count('applies', 'Apply clicks', 'applies', (r) => r.counts.applies),
  count('links', 'Link clicks', 'links', (r) => r.counts.links),
  count('votes', 'Poll voters', 'votes', (r) => r.counts.votes, { hidden: true }),
  count('reports', 'Reports', 'reports', (r) => r.counts.reports, {
    more: (r) =>
      r.counts.openReports > 0 ? `${r.counts.openReports.toLocaleString('en-IN')} open` : '',
  }),
];

export function listColumns({
  status,
  selection,
  actions,
}: {
  status: PostStatus;
  /** Null: there's nothing to do to several posts */
  selection: BulkSelect | null;
  actions: PostActions;
}): DataTableColumn<StaffRow>[] {
  const date = DATE[status];
  const columns: DataTableColumn<StaffRow>[] = [];

  if (selection) {
    columns.push({
      id: 'select',
      label: 'Select',
      pin: 'start',
      exportable: false,
      headerClassName: 'w-10 pr-0',
      cellClassName: 'w-10 pr-0 align-top',
      header: ({ rows }) => {
        const ids = rows.map((row) => row.id);
        return (
          <Checkbox
            checked={selection.allOnPage(ids)}
            indeterminate={selection.someOnPage(ids)}
            onChange={(e) => selection.setPage(ids, e.target.checked)}
            aria-label="Select every post on this page"
            labelClassName="-m-2 p-2"
          />
        );
      },
      cell: (row) => (
        <Checkbox
          checked={selection.isSelected(row.id)}
          onChange={() => selection.toggle(row.id)}
          aria-label={`Select ${postNumber(row.number)}`}
          labelClassName="-m-2 p-2"
        />
      ),
    });
  }

  columns.push(
    {
      id: 'number',
      header: 'Number',
      type: 'number',
      sortKey: 'number',
      cellClassName: 'whitespace-nowrap tabular-nums align-top',
      cell: (row) => postNumber(row.number),
    },
    {
      id: 'post',
      header: 'Post',
      hideable: false,
      cellClassName: 'min-w-72 max-w-md align-top',
      cell: (row) => (
        <div className="flex items-start gap-3">
          <PostThumb post={row.post} sizes="56px" className="h-14 w-14 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <RowTitle
              row={row}
              className="line-clamp-2 font-medium [overflow-wrap:anywhere] text-[var(--text)]"
            >
              {row.post.title}
            </RowTitle>
            <div className="flex flex-wrap gap-1">
              <StatusBadges row={row} />
            </div>
            <RowNote row={row} />
          </div>
        </div>
      ),
    },
    text('company', 'Company', (r) =>
      r.post.requirement ? (r.post.requirement.company ?? 'Hidden') : null,
    ),
    text('publisher', 'Publisher', (r) => r.post.publisher.name, false),
    text('author', 'Written by', (r) => r.createdBy?.name, false),
    {
      id: 'date',
      header: date.name,
      type: 'date',
      sortKey: 'date',
      cell: (row) => time(date.read(row)),
    },
  );

  if (status === 'SCHEDULED') {
    columns.push(text('scheduledBy', 'Scheduled by', (r) => r.scheduledBy?.name, false));
  }
  if (status === 'PUBLISHED') {
    columns.push(text('publishedBy', 'Published by', (r) => r.publishedBy?.name));
  }
  if (status === 'ARCHIVED' || status === 'TRASHED') {
    columns.push({
      id: 'published',
      header: 'Published',
      cell: (row) => time(row.publishedAt),
    });
  }
  if (status === 'TRASHED') {
    columns.push({
      id: 'deletedOn',
      header: 'Gone for good after',
      cell: (row) =>
        row.deletedOn ? (
          <span className="whitespace-nowrap">{shortDate(row.deletedOn)}</span>
        ) : (
          NONE
        ),
    });
  }

  columns.push(
    {
      id: 'ends',
      header: 'Open until',
      type: 'date',
      sortKey: 'ends',
      sortDescFirst: false,
      defaultHidden: status === 'TRASHED',
      cell: (row) =>
        row.endsAt ? <span className="whitespace-nowrap">{shortDate(row.endsAt)}</span> : NONE,
    },
    {
      id: 'created',
      header: 'Created',
      type: 'date',
      sortKey: 'created',
      defaultHidden: true,
      cell: (row) => time(row.createdAt),
    },
    text('labels', 'Labels', (r) => r.post.labels.join(', ')),
    text('places', 'Places', placesOf),
    text('source', 'Source', (r) => r.source),
    text('batch', 'Bulk Post batch', (r) => r.batch?.name),
    text('notes', 'Private notes', (r) => r.notes),
  );

  // Drafts and scheduled posts have never been live
  if (status !== 'DRAFT' && status !== 'SCHEDULED') columns.push(...COUNTS);

  columns.push({
    id: 'actions',
    header: <span className="sr-only">Actions</span>,
    label: 'Actions',
    pin: 'end',
    exportable: false,
    cellClassName: 'min-w-72',
    cell: (row) => <RowActions row={row} actions={actions} />,
  });
  return columns;
}
