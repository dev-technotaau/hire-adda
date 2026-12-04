'use client';

import { useId, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import DatePicker from '@/components/ui/DatePicker';
import Pagination from '@/components/ui/Pagination';
import SearchField from '@/components/ui/SearchField';
import Select from '@/components/ui/Select';
import { useSettled } from '@/hooks/use-settled';
import { pickerDate } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityBulk } from '@/services/community-bulk.service';
import type { ChatMessage, ChatPreview, ChatQuery, PostsKind } from '@/types/community-bulk';
import { many, POSTS_KINDS } from './names';
import { sourceKey, useSetup } from './use-setup';

/**
 * Which of a chat's messages are posts (PLAN.md 6.7). The ones that look
 * like posts start ticked. Nobody's name is kept, only what they wrote.
 */

/** "2026-12-01T10:15" as "1 Dec 2026, 10:15 am": the time in the chat, wherever it was saved */
const messageTime = (at: string): string =>
  new Date(`${at}:00Z`).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });

function Message({
  message,
  ticked,
  onTick,
}: {
  message: ChatMessage;
  ticked: boolean;
  onTick: (ticked: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const long = message.text.length > 400 || message.text.split('\n').length > 8;
  return (
    <li
      className={cn(
        'flex gap-3 rounded-xl border bg-white p-3',
        ticked ? 'border-primary ring-primary ring-1' : 'border-[var(--border)]',
      )}
    >
      <Checkbox
        checked={ticked}
        disabled={message.tooLong && !ticked}
        onChange={(e) => onTick(e.target.checked)}
        aria-label={`Make a post from the message of ${messageTime(message.at)}`}
        aria-describedby={id}
        labelClassName="-m-2 p-2"
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-[var(--text-secondary)] tabular-nums">
          {messageTime(message.at)}
        </p>
        <p
          id={id}
          dir="auto"
          className={cn(
            'mt-0.5 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-[var(--text)]',
            long && !open && 'line-clamp-6',
          )}
        >
          {message.text}
        </p>
        {long && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="text-primary focus-visible:ring-primary/50 min-h-9 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {open ? 'Show less' : 'Show all'}
          </button>
        )}
        {message.tooLong && (
          <p className="text-sm text-amber-900">This is too long to be one post.</p>
        )}
      </div>
    </li>
  );
}

export default function ChatSetup({
  batchId,
  preview,
  most,
}: {
  batchId: string;
  preview: ChatPreview;
  /** How many posts a batch can have */
  most: number;
}) {
  const heading = useId();
  const { setup, change } = useSetup(batchId, preview);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [likely, setLikely] = useState(preview.setup.chosen.length > 0);
  const [page, setPage] = useState(1);
  const q = useSettled(search.trim(), 300);

  const query: ChatQuery = {
    page,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(q ? { q } : {}),
    likely,
  };
  const messages = useQuery({
    queryKey: [...sourceKey(batchId, preview.id), query],
    queryFn: async ({ signal }) => {
      const found = await communityBulk.source(batchId, preview.id, query, signal);
      return found.kind === 'CHAT' ? found : preview;
    },
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });
  const found = messages.data;
  const chosen = new Set(setup.chosen);
  const matching = found?.matching ?? [];
  const tickedHere = matching.filter((i) => chosen.has(i)).length;
  const narrowed = Boolean(from || to || q || likely);

  const tick = (indexes: number[], ticked: boolean) => {
    const next = new Set(chosen);
    indexes.forEach((i) => (ticked ? next.add(i) : next.delete(i)));
    change({ ...setup, chosen: [...next].sort((a, b) => a - b) });
  };
  const restart = () => setPage(1);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Select
          label="What are its posts?"
          clearable={false}
          options={POSTS_KINDS}
          value={setup.posts}
          onChange={(kind) => change({ ...setup, posts: kind as PostsKind })}
        />
      </div>

      <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-3">
        <h4 id={heading} className="text-sm font-semibold text-[var(--text)]">
          Messages to show
        </h4>
        <div
          role="group"
          aria-labelledby={heading}
          className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          <DatePicker
            label="From"
            clearable
            value={from}
            minDate={pickerDate(preview.from)}
            maxDate={pickerDate(to || preview.to)}
            onChange={(day) => {
              setFrom(day);
              restart();
            }}
          />
          <DatePicker
            label="To"
            clearable
            value={to}
            minDate={pickerDate(from || preview.from)}
            maxDate={pickerDate(preview.to)}
            onChange={(day) => {
              setTo(day);
              restart();
            }}
          />
          <SearchField
            leftIcon={<Search className="h-4 w-4" />}
            placeholder="Words in a message"
            aria-label="Search the chat"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              restart();
            }}
            className="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border border-[var(--border)] bg-white text-sm text-[var(--text)] focus:ring-2 focus:outline-none"
          />
          <div className="flex min-h-10 items-center">
            <Checkbox
              label="Only ones that look like posts"
              checked={likely}
              onChange={(e) => {
                setLikely(e.target.checked);
                restart();
              }}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mr-auto text-sm text-[var(--text)]" aria-live="polite">
          <strong className="font-semibold">{many(chosen.size, 'message')} ticked</strong>
          <span className="text-[var(--text-secondary)]">
            {' '}
            · {many(matching.length, 'message')} {narrowed ? 'shown' : 'in the chat'}
          </span>
        </p>
        <Button
          size="sm"
          variant="outline"
          className="bg-white"
          disabled={matching.length === 0 || tickedHere === matching.length}
          onClick={() => {
            // Newest first, up to as many as a batch can have
            const room = Math.max(0, most - (chosen.size - tickedHere));
            tick(matching.slice(0, room), true);
          }}
        >
          Tick all of these
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="bg-white"
          disabled={tickedHere === 0}
          onClick={() => tick(matching, false)}
        >
          Untick all of these
        </Button>
      </div>
      {chosen.size > most && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />A batch can have
          up to {most} posts. Untick some, and put them in another batch.
        </p>
      )}

      {!found ? null : found.messages.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] bg-white p-6 text-center text-sm text-[var(--text-secondary)]">
          No messages match. Try other dates or words, or show every message.
        </p>
      ) : (
        <div
          aria-busy={messages.isPlaceholderData}
          className={cn('space-y-4', messages.isPlaceholderData && 'opacity-60')}
        >
          <ul className="space-y-3">
            {found.messages.map((message) => (
              <Message
                key={message.index}
                message={message}
                ticked={chosen.has(message.index)}
                onTick={(ticked) => tick([message.index], ticked)}
              />
            ))}
          </ul>
          {matching.length > found.pageSize && (
            <Pagination
              currentPage={found.page}
              totalPages={Math.ceil(matching.length / found.pageSize)}
              totalItems={matching.length}
              pageSize={found.pageSize}
              onPageChange={setPage}
            />
          )}
        </div>
      )}
    </div>
  );
}
