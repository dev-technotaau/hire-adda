'use client';

import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import { Panel, Quiet } from '@/components/staff-dashboard/pieces';
import { ago, count } from '@/components/staff-dashboard/words';
import { systemService } from '@/services/staff-dashboard.service';
import type { SystemReport } from '@/types/staff-dashboard';
import { eventLabel } from './names';

/**
 * What the site announced last, and what is still to be handled. Loaded when
 * the page opens: the events are about people, so each look is audited.
 */
export default function Events({ events }: { events: SystemReport['events'] }) {
  const { data, isLoading, isError, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['system', 'recent-events'],
    queryFn: () => systemService.recentEvents(),
    staleTime: 60_000,
  });
  const behind = Object.entries(events.lag ?? {}).filter(([, n]) => n > 0);
  const now = new Date(dataUpdatedAt);

  return (
    <Panel
      title="Latest events"
      note="Each thing that happens is announced, and the emails, notices and search updates follow from it"
      className="h-full"
    >
      {behind.length > 0 && (
        <p className="text-warning mb-3 rounded-lg bg-[var(--warning-light)] px-3 py-2 text-sm">
          Still to be handled:{' '}
          {behind.map(([topic, n]) => `${count(n)} in ${topic.replace(/^ha\./, '')}`).join(', ')}
        </p>
      )}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} variant="rect" height={32} />
          ))}
        </div>
      ) : isError ? (
        <Quiet>Couldn’t read the latest events.</Quiet>
      ) : !data?.length ? (
        <Quiet>No events yet.</Quiet>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {data.map((event, i) => (
            <li
              key={`${event.timestamp}-${i}`}
              className="flex items-baseline justify-between gap-3 py-2 text-sm"
            >
              <span className="min-w-0 text-[var(--text)]">{eventLabel(event.eventType)}</span>
              <span className="shrink-0 text-xs text-[var(--text-muted)]">
                {ago(event.timestamp, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Button
        size="sm"
        variant="outline"
        className="mt-3"
        onClick={() => void refetch()}
        isLoading={isFetching && !isLoading}
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        Look again
      </Button>
    </Panel>
  );
}
