'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2, Search, X } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { cn } from '@/lib/utils';
import { roomStyle, usePopoverPlacement } from '@/hooks/use-popover-placement';
import { suggestionsAdminService } from '@/services/suggestions-admin.service';
import type { SuggestionEntryRow } from '@/types/suggestions-admin';
import { STATUS_BADGE, STATUS_LABEL, fmtNum } from './labels';
import Tooltip from '@/components/ui/Tooltip';

export type PickedEntry = Pick<SuggestionEntryRow, 'id' | 'text' | 'status' | 'useCount'>;

interface EntryPickerProps {
  /** The suggestion list to search */
  list: string;
  value: PickedEntry | null;
  onChange: (entry: PickedEntry | null) => void;
  /** Entries not to offer (the ones being merged) */
  exclude?: readonly string[];
  label?: string;
  placeholder?: string;
  /** Offer to add what's typed when no entry has it */
  onAddTyped?: (text: string) => void;
  autoFocus?: boolean;
}

/**
 * Find an entry of one suggestion list as you type: approved and waiting
 * entries, most used first, with how each stands.
 */
export default function EntryPicker({
  list,
  value,
  onChange,
  exclude = [],
  label,
  placeholder = 'Type to find an entry…',
  onAddTyped,
  autoFocus,
}: EntryPickerProps) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setTerm(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const { data, isFetching } = useQuery({
    queryKey: ['suggestions-admin', 'picker', list, term],
    queryFn: () =>
      suggestionsAdminService.entries({
        list,
        q: term || undefined,
        status: 'APPROVED,PENDING',
        page: 1,
        pageSize: 8,
        sortBy: 'uses',
        sortOrder: 'desc',
      }),
    enabled: open && Boolean(list),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
  const options = (data?.items ?? []).filter((e) => !exclude.includes(e.id));
  const exact = options.some((o) => o.text.toLowerCase() === term.toLowerCase());
  // The input's box: the list opens from it, below or above. max-h-72: up
  // when there's no room below, in the window or the pane (4 Dec 2026; it
  // always opened down)
  const fieldBoxRef = useRef<HTMLDivElement>(null);
  const placement = usePopoverPlacement(fieldBoxRef, open && !value, 288);

  if (value) {
    return (
      <div>
        {label && <p className="mb-1.5 block text-sm font-medium text-[var(--text)]">{label}</p>}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2">
          <div className="min-w-0">
            <p className="truncate font-medium text-[var(--text)]">{value.text}</p>
            <p className="text-xs text-[var(--text-muted)]">
              {STATUS_LABEL[value.status]} · used by {fmtNum(value.useCount)}
            </p>
          </div>
          <Tooltip content="Choose another entry" inline>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text)]"
              aria-label="Choose another entry"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </Tooltip>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-[var(--text)]">
          {label}
        </label>
      )}
      <div ref={fieldBoxRef} className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
          aria-hidden
        />
        <input
          id={id}
          value={typed}
          autoFocus={autoFocus}
          onChange={(e) => {
            setTyped(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          className="focus:border-primary h-10 w-full rounded-lg border border-[var(--border)] bg-white pr-9 pl-9 text-sm text-[var(--text)] focus:outline-none"
        />
        {isFetching && (
          <Loader2
            className="absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--text-muted)]"
            aria-hidden
          />
        )}
        {open && (
          <ul
            id={`${id}-options`}
            role="listbox"
            className={cn(
              'scroll-inset absolute z-50 max-h-72 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-white py-1 shadow-lg',
              placement.side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
            )}
            style={roomStyle(placement.room, '18rem')}
          >
            {options.map((o) => (
              <li key={o.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange({ id: o.id, text: o.text, status: o.status, useCount: o.useCount });
                    setTyped('');
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--bg-secondary)]"
                >
                  <span className="min-w-0 truncate text-[var(--text)]">{o.text}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      {fmtNum(o.useCount)}
                    </span>
                    <Badge variant={STATUS_BADGE[o.status]} size="sm">
                      {STATUS_LABEL[o.status]}
                    </Badge>
                  </span>
                </button>
              </li>
            ))}
            {options.length === 0 && !isFetching && (
              <li className="px-3 py-2 text-sm text-[var(--text-muted)]">
                {term ? 'No entry of this list matches.' : 'Type to search the list.'}
              </li>
            )}
            {onAddTyped && term && !exact && (
              <li>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onAddTyped(term);
                    setTyped('');
                    setOpen(false);
                  }}
                  className={cn(
                    'text-primary w-full border-t border-[var(--border)] px-3 py-2 text-left text-sm font-medium hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  Add “{term}”
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
