'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, RotateCcw, SearchX, Square } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { useUrlNumber, useUrlParam } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { communityBulk } from '@/services/community-bulk.service';
import type { EditorSetup } from '@/types/community-admin';
import type { Batch, BatchItem, BatchItems, ItemStatus } from '@/types/community-bulk';
import PreviewPanel from '../editor/PreviewPanel';
import ItemCard from './ItemCard';
import { FIXED, ITEM_ORDER, ITEM_STATUS } from './names';
import { batchKey, itemsKey } from './use-batch';

/** A batch's posts, by how each is (docs/community-feed/PLAN.md 6.7). */

const PAGE_SIZE = 20;

const total = (batch: Batch): number =>
  ITEM_ORDER.reduce((n, status) => n + (batch.counts[status] ?? 0), 0);

export default function ItemList({
  batch,
  editor,
  checking,
}: {
  batch: Batch;
  /** For previews */
  editor: EditorSetup | undefined;
  /** They can be ticked and changed now */
  checking: boolean;
}) {
  const { id } = batch;
  const client = useQueryClient();
  const [status, setStatus] = useUrlParam<ItemStatus | ''>('show', '', ['', ...ITEM_ORDER]);
  const [page, setPage] = useUrlNumber('page', 1);
  const [previewing, setPreviewing] = useState<BatchItem | null>(null);
  const [ticking, setTicking] = useState(false);

  const counts = JSON.stringify(batch.counts);
  const query = [...itemsKey(id), status, page, batch.status, counts] as const;
  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: query,
    queryFn: ({ signal }) =>
      communityBulk.items(id, { page, pageSize: PAGE_SIZE, ...(status ? { status } : {}) }, signal),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const tabs: Array<{ value: ItemStatus | ''; label: string; count: number }> = [
    { value: '', label: 'All', count: total(batch) },
    ...ITEM_ORDER.filter((s) => (batch.counts[s] ?? 0) > 0 || s === status).map((value) => ({
      value,
      label: ITEM_STATUS[value].label,
      count: batch.counts[value] ?? 0,
    })),
  ];

  /** Tick some, or everything in this tab. They change straight away, then it's saved. */
  const tick = async (selected: boolean, item: BatchItem | null) => {
    setTicking(true);
    const changes = (row: BatchItem) =>
      item
        ? row.id === item.id
        : !row.made && !FIXED.has(row.status) && (row.status !== 'BLOCKED' || !selected);
    client.setQueryData<BatchItems>(
      query,
      (old) =>
        old && {
          ...old,
          rows: old.rows.map((row) => (changes(row) ? { ...row, selected } : row)),
        },
    );
    try {
      await communityBulk.select(id, {
        selected,
        ...(item ? { ids: [item.id] } : status ? { status } : {}),
      });
    } catch (err) {
      showToast.error(errorMessage(err, 'That couldn’t be saved. Please try again.'));
    }
    // What's ticked on the other pages and tabs has changed too
    await client.invalidateQueries({ queryKey: itemsKey(id) });
    await client.invalidateQueries({ queryKey: batchKey(id), exact: true });
    setTicking(false);
  };

  const canTickAll = checking && !FIXED.has(status as ItemStatus) && status !== 'BLOCKED';

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Which posts" className="flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={status === tab.value}
            onClick={() => {
              setStatus(tab.value);
              setPage(1);
            }}
            className={cn(
              'focus-visible:ring-primary/50 min-h-11 rounded-full border px-4 text-sm font-medium tabular-nums focus-visible:ring-2 focus-visible:outline-none sm:min-h-9',
              status === tab.value
                ? 'border-primary bg-primary text-white'
                : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--bg-secondary)]',
            )}
          >
            {tab.label} ({tab.count.toLocaleString('en-IN')})
          </button>
        ))}
      </div>

      {canTickAll && data && data.total > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="bg-white"
            disabled={ticking}
            leftIcon={<CheckCheck className="h-4 w-4" />}
            onClick={() => void tick(true, null)}
          >
            {status ? `Tick all ${data.total.toLocaleString('en-IN')}` : 'Tick all'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="bg-white"
            disabled={ticking}
            leftIcon={<Square className="h-4 w-4" />}
            onClick={() => void tick(false, null)}
          >
            Untick all
          </Button>
        </div>
      )}

      {!data && !error ? (
        <div role="status" className="space-y-3">
          <span className="sr-only">Loading the posts</span>
          <Skeleton variant="rect" height={140} />
          <Skeleton variant="rect" height={140} />
        </div>
      ) : !data ? (
        <Card>
          <div role="alert">
            <EmptyState
              icon={RotateCcw}
              title="The posts couldn’t be loaded"
              description={errorMessage(error, 'Check your connection, then try again.')}
              action={<Button onClick={() => void refetch()}>Try again</Button>}
            />
          </div>
        </Card>
      ) : data.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={SearchX}
            title={status ? `None are marked ${ITEM_STATUS[status].label}` : 'No posts'}
            description={status ? 'They may have changed since.' : undefined}
            action={
              status ? <Button onClick={() => setStatus('')}>Show all of them</Button> : undefined
            }
          />
        </Card>
      ) : (
        <div
          aria-busy={isPlaceholderData}
          className={cn('space-y-4 transition-opacity', isPlaceholderData && 'opacity-60')}
        >
          <ul className="grid gap-4 2xl:grid-cols-2">
            {data.rows.map((item) => (
              <li key={item.id} className="min-w-0">
                <ItemCard
                  item={item}
                  batchId={id}
                  checking={checking}
                  disabled={ticking}
                  onTick={(selected) => void tick(selected, item)}
                  onPreview={() => setPreviewing(item)}
                />
              </li>
            ))}
          </ul>
          {data.total > data.pageSize && (
            <Pagination
              currentPage={data.page}
              totalPages={Math.ceil(data.total / data.pageSize)}
              totalItems={data.total}
              pageSize={data.pageSize}
              onPageChange={setPage}
            />
          )}
        </div>
      )}

      {previewing?.post && editor && (
        <Modal
          isOpen
          onClose={() => setPreviewing(null)}
          title={`How number ${previewing.position} will look`}
          size="xl"
        >
          <PreviewPanel
            post={previewing.post}
            setup={editor}
            updating={false}
            failed={false}
            onRetry={() => undefined}
          />
        </Modal>
      )}
    </div>
  );
}
