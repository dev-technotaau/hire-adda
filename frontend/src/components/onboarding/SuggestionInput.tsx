'use client';

import { Fragment, useState, useRef, useEffect, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { useFieldId } from '@/hooks/use-field-id';
import {
  hasListSeparator,
  pastedText,
  splitListEntry,
  takeListEntries,
  type ListSeparators,
} from '@/lib/list-entry';
import { roomStyle, usePopoverPlacement } from '@/hooks/use-popover-placement';

interface SuggestionInputProps {
  /** When something has to find the field (useFieldId) */
  id?: string;
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  suggestions: readonly string[];
  /**
   * Shown when the field is focused and still empty (the suggestions that
   * fit what was chosen before it, e.g. the degree's branches). Without it
   * the list opens only once something is typed.
   */
  emptySuggestions?: readonly string[];
  onSelect?: (value: string) => void;
  error?: string;
  helperText?: string;
  required?: boolean;
  leftIcon?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  /**
   * The field adds to a list (lib/list-entry.ts): a comma, semicolon or line
   * break adds what's before it, a pasted list adds every item, and Enter
   * adds what's typed. Receives the items; the field keeps what's still being
   * typed. A suggestion picked still goes to `onSelect`.
   */
  onList?: (items: string[]) => void;
  /** `lines` keeps commas, for items that hold them ("Pune, Maharashtra") */
  listSeparators?: ListSeparators;
  /** A new item longer than this isn't added: it looks like several in one */
  maxItemLength?: number;
  /** What one item is called in that message (default "item") */
  itemNoun?: string;
  /**
   * More suggestions under the field's own, each list under its heading (a
   * location field's "More places"). The server matched them to what's
   * typed, so they aren't filtered by it again ("Kakori Lucknow", a typo, a
   * name in Hindi). Shown once something is typed, without the ones the
   * field's own list already shows.
   */
  sections?: ReadonlyArray<{ label: string; items: readonly string[] }>;
}

export default function SuggestionInput({
  id,
  label,
  placeholder,
  value,
  onChange,
  suggestions,
  emptySuggestions,
  onSelect,
  error,
  helperText,
  required,
  leftIcon,
  disabled,
  className,
  onList,
  listSeparators = 'list',
  maxItemLength,
  itemNoun = 'item',
  sections,
}: SuggestionInputProps) {
  const { fieldId, fieldName } = useFieldId(id, label);
  // The list the field controls, for assistive technology
  const listboxId = `${fieldId}-options`;
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  // A new item refused as too long: shown under the field until edited
  const [entryError, setEntryError] = useState<string | null>(null);

  /** Hands a list's items to onList; returns one refused as too long, for the field to keep */
  const emitItems = (items: string[]): string => {
    const refused = maxItemLength ? items.find((i) => i.length > maxItemLength) : undefined;
    const fit = maxItemLength ? items.filter((i) => i.length <= maxItemLength) : items;
    if (fit.length > 0) onList?.(fit);
    setEntryError(
      refused
        ? `That looks like several ${itemNoun}s in one (${refused.length} characters). Put a comma between them, or add them one at a time.`
        : null,
    );
    return refused ?? '';
  };
  const wrapperRef = useRef<HTMLDivElement>(null);
  // The input's box: the list opens from it, not from below the label, an
  // error or hint, or a grid row the field is stretched to (4 Dec 2026)
  const fieldBoxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Suppresses the next onFocus-opens-dropdown when we programmatically refocus
  // the input right after a selection. Otherwise focus() re-triggers onFocus →
  // setIsOpen(true), undoing the close we just set.
  const skipNextFocusOpenRef = useRef(false);

  const typed = value.trim().length >= 1;
  const filtered = typed
    ? suggestions.filter((s) => s.toLowerCase().includes(value.toLowerCase())).slice(0, 8)
    : (emptySuggestions ?? []).slice(0, 12);

  // The lists under the field's own, without what's already shown
  const shown = new Set(filtered.map((s) => s.toLowerCase()));
  const moreSections = typed
    ? (sections ?? [])
        .map((section) => ({
          label: section.label,
          items: section.items
            .filter((item) => {
              const key = item.toLowerCase();
              if (shown.has(key)) return false;
              shown.add(key);
              return true;
            })
            .slice(0, 8),
        }))
        .filter((section) => section.items.length > 0)
    : [];
  // Every option, in the order shown: the keys move through them all
  const options = [...filtered, ...moreSections.flatMap((section) => section.items)];

  const showDropdown = isOpen && options.length > 0;
  // max-h-48 = 192px + padding; up when there's no room below, in the window
  // or the pane the field is in
  const dropdown = usePopoverPlacement(fieldBoxRef, showDropdown, 220);

  // Close on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Scroll highlight into view (by its option number: the headings are rows too)
  useEffect(() => {
    if (highlightIndex >= 0 && listRef.current) {
      const item = listRef.current.querySelector<HTMLElement>(`[data-option="${highlightIndex}"]`);
      item?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightIndex]);

  const handleSelect = useCallback(
    (selected: string) => {
      onChange(selected);
      onSelect?.(selected);
      setIsOpen(false);
      setHighlightIndex(-1);
      // Re-focus input after selection so user can continue typing
      skipNextFocusOpenRef.current = true;
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [onChange, onSelect],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // A list field: Enter adds what's typed, unless a suggestion is highlighted
    if (onList && e.key === 'Enter' && !(showDropdown && highlightIndex >= 0)) {
      e.preventDefault();
      if (value.trim()) onChange(emitItems(splitListEntry(value, listSeparators)));
      setIsOpen(false);
      return;
    }
    if (!showDropdown) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => Math.min(prev + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && highlightIndex >= 0) {
      e.preventDefault();
      handleSelect(options[highlightIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    } else if (e.key === 'Tab' && highlightIndex >= 0) {
      handleSelect(options[highlightIndex]);
    }
  };

  return (
    <div ref={wrapperRef} className={cn('relative', className)}>
      {label && (
        <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-[var(--text)]">
          {label}
          {required && <span className="text-error ml-0.5">*</span>}
        </label>
      )}
      <div ref={fieldBoxRef} className="relative">
        {leftIcon && (
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--text-muted)]">
            {leftIcon}
          </div>
        )}
        <input
          ref={inputRef}
          id={fieldId}
          data-field={fieldName}
          type="text"
          value={value}
          onChange={(e) => {
            let next = e.target.value;
            setEntryError(null);
            // A list field: a typed comma (or semicolon) adds what's before it
            if (onList) {
              const { items, rest } = takeListEntries(next, listSeparators);
              if (items.length > 0) next = emitItems(items) || rest;
            }
            onChange(next);
            setIsOpen(true);
            setHighlightIndex(-1);
          }}
          onPaste={(e) => {
            // A pasted list, read from the clipboard: a one-line field would
            // have joined a pasted column's lines with spaces into one item
            if (!onList || !hasListSeparator(e.clipboardData.getData('text'), listSeparators)) {
              return;
            }
            e.preventDefault();
            onChange(emitItems(splitListEntry(pastedText(e), listSeparators)));
          }}
          onFocus={() => {
            if (skipNextFocusOpenRef.current) {
              skipNextFocusOpenRef.current = false;
              return;
            }
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          className={cn(
            'w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-[var(--text)] transition-colors',
            'placeholder:text-[var(--text-muted)]',
            'focus:border-primary focus:ring-primary/20 focus:ring-2 focus:outline-none',
            'disabled:cursor-not-allowed disabled:bg-[var(--bg-secondary)] disabled:opacity-60',
            error ? 'border-error' : 'border-[var(--border)]',
            leftIcon && 'pl-9',
          )}
          role="combobox"
          aria-controls={listboxId}
          aria-expanded={showDropdown}
          aria-autocomplete="list"
        />

        {showDropdown && (
          <ul
            ref={listRef}
            id={listboxId}
            data-lenis-prevent
            className={cn(
              'scroll-inset absolute z-30 max-h-48 w-full overflow-auto overscroll-contain rounded-lg border border-[var(--border)] bg-white py-1 shadow-lg',
              dropdown.side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
            )}
            style={roomStyle(dropdown.room, '12rem')}
            role="listbox"
          >
            {filtered.map((item, i) => (
              <li
                key={item}
                role="option"
                data-option={i}
                aria-selected={i === highlightIndex}
                onClick={() => handleSelect(item)}
                onMouseEnter={() => setHighlightIndex(i)}
                className={cn(
                  'cursor-pointer px-3 py-2 text-sm transition-colors',
                  i === highlightIndex
                    ? 'bg-primary-light text-primary'
                    : 'text-[var(--text)] hover:bg-[var(--bg-secondary)]',
                )}
              >
                {item}
              </li>
            ))}
            {moreSections.map((section, s) => {
              const first =
                filtered.length +
                moreSections.slice(0, s).reduce((n, before) => n + before.items.length, 0);
              return (
                <Fragment key={section.label}>
                  <li
                    role="presentation"
                    className="border-t border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5"
                  >
                    <span className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
                      {section.label}
                    </span>
                  </li>
                  {section.items.map((item, i) => {
                    const index = first + i;
                    return (
                      <li
                        key={`${section.label}:${item}`}
                        role="option"
                        data-option={index}
                        aria-selected={index === highlightIndex}
                        onClick={() => handleSelect(item)}
                        onMouseEnter={() => setHighlightIndex(index)}
                        className={cn(
                          'cursor-pointer px-3 py-2 text-sm transition-colors',
                          index === highlightIndex
                            ? 'bg-primary-light text-primary'
                            : 'text-[var(--text)] hover:bg-[var(--bg-secondary)]',
                        )}
                      >
                        {item}
                      </li>
                    );
                  })}
                </Fragment>
              );
            })}
          </ul>
        )}
      </div>

      {error && <p className="text-error mt-1 text-xs">{error}</p>}
      {entryError && !error && (
        <p className="mt-1 text-xs text-[var(--warning-dark)]" role="status">
          {entryError}
        </p>
      )}
      {helperText && !error && !entryError && (
        <p className="mt-1 text-xs text-[var(--text-muted)]">{helperText}</p>
      )}
    </div>
  );
}
