'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import DatePicker from '@/components/ui/DatePicker';
import { showToast } from '@/components/ui/Toast';
import { Panel } from '@/components/staff-dashboard/pieces';
import { count, shortDate } from '@/components/staff-dashboard/words';
import { errorMessage } from '@/lib/api';
import { systemService, type ReplayChoice } from '@/services/staff-dashboard.service';
import { eventLabel } from './names';

/**
 * The picker's time, which has no zone, as the moment it is in India: the
 * server read it as UTC, so a replay covered a time 5½ hours later than the
 * one chosen.
 */
export const inIndia = (picked: string) => new Date(`${picked}:00+05:30`).toISOString();

/**
 * Handle past events again: after an outage, when what follows from them never
 * came. It counts them first and says what replaying does before it starts.
 */
export default function EventReplay() {
  const queryClient = useQueryClient();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [asking, setAsking] = useState<{
    choice: ReplayChoice;
    total: number;
    limit: number;
  } | null>(null);

  const kept = useQuery({
    queryKey: ['system', 'kept-events'],
    queryFn: () => systemService.keptEvents(),
    staleTime: 5 * 60_000,
  });
  const ready = Boolean(start && end && types.length);
  const backwards = Boolean(start && end && start >= end);

  const preview = useMutation({
    mutationFn: async () => {
      const choice = { startTime: inIndia(start), endTime: inIndia(end), eventTypes: types };
      return { choice, ...(await systemService.replayPreview(choice)) };
    },
    onSuccess: (found) => {
      if (found.total === 0) showToast.info('No such event happened in that time');
      else setAsking(found);
    },
    onError: (err) => showToast.error(errorMessage(err)),
  });
  const replay = useMutation({
    mutationFn: (choice: ReplayChoice) => systemService.replay(choice),
    onSuccess: ({ replayed, errors, left }) => {
      setAsking(null);
      const rest = [
        errors > 0 ? `${count(errors)} couldn’t be` : null,
        left > 0 ? `${count(left)} later ones weren’t reached: replay those next` : null,
      ].filter(Boolean);
      const text = `${count(replayed)} ${replayed === 1 ? 'event' : 'events'} replayed${rest.length ? `; ${rest.join('; ')}` : ''}`;
      if (rest.length) showToast.warning(text);
      else showToast.success(text);
      void queryClient.invalidateQueries({ queryKey: ['system'] });
    },
    onError: (err) => {
      setAsking(null);
      showToast.error(errorMessage(err));
    },
  });

  const toggle = (type: string) =>
    setTypes((now) => (now.includes(type) ? now.filter((t) => t !== type) : [...now, type]));

  return (
    <Panel
      title="Replay events"
      note={`Handle past events again after an outage.${kept.data?.since ? ` They are kept from ${shortDate(kept.data.since)}.` : ''}`}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:max-w-2xl">
        <DatePicker mode="datetime" label="From (India time)" value={start} onChange={setStart} />
        <DatePicker mode="datetime" label="To (India time)" value={end} onChange={setEnd} />
      </div>
      {backwards && <p className="text-error mt-2 text-sm">The end must be after the start.</p>}
      <fieldset className="mt-4">
        <legend className="text-sm font-medium text-[var(--text)]">Which events</legend>
        {kept.isError ? (
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            Couldn’t load the events that are kept.
          </p>
        ) : (
          <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
            {(kept.data?.kinds ?? []).map((k) => (
              <Checkbox
                key={k.eventType}
                label={`${eventLabel(k.eventType)} (${count(k.count)})`}
                checked={types.includes(k.eventType)}
                onChange={() => toggle(k.eventType)}
              />
            ))}
          </div>
        )}
      </fieldset>
      <Button
        className="mt-4"
        onClick={() => preview.mutate()}
        disabled={!ready || backwards}
        isLoading={preview.isPending}
      >
        Count them first
      </Button>
      <ConfirmDialog
        isOpen={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => asking && replay.mutate(asking.choice)}
        isLoading={replay.isPending}
        title={
          asking
            ? `Replay ${count(Math.min(asking.total, asking.limit))} ${asking.total === 1 ? 'event' : 'events'}?`
            : ''
        }
        message={
          asking
            ? `Each is handled as if it had just happened, so people can get its emails and messages again: a replayed sign-up sends the welcome email.${
                asking.total > asking.limit
                  ? ` There are ${count(asking.total)}; the oldest ${count(asking.limit)} go first.`
                  : ''
              }`
            : ''
        }
        confirmLabel="Replay them"
        variant="warning"
      />
    </Panel>
  );
}
