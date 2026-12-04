'use client';

import { useId, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, Merge, Scissors, Trash2, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import {
  joinAbove,
  splitAt,
  textParts,
  toggleSkip,
  type TextPart,
} from '@/lib/community/text-parts';
import { cn } from '@/lib/utils';
import type { PostsKind, TextPreview } from '@/types/community-bulk';
import { many, POSTS_KINDS } from './names';
import { useSetup } from './use-setup';

/**
 * Where a text's posts start (PLAN.md 6.7). It's split where it looks like
 * a new one begins. Staff can join, split or leave out any part.
 */

const PER_PAGE = 20;
/** How much of a part shows until it's opened */
const LINES_SHOWN = 6;

function Part({
  part,
  lines,
  name,
  skipped,
  longest,
  first,
  onJoin,
  onSkip,
  onSplit,
}: {
  part: TextPart;
  lines: string[];
  /** "Post 3", or that it's left out */
  name: string;
  skipped: boolean;
  /** The longest text one post can be read from */
  longest: number;
  /** There's nothing above it to join */
  first: boolean;
  onJoin: () => void;
  onSkip: () => void;
  onSplit: (line: number) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const own = lines.slice(part.start, part.end);
  const length = own.join('\n').trim().length;
  const more = own.length > LINES_SHOWN;
  const shown = open ? own : own.slice(0, LINES_SHOWN);

  return (
    <li
      className={cn(
        'rounded-xl border bg-white',
        skipped ? 'border-dashed border-[var(--border-hover)]' : 'border-[var(--border)]',
      )}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <h4
          id={id}
          className={cn(
            'mr-auto min-w-0 text-sm font-semibold',
            skipped ? 'text-[var(--text-secondary)]' : 'text-[var(--text)]',
          )}
        >
          {name}
        </h4>
        {!first && (
          <Button
            size="sm"
            variant="ghost"
            aria-describedby={id}
            leftIcon={<Merge className="h-4 w-4" />}
            className="h-auto min-h-8 max-w-full py-1 text-left"
            onClick={onJoin}
          >
            Join with the one above
          </Button>
        )}
        {part.hasWords && (
          <Button
            size="sm"
            variant="ghost"
            aria-describedby={id}
            leftIcon={skipped ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
            onClick={onSkip}
          >
            {skipped ? 'Put it back' : 'Leave it out'}
          </Button>
        )}
      </div>

      {!skipped && length > longest && (
        <p className="flex items-start gap-2 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          This has {length.toLocaleString('en-IN')} characters, and one post can be made from up to{' '}
          {longest.toLocaleString('en-IN')}. Split it.
        </p>
      )}

      <div className="px-3 py-2 text-sm">
        {shown.map((line, i) => {
          const at = part.start + i;
          const splittable = open && i > 0 && /[\p{L}\p{N}]/u.test(line);
          return (
            <div key={at} className="group/line flex items-start gap-2">
              <p
                dir="auto"
                className={cn(
                  'min-h-5 min-w-0 flex-1 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap',
                  skipped ? 'text-[var(--text-secondary)]' : 'text-[var(--text)]',
                )}
              >
                {line}
              </p>
              {splittable && (
                <button
                  type="button"
                  aria-label={`Start a new post at “${line.trim().slice(0, 60)}”`}
                  onClick={() => onSplit(at)}
                  className="text-primary focus-visible:ring-primary/50 inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium hover:bg-blue-50 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:outline-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/line:opacity-100"
                >
                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" /> Split here
                </button>
              )}
            </div>
          );
        })}
        {own.length > 1 && (
          <button
            type="button"
            aria-expanded={open}
            aria-describedby={id}
            onClick={() => setOpen(!open)}
            className="text-primary focus-visible:ring-primary/50 mt-1 inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {open ? 'Close' : more ? `Show all ${own.length} lines, or split it` : 'Split it'}
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        )}
      </div>
    </li>
  );
}

/** What each part is: a post's number, or why it isn't one */
function partNames(parts: ReturnType<typeof textParts>, skip: readonly number[]): string[] {
  let post = 0;
  return parts.map(({ start, hasWords }) => {
    if (!hasWords) return 'Nothing to post';
    if (skip.includes(start)) return 'Left out';
    post += 1;
    return `Post ${post}`;
  });
}

export default function TextSetup({
  batchId,
  preview,
  longest,
}: {
  batchId: string;
  preview: TextPreview;
  longest: number;
}) {
  const { setup, change } = useSetup(batchId, preview);
  const [page, setPage] = useState(1);

  const lines = useMemo(() => preview.text.split('\n'), [preview.text]);
  const { parts, names } = useMemo(() => {
    const found = textParts(lines, setup.starts);
    return { parts: found, names: partNames(found, setup.skip) };
  }, [lines, setup]);

  const posts = names.filter((name) => name.startsWith('Post')).length;
  const pages = Math.max(1, Math.ceil(parts.length / PER_PAGE));
  const at = Math.min(page, pages);
  const from = (at - 1) * PER_PAGE;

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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mr-auto text-sm text-[var(--text-secondary)]" aria-live="polite">
          It makes {many(posts, 'post')}. Join them, split them or leave some out.
        </p>
        {parts.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            className="bg-white"
            leftIcon={<Merge className="h-4 w-4" />}
            onClick={() => {
              setPage(1);
              change({ ...setup, starts: setup.starts.slice(0, 1), skip: [] });
            }}
          >
            Make it all one post
          </Button>
        )}
      </div>

      <ul className="space-y-3">
        {parts.slice(from, from + PER_PAGE).map((part, i) => (
          <Part
            key={part.start}
            part={part}
            lines={lines}
            name={names[from + i]}
            skipped={!part.hasWords || setup.skip.includes(part.start)}
            longest={longest}
            first={from + i === 0}
            onJoin={() => change(joinAbove(setup, part.start))}
            onSkip={() => change(toggleSkip(setup, part.start))}
            onSplit={(line) => change({ ...setup, starts: splitAt(setup.starts, line) })}
          />
        ))}
      </ul>
      {pages > 1 && (
        <Pagination
          currentPage={at}
          totalPages={pages}
          totalItems={parts.length}
          pageSize={PER_PAGE}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
