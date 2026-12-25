'use client';

import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import Tabs from '@/components/ui/Tabs';
import { showToast } from '@/components/ui/Toast';
import { Panel, Quiet } from '@/components/staff-dashboard/pieces';
import { shortDate } from '@/components/staff-dashboard/words';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { systemService } from '@/services/staff-dashboard.service';
import type { DeadLetter } from '@/types/staff-dashboard';
import { eventLabel } from './names';

const SHOWS = ['waiting', 'replayed'] as const;

/**
 * Events the site couldn't handle: each can be replayed (handled again, as if
 * it had just happened) or dismissed. Its place lives in the address (dlq.*).
 */
export default function DeadLetters() {
  const queryClient = useQueryClient();
  const [show, setShow] = useUrlParam<(typeof SHOWS)[number]>('dlq.show', 'waiting', SHOWS);
  const [page, setPage] = useUrlNumber('dlq.page', 1);
  const [size, setSize] = useUrlPageSize('dlq.size', 10);
  const [asking, setAsking] = useState<{ item: DeadLetter; to: 'replay' | 'dismiss' } | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['system', 'dead-letters', show, page, size],
    queryFn: () => systemService.deadLetters(page, size, show === 'replayed'),
    placeholderData: keepPreviousData,
  });
  const act = useMutation({
    mutationFn: ({ item, to }: { item: DeadLetter; to: 'replay' | 'dismiss' }) =>
      to === 'replay'
        ? systemService.replayDeadLetter(item.id)
        : systemService.dismissDeadLetter(item.id),
    onSuccess: (_, { to }) => {
      showToast.success(to === 'replay' ? 'Replayed' : 'Dismissed');
      setAsking(null);
      void queryClient.invalidateQueries({ queryKey: ['system'] });
    },
    onError: (err) => {
      setAsking(null);
      showToast.error(errorMessage(err));
    },
  });

  const items = data?.items ?? [];
  return (
    <Panel
      title="Events that failed"
      note="Things that happened and couldn’t be handled after several tries, so what follows from them never came"
    >
      <Tabs
        variant="pills"
        ariaLabel="Which failed events"
        tabs={[
          { key: 'waiting', label: 'Waiting' },
          { key: 'replayed', label: 'Replayed' },
        ]}
        activeTab={show}
        onChange={(key) => {
          setShow(key as (typeof SHOWS)[number]);
          setPage(1);
        }}
        className="mb-4 sm:w-fit"
      />
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} variant="rect" height={64} />
          ))}
        </div>
      ) : isError ? (
        <Quiet>Couldn’t load the failed events right now.</Quiet>
      ) : items.length === 0 ? (
        <Quiet>{show === 'waiting' ? 'None: every event was handled.' : 'None replayed.'}</Quiet>
      ) : (
        <>
          <ul className="divide-y divide-[var(--border)]">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)]">
                    {eventLabel(item.eventType)}{' '}
                    <span className="font-normal text-[var(--text-muted)]">
                      on {shortDate(item.timestamp)}
                    </span>
                  </p>
                  {item.error && (
                    <p className="line-clamp-2 text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]">
                      Why: {item.error}
                    </p>
                  )}
                  {item.replayedAt && (
                    <p className="text-xs text-[var(--text-muted)]">
                      Replayed on {shortDate(item.replayedAt)}
                    </p>
                  )}
                </div>
                {!item.replayed && (
                  <div className="flex shrink-0 gap-2">
                    {item.replayable && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setAsking({ item, to: 'replay' })}
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Replay
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAsking({ item, to: 'dismiss' })}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Dismiss
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {(data?.total ?? 0) > size && (
            <div className="mt-3">
              <Pagination
                currentPage={page}
                totalPages={data?.totalPages ?? 1}
                onPageChange={setPage}
                totalItems={data?.total ?? 0}
                pageSize={size}
                onPageSizeChange={(s) => {
                  setSize(s);
                  setPage(1);
                }}
              />
            </div>
          )}
        </>
      )}
      <ConfirmDialog
        isOpen={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => asking && act.mutate(asking)}
        isLoading={act.isPending}
        title={asking?.to === 'replay' ? 'Replay this event?' : 'Dismiss this event?'}
        message={
          asking?.to === 'replay'
            ? `“${eventLabel(asking.item.eventType)}”, from ${shortDate(asking.item.timestamp)}, is handled as if it had just happened. The person may get its emails and messages now.`
            : 'It leaves this list for good and can’t be replayed later. The audit log keeps that you dismissed it.'
        }
        confirmLabel={asking?.to === 'replay' ? 'Replay' : 'Dismiss'}
        variant={asking?.to === 'replay' ? 'warning' : 'danger'}
      />
    </Panel>
  );
}
