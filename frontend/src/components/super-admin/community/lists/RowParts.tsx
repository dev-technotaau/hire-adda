'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Ellipsis, ExternalLink, Eye, Loader2, Pencil } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { buttonVariants } from '@/components/ui/Button';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { postNumber } from '@/lib/community/format';
import { dateTimeLabel, shortDate } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import type { Person, StaffRow } from '@/types/community-admin';
import ActionMenu, { type MenuAction } from '../ActionMenu';
import { ACTIONS, actionLabel, actionsFor } from './actions';
import type { PostActions } from './use-post-actions';

/** What the lists' cards, tables and the details page all show for a post. */

/**
 * A post's title in a list, which opens its details. Those need permission
 * to see posts, so it opens the editor for someone who only writes them.
 */
export function RowTitle({
  row,
  className,
  children,
}: {
  row: StaffRow;
  className?: string;
  children: ReactNode;
}) {
  const { can } = usePermissions();
  const { POST, EDIT } = ROUTES.SUPER_ADMIN.COMMUNITY;
  return (
    <Link
      href={can(PERM.COMMUNITY_POSTS_VIEW) ? POST(row.id) : EDIT(row.id)}
      dir="auto"
      className={cn(
        'focus-visible:ring-primary/50 rounded-sm hover:underline focus-visible:ring-2 focus-visible:outline-none',
        className,
      )}
    >
      {children}
    </Link>
  );
}

/** What's different about a post where it is now */
export function StatusBadges({ row }: { row: StaffRow }) {
  const { post, status } = row;
  return (
    <>
      <Badge size="sm" variant="info">
        {row.type === 'REQUIREMENT' ? 'Requirement' : 'Social post'}
      </Badge>
      {status === 'PUBLISHED' && !post.closed && !row.hiddenByReportsAt && (
        <Badge size="sm" variant="success">
          Live
        </Badge>
      )}
      {post.closed && row.publishedAt && <Badge size="sm">Closed</Badge>}
      {post.pinned && (
        <Badge size="sm" variant="secondary">
          Pinned
        </Badge>
      )}
      {row.hiddenByReportsAt && (
        <Badge size="sm" variant="error">
          Hidden after reports
        </Badge>
      )}
      {row.scheduleProblem && (
        <Badge size="sm" variant="error">
          {row.scheduleProblem === 'MISSED' ? 'Missed' : 'Failed'}
        </Badge>
      )}
      {row.pending && (
        <Badge size="sm" variant="warning">
          Changes not updated yet
        </Badge>
      )}
      {row.counts.openReports > 0 && (
        <Badge size="sm" variant="error">
          {`${row.counts.openReports} open ${row.counts.openReports === 1 ? 'report' : 'reports'}`}
        </Badge>
      )}
    </>
  );
}

const by = (person: Person | null): string => (person ? ` by ${person.name}` : '');

/** When it got to the list it's in, and who did it */
export function whenText(row: StaffRow): string {
  switch (row.status) {
    case 'DRAFT':
      return `Saved ${dateTimeLabel(row.updatedAt)}${by(row.updatedBy)}`;
    case 'SCHEDULED':
      return row.scheduledAt
        ? `Goes out ${dateTimeLabel(row.scheduledAt)}${row.scheduledBy ? `, scheduled${by(row.scheduledBy)}` : ''}`
        : 'No time set';
    case 'PUBLISHED':
      return row.repostedAt
        ? `Reposted ${dateTimeLabel(row.repostedAt)}, first published ${shortDate(row.publishedAt as string)}${by(row.publishedBy)}`
        : `Published ${dateTimeLabel(row.publishedAt as string)}${by(row.publishedBy)}`;
    case 'ARCHIVED':
      return `Archived${row.archivedAt ? ` ${dateTimeLabel(row.archivedAt)}` : ''}${
        row.publishedAt ? `, first published ${shortDate(row.publishedAt)}` : ', never published'
      }`;
    case 'TRASHED':
      return `Deleted${row.trashedAt ? ` ${dateTimeLabel(row.trashedAt)}` : ''}${
        row.deletedOn ? `, gone for good after ${shortDate(row.deletedOn)}` : ''
      }`;
  }
}

/** Its end date, source, batch and writer, when it has them */
export function moreText(row: StaffRow): string[] {
  const more: string[] = [];
  if (row.endsAt && !row.post.closed) more.push(`Open until ${shortDate(row.endsAt)}`);
  if (row.post.closed && row.archiveDueAt && row.status === 'PUBLISHED') {
    more.push(`Moves to Archive ${shortDate(row.archiveDueAt)}`);
  }
  if (row.createdBy) more.push(`Written${by(row.createdBy)}`);
  if (row.source) more.push(`From ${row.source}`);
  if (row.batch) more.push(`Batch: ${row.batch.name}`);
  return more;
}

/** Why a scheduled post didn't go out */
export function RowNote({ row, className }: { row: StaffRow; className?: string }) {
  if (row.status !== 'SCHEDULED' || !row.scheduleProblem) return null;
  const note =
    row.scheduleNote ??
    (row.scheduleProblem === 'MISSED'
      ? 'Its time passed while the server was down. Publish it now, or give it a new time.'
      : 'It couldn’t be published.');
  return (
    <p
      className={cn(
        'rounded-lg bg-red-50 px-3 py-2 text-sm [overflow-wrap:anywhere] text-red-950',
        className,
      )}
    >
      {note}
    </p>
  );
}

/** A post's main buttons, with the rest in a menu */
export function RowActions({
  row,
  actions,
  details = true,
}: {
  row: StaffRow;
  actions: PostActions;
  /** A link to its details page, from the lists */
  details?: boolean;
}) {
  const { can } = usePermissions();
  const { COMMUNITY } = ROUTES.SUPER_ADMIN;
  const name = postNumber(row.number);
  const working = actions.busy === row.id;
  const target = { status: row.status, ids: [row.id], rows: [row] };
  const link = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'min-h-11 sm:min-h-9');

  const items = actionsFor(row, can).map((action, at): MenuAction => {
    const { icon, danger } = ACTIONS[action];
    return {
      key: action,
      label: actionLabel(action, row.status),
      icon,
      danger,
      apart: danger && at > 0,
      run: () => actions.start(action, target),
    };
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {details && can(PERM.COMMUNITY_POSTS_VIEW) && (
        <Link href={COMMUNITY.POST(row.id)} className={link}>
          <Eye className="h-4 w-4 shrink-0" aria-hidden="true" /> Details
          <span className="sr-only"> of {name}</span>
        </Link>
      )}
      {row.canEdit &&
        row.status !== 'TRASHED' &&
        (can(PERM.COMMUNITY_POSTS_CREATE) || can(PERM.COMMUNITY_POSTS_EDIT)) && (
          <Link href={COMMUNITY.EDIT(row.id)} className={link}>
            <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" /> Edit
            <span className="sr-only"> {name}</span>
          </Link>
        )}
      {row.status === 'PUBLISHED' && row.url && (
        <a href={row.url} target="_blank" rel="noopener noreferrer" className={link}>
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /> View
          <span className="sr-only"> {name} on the site (opens in a new tab)</span>
        </a>
      )}
      {items.length > 0 && (
        <ActionMenu
          label={`More for ${name}`}
          items={items}
          disabled={working || actions.running}
          busy={working}
          className={link}
        >
          {working ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Ellipsis className="h-4 w-4" aria-hidden="true" />
          )}
          More
        </ActionMenu>
      )}
    </div>
  );
}
