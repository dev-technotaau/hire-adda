'use client';

import Link from 'next/link';
import { Download, ListRestart, Trash2 } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ProgressBar from '@/components/ui/ProgressBar';
import { confirmDialog } from '@/components/ui/dialog-service';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { exactTime } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityBulk } from '@/services/community-bulk.service';
import type { PostStatus } from '@/types/community-admin';
import type { Batch, ItemStatus } from '@/types/community-bulk';
import { LISTS } from '../BackToList';
import Notice from '../editor/Notice';
import { many } from './names';
import { useRowsToFix, type BatchState } from './use-batch';

/** How a batch is going, how it went, and what can still be done (PLAN.md 6.7). */

/** In the order its posts' lists are in the sidebar */
const WHERE: PostStatus[] = ['PUBLISHED', 'SCHEDULED', 'DRAFT', 'ARCHIVED', 'TRASHED'];

const sum = (batch: Batch, ...statuses: ItemStatus[]): number =>
  statuses.reduce((n, status) => n + (batch.counts[status] ?? 0), 0);

/** While its posts are being made to check, or being posted */
export function Working({ batch }: { batch: Batch }) {
  const reading = batch.status === 'READING';
  const left = batch.choices?.action.mode === 'DRAFTS' ? batch.toPost.drafts : batch.toPost.publish;
  const done = reading ? batch.reading.done : batch.handled;
  const total = reading ? batch.reading.total : done + left;
  return (
    <Card>
      <div className="space-y-3" role="status">
        <h2 className="text-base font-semibold text-[var(--text)]">
          {reading ? 'Getting the posts ready to check' : 'Posting'}
        </h2>
        <ProgressBar value={total > 0 ? (done / total) * 100 : 0} />
        <p className="text-sm text-[var(--text)]">
          {total > 0
            ? `${done.toLocaleString('en-IN')} of ${many(total, 'post')} done`
            : 'Starting…'}
        </p>
        <p className="text-sm text-[var(--text-secondary)]">
          You can leave this page. It carries on, and{' '}
          {reading ? 'the posts will be here when you’re back.' : 'we’ll tell you when it’s done.'}
        </p>
      </div>
    </Card>
  );
}

function Count({ label, count, tone }: { label: string; count: number; tone: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] px-4 py-3">
      <dt className="text-sm text-[var(--text-secondary)]">{label}</dt>
      <dd className={cn('text-2xl font-bold tabular-nums', tone)}>
        {count.toLocaleString('en-IN')}
      </dd>
    </div>
  );
}

export default function Results({ state, batch }: { state: BatchState; batch: Batch }) {
  const { can } = usePermissions();
  const { act, busy } = state;
  const { id, status, posts, undo, clearedAt } = batch;
  const { download, downloading } = useRowsToFix(id);

  const made = sum(batch, 'CREATED');
  const failed = sum(batch, 'FAILED');
  const rest = sum(batch, 'READY', 'NEEDS_FIX', 'DUPLICATE', 'BLOCKED', 'SKIPPED');
  const toFix = clearedAt ? 0 : sum(batch, 'FAILED', 'NEEDS_FIX', 'BLOCKED');
  const anyItems = made + failed + rest > 0;
  const live = WHERE.filter((s) => s !== 'TRASHED').reduce((n, s) => n + (posts[s] ?? 0), 0);
  const ended = status !== 'UNDONE';
  // There's something to post, or files to carry on with
  const canOpen =
    ended &&
    !clearedAt &&
    (anyItems
      ? sum(batch, 'READY', 'NEEDS_FIX', 'DUPLICATE', 'FAILED', 'BLOCKED') > 0
      : batch.sources.length > 0);

  const onUndo = async () => {
    const sure = await confirmDialog({
      title: `Move ${many(live, 'post')} to Trash?`,
      message:
        'This includes any that have been changed or published since. Visitors won’t see them any more. You can restore them from Trash one by one, but the batch can’t be opened again.',
      confirmLabel: 'Move to Trash',
      variant: 'danger',
    });
    if (sure) void act(() => communityBulk.undo(id));
  };

  return (
    <div className="space-y-4">
      {status === 'FAILED' && (
        <Notice tone="red" title="This batch stopped before it finished">
          {batch.error}
        </Notice>
      )}
      {status === 'UNDONE' && (
        <Notice
          tone="blue"
          title={
            undo?.done === false
              ? 'Moving its posts to Trash'
              : live > 0
                ? `${many(live, 'of its posts', 'of its posts')} ${live === 1 ? 'is' : 'are'} still there`
                : 'Its posts are in Trash'
          }
        >
          {undo?.done === false
            ? `${many(live, 'post')} left. It carries on if you leave this page.`
            : live > 0
              ? 'They’ve been restored since, or couldn’t be moved.'
              : `${undo?.by?.name ?? 'Someone'} undid this batch. Posts in Trash can be restored until they’re deleted for good.`}
        </Notice>
      )}

      <Card>
        <div className="space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">How it went</h2>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
              {[
                batch.finishedAt &&
                  `${status === 'CANCELLED' ? 'Cancelled' : 'Ended'} ${exactTime(batch.finishedAt)}`,
                clearedAt && 'What was read for it has been cleared, as it is after 30 days',
              ]
                .filter(Boolean)
                .join('. ')}
            </p>
          </div>
          {anyItems ? (
            <dl className="grid gap-3 sm:grid-cols-3">
              <Count
                label="Posts made"
                count={made}
                tone={made > 0 ? 'text-green-700' : 'text-[var(--text)]'}
              />
              <Count
                label="Couldn’t be posted"
                count={failed}
                tone={failed > 0 ? 'text-error' : 'text-[var(--text)]'}
              />
              <Count label="Not posted" count={rest} tone="text-[var(--text)]" />
            </dl>
          ) : (
            <p className="text-sm text-[var(--text)]">No posts were made.</p>
          )}

          {can(PERM.COMMUNITY_POSTS_VIEW) && WHERE.some((s) => (posts[s] ?? 0) > 0) && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[var(--text)]">Where its posts are now</h3>
              <ul className="flex flex-wrap gap-2">
                {WHERE.filter((s) => (posts[s] ?? 0) > 0).map((s) => (
                  <li key={s}>
                    <Link
                      href={`${LISTS[s].href}?batch=${id}`}
                      className={cn(
                        buttonVariants({ variant: 'outline', size: 'sm' }),
                        'min-h-11 sm:min-h-9',
                      )}
                    >
                      {LISTS[s].name}
                      <span className="tabular-nums">({posts[s]?.toLocaleString('en-IN')})</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(canOpen || toFix > 0 || (ended && live > 0)) && (
            <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
              {canOpen && (
                <Button
                  isLoading={busy}
                  leftIcon={<ListRestart className="h-4 w-4" />}
                  onClick={() => void act(() => communityBulk.again(id))}
                >
                  {anyItems ? 'Open it again for the rest' : 'Open it again'}
                </Button>
              )}
              {toFix > 0 && (
                <Button
                  variant="outline"
                  isLoading={downloading}
                  leftIcon={<Download className="h-4 w-4" />}
                  onClick={() => void download()}
                >
                  Download the rows to fix
                </Button>
              )}
              {ended && live > 0 && can(PERM.COMMUNITY_POSTS_DELETE) && (
                <Button
                  variant="outline"
                  disabled={busy}
                  className="text-error"
                  leftIcon={<Trash2 className="h-4 w-4" />}
                  onClick={() => void onUndo()}
                >
                  Undo: move its posts to Trash
                </Button>
              )}
            </div>
          )}
          {toFix > 0 && (
            <p className="text-sm text-[var(--text-secondary)]">
              Fix the rows in the file you download, then add it to a new batch. It says what went
              wrong with each.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
