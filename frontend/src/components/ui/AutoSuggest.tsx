'use client';

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
  useId,
  type KeyboardEvent,
  type ChangeEvent,
  type ClipboardEvent,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { X, Check, ChevronDown, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFieldId } from '@/hooks/use-field-id';
import {
  hasListSeparator,
  pastedText,
  splitListEntry,
  takeListEntries,
  type ListSeparators,
} from '@/lib/list-entry';
import { markWords, matchRank } from '@/lib/search-highlight';
import Tag from '@/components/ui/Tag';
import Spinner from '@/components/ui/Spinner';
import { roomStyle, usePopoverPlacement, widthStyle } from '@/hooks/use-popover-placement';

/* ---------- types ---------- */

export interface SuggestOption {
  label: string;
  value: string;
  count?: number;
  description?: string;
}

export interface AutoSuggestRef {
  focus: () => void;
  clear: () => void;
}

/** Additional suggestion section rendered below main suggestions */
export interface AdditionalSuggestSection {
  /** Section header label (e.g. "Suggestions") */
  label: string;
  /** Options to display in this section */
  options: SuggestOption[];
  /** Whether this section is loading */
  isLoading?: boolean;
  /** Callback to clear this section (renders a "Clear" button in header) */
  onClear?: () => void;
}

interface AutoSuggestProps {
  /** The input's id, when something has to find it (useFieldId); its own otherwise */
  id?: string;
  /** Label above the input */
  label?: string;
  /** Placeholder text */
  placeholder?: string;
  /** Error message */
  error?: string;
  /** Helper text */
  helperText?: string;
  /** Whether field is required */
  required?: boolean;
  /** Whether field is disabled */
  disabled?: boolean;
  /** Whether multiple values can be selected */
  multiple?: boolean;
  /** Currently selected value(s) — for controlled mode */
  value?: string | string[];
  /** Callback on value change */
  onChange?: (value: string | string[]) => void;
  /** Suggestions to display */
  suggestions?: SuggestOption[];
  /** Whether suggestions are loading */
  isLoading?: boolean;
  /** Called when input value changes (for fetching suggestions) */
  onInputChange?: (query: string) => void;
  /** Allow creating new values not in the list */
  allowCreate?: boolean;
  /** Create label (e.g., 'Add "{query}"') */
  createLabel?: (query: string) => string;
  /** Max number of selections in multi-mode */
  maxSelections?: number;
  /** Minimum characters before showing suggestions */
  minChars?: number;
  /** Size */
  inputSize?: 'sm' | 'md' | 'lg';
  /** Additional className */
  className?: string;
  /** Debounce delay in ms */
  debounceMs?: number;
  /** Additional suggestion sections rendered below main suggestions */
  additionalSections?: AdditionalSuggestSection[];
  /** Sections shown when focused with empty input (mutually exclusive with additionalSections) */
  focusSections?: AdditionalSuggestSection[];
  /**
   * The suggestions were matched to the typed text by the server, typos and
   * other names included ("bombay" → Mumbai): they're kept as given and only
   * ranked, not re-filtered by their letters. Leave off for local lists.
   */
  serverMatched?: boolean;
  /**
   * How a list typed or pasted into a multiple field splits into its values
   * (lib/list-entry.ts): a comma, semicolon or line break adds the value
   * before it, and a pasted list adds every value. `lines` keeps commas, for
   * values that hold them ("Pune, Maharashtra"); `none` adds the text whole.
   * Default: `list` for a multiple field that takes new values, else `none`.
   */
  separators?: ListSeparators | 'none';
  /** A new value longer than this isn't added: it looks like several in one */
  maxItemLength?: number;
  /** What one value is called in that message (default "value") */
  itemNoun?: string;
  /**
   * Multi-mode: close the list after each pick, as a single field does; a
   * click on the field opens it again for another (the location boxes, 8 Dec
   * 2026). Off by default: the list stays open for several picks in a row.
   */
  closeOnSelect?: boolean;
}

/* ---------- size styles ---------- */

const SIZE_STYLES = {
  sm: 'min-h-[32px] text-sm px-2.5 py-1',
  md: 'min-h-[40px] text-sm px-3 py-1.5',
  lg: 'min-h-[48px] text-base px-4 py-2',
};

/* ---------- component ---------- */

const AutoSuggest = forwardRef<AutoSuggestRef, AutoSuggestProps>(
  (
    {
      id,
      label,
      placeholder = 'Type to search...',
      error,
      helperText,
      required,
      disabled,
      multiple = false,
      value,
      onChange,
      suggestions = [],
      isLoading = false,
      onInputChange,
      allowCreate = false,
      createLabel = (q) => `Add "${q}"`,
      maxSelections,
      minChars = 1,
      inputSize = 'md',
      className,
      debounceMs = 200,
      additionalSections = [],
      focusSections = [],
      serverMatched = false,
      separators,
      maxItemLength,
      itemNoun = 'value',
      closeOnSelect = false,
    },
    ref,
  ) => {
    /* ---- state ---- */
    const [inputValue, setInputValue] = useState('');
    const [isOpen, setIsOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    // A new value refused as too long: shown under the field until edited
    const [entryError, setEntryError] = useState<string | null>(null);
    const splitOn: ListSeparators | 'none' =
      separators ?? (multiple && allowCreate ? 'list' : 'none');

    /* ---- refs ---- */
    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    // The field's box: the list opens from it, not from below the label, an
    // error or hint, or a grid row the field is stretched to (4 Dec 2026)
    const fieldBoxRef = useRef<HTMLDivElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

    /* ---- a11y: per-instance listbox + option ids ----
       Multiple AutoSuggests render on the same page (hero has the
       location picker; job listing page has filter AutoSuggests),
       so the listbox id and option ids must be unique per instance —
       otherwise `aria-controls` / `aria-activedescendant` resolve to
       the wrong element. Also, the listbox only exists while
       showDropdown is true, so we omit `aria-controls` when closed —
       axe-core / Lighthouse flag aria-* values that point to missing
       targets ("[aria-*] attributes do not have valid values"). */
    const reactId = useId();
    const idBase = `autosuggest-${reactId.replace(/[:]/g, '')}`;
    const { fieldId: inputId, fieldName } = useFieldId(id, label);
    const listboxId = `${idBase}-listbox`;
    const optionId = (i: number | string) => `${idBase}-option-${i}`;
    // Suppresses the next onFocus-opens-dropdown behavior when we programmatically
    // refocus the input right after a single-mode selection. Without this, focus()
    // re-triggers onFocus → setIsOpen(true), undoing the setIsOpen(false) we just set.
    const skipNextFocusOpenRef = useRef(false);
    // Up when there's no room below (max-h-60 = ~240px + padding), in the
    // window or the pane the field is in
    // At most 22rem wide: from the field's left edge, or its right where only
    // that fits on the screen, or as wide as the screen allows (a phone)
    const dropdown = usePopoverPlacement(fieldBoxRef, isOpen, 260, { width: 352 });

    /* ---- derived ---- */
    // Memoized: the ternary built a fresh array every render, so every
    // useCallback below that closes over it lost its memoization.
    const selectedValues: string[] = useMemo(
      () => (Array.isArray(value) ? value : value ? [value] : []),
      [value],
    );

    const isMaxReached = maxSelections ? selectedValues.length >= maxSelections : false;

    /* ---- helpers ---- */
    // Declared BEFORE the imperative handle below, which calls it. The other
    // order compiled but tripped react-hooks: `clear` closed over `handleChange`
    // in its TDZ, and the compiler had to give up preserving the memoization.
    const handleChange = useCallback(
      (newValue: string | string[]) => {
        onChange?.(newValue);
      },
      [onChange],
    );

    /* ---- imperative handle ---- */
    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
      clear: () => {
        setInputValue('');
        handleChange(multiple ? [] : '');
      },
    }));

    /**
     * Close the list after a pick. A click on an option takes focus from the
     * input, and handing it back must not reopen the list (onFocus); the
     * flag is set only then, or it would swallow the next real focus (a pick
     * by Enter leaves the input focused).
     */
    const closeAfterPick = useCallback(() => {
      setIsOpen(false);
      if (typeof document !== 'undefined' && document.activeElement !== inputRef.current) {
        skipNextFocusOpenRef.current = true;
      }
    }, []);

    const handleSelect = useCallback(
      (optionValue: string) => {
        if (multiple) {
          const current = [...selectedValues];
          const idx = current.indexOf(optionValue);
          if (idx >= 0) {
            current.splice(idx, 1);
          } else {
            if (isMaxReached) return;
            current.push(optionValue);
          }
          handleChange(current);
          setInputValue('');
          if (closeOnSelect) closeAfterPick();
        } else {
          handleChange(optionValue);
          const opt = suggestions.find((s) => s.value === optionValue);
          setInputValue(opt?.label ?? optionValue);
          closeAfterPick();
        }
        setActiveIndex(-1);
        inputRef.current?.focus();
      },
      [
        multiple,
        selectedValues,
        isMaxReached,
        handleChange,
        suggestions,
        closeOnSelect,
        closeAfterPick,
      ],
    );

    const handleRemove = useCallback(
      (optionValue: string) => {
        if (multiple) {
          handleChange(selectedValues.filter((v) => v !== optionValue));
        } else {
          handleChange('');
          setInputValue('');
        }
        inputRef.current?.focus();
      },
      [multiple, selectedValues, handleChange],
    );

    /**
     * Adds a list's values in multi-mode, each once (letter case aside), a
     * suggestion's own spelling where one matches, up to `maxSelections`.
     * Returns a value refused as too long, for the field to keep.
     */
    const addItems = useCallback(
      (items: string[]): string => {
        const next = [...selectedValues];
        const seen = new Set(next.map((v) => v.toLowerCase()));
        let refused = '';
        for (const item of items) {
          if (maxItemLength && item.length > maxItemLength) {
            refused ||= item;
            continue;
          }
          if (maxSelections && next.length >= maxSelections) break;
          const key = item.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          const known = suggestions.find(
            (s) => s.label.toLowerCase() === key || s.value.toLowerCase() === key,
          );
          next.push(known?.value ?? item);
        }
        if (next.length !== selectedValues.length) handleChange(next);
        setEntryError(
          refused
            ? `That looks like several ${itemNoun}s in one (${refused.length} characters). Put a comma between them, or add them one at a time.`
            : null,
        );
        setActiveIndex(-1);
        return refused;
      },
      [selectedValues, maxItemLength, maxSelections, suggestions, handleChange, itemNoun],
    );

    const handleCreate = useCallback(
      (text: string) => {
        const trimmed = text.trim();
        if (!trimmed) return;

        if (multiple && splitOn !== 'none') {
          setInputValue(addItems(splitListEntry(trimmed, splitOn)));
          if (closeOnSelect) closeAfterPick();
          return;
        }
        if (multiple) {
          if (!selectedValues.includes(trimmed) && !isMaxReached) {
            handleChange([...selectedValues, trimmed]);
          }
          setInputValue('');
          if (closeOnSelect) closeAfterPick();
        } else {
          handleChange(trimmed);
          setInputValue(trimmed);
          closeAfterPick();
        }
        setActiveIndex(-1);
      },
      [
        multiple,
        splitOn,
        addItems,
        selectedValues,
        isMaxReached,
        handleChange,
        closeOnSelect,
        closeAfterPick,
      ],
    );

    /* ---- input change with debounce ---- */
    const handleInputValueChange = useCallback(
      (e: ChangeEvent<HTMLInputElement>) => {
        let val = e.target.value;
        setEntryError(null);
        // A typed comma (or semicolon) adds the value before it
        if (multiple && splitOn !== 'none') {
          const { items, rest } = takeListEntries(val, splitOn);
          if (items.length > 0) val = addItems(items) || rest;
        }
        setInputValue(val);
        setActiveIndex(-1);

        if (!isOpen) setIsOpen(true);

        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = setTimeout(() => {
          onInputChange?.(val.trim());
        }, debounceMs);
      },
      [isOpen, onInputChange, debounceMs, multiple, splitOn, addItems],
    );

    /* ---- a pasted list: every value at once ----
       Read from the clipboard: a one-line field would have joined a pasted
       column's lines with spaces into one value. */
    const handlePaste = useCallback(
      (e: ClipboardEvent<HTMLInputElement>) => {
        if (!multiple || splitOn === 'none') return;
        if (!hasListSeparator(e.clipboardData.getData('text'), splitOn)) return;
        e.preventDefault();
        setInputValue(addItems(splitListEntry(pastedText(e), splitOn)));
        onInputChange?.('');
      },
      [multiple, splitOn, addItems, onInputChange],
    );

    /* ---- build navigable items list ----
       What fits the typed text best first: starts with it, then has it at a
       word's start, then anywhere, then a typo away ("banglore" still finds
       Bangalore). A local list drops what doesn't fit at all; a server's
       list (serverMatched) was matched there and is only ranked. */
    const query = inputValue.trim().toLowerCase();
    const rankOf = (s: SuggestOption) =>
      Math.min(
        ...[matchRank(s.label, query), matchRank(s.value, query)].map((r) => (r < 0 ? 99 : r)),
      );
    const allFiltered = suggestions
      .filter((s) => !selectedValues.includes(s.value))
      .map((s, order) => ({ s, order, rank: query ? rankOf(s) : 0 }))
      .filter((r) => serverMatched || r.rank < 99)
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .map((r) => r.s);
    const filteredSuggestions = allFiltered.slice(0, 50);
    const hasMoreResults = allFiltered.length > 50;

    const showCreate =
      allowCreate &&
      inputValue.trim().length > 0 &&
      !suggestions.some(
        (s) =>
          s.label.toLowerCase() === inputValue.trim().toLowerCase() ||
          s.value.toLowerCase() === inputValue.trim().toLowerCase(),
      ) &&
      !selectedValues.includes(inputValue.trim());

    /* ---- additional sections: filter out already-shown & selected items ---- */
    const mainValueSet = new Set([
      ...selectedValues.map((v) => v.toLowerCase()),
      ...filteredSuggestions.map((s) => s.value.toLowerCase()),
    ]);
    const filteredAdditionalSections = additionalSections.map((section) => ({
      ...section,
      options: section.options.filter((o) => !mainValueSet.has(o.value.toLowerCase())).slice(0, 10),
    }));
    const additionalItemCount = filteredAdditionalSections.reduce(
      (sum, s) => sum + s.options.length,
      0,
    );

    /* ---- focus sections (shown when focused + empty input) ---- */
    const selectedSet = new Set(selectedValues.map((v) => v.toLowerCase()));
    const filteredFocusSections = focusSections.map((section) => ({
      ...section,
      options: section.options.filter((o) => !selectedSet.has(o.value.toLowerCase())).slice(0, 10),
    }));
    const focusItemCount = filteredFocusSections.reduce((sum, s) => sum + s.options.length, 0);
    const hasFocusContent = focusItemCount > 0 || filteredFocusSections.some((s) => s.isLoading);
    const showFocusState = isOpen && inputValue === '' && hasFocusContent;

    const totalItems = showFocusState
      ? focusItemCount
      : filteredSuggestions.length + (showCreate ? 1 : 0) + additionalItemCount;

    /* ---- keyboard ---- */
    const handleKeyDown = useCallback(
      (e: KeyboardEvent<HTMLInputElement>) => {
        switch (e.key) {
          case 'ArrowDown': {
            e.preventDefault();
            if (!isOpen) {
              setIsOpen(true);
              return;
            }
            setActiveIndex((prev) => (prev < totalItems - 1 ? prev + 1 : 0));
            break;
          }
          case 'ArrowUp': {
            e.preventDefault();
            if (!isOpen) {
              setIsOpen(true);
              return;
            }
            setActiveIndex((prev) => (prev > 0 ? prev - 1 : totalItems - 1));
            break;
          }
          case 'Enter': {
            e.preventDefault();
            if (activeIndex >= 0) {
              if (showFocusState) {
                // Navigate focus sections
                let offset = 0;
                for (const section of filteredFocusSections) {
                  if (activeIndex < offset + section.options.length) {
                    handleSelect(section.options[activeIndex - offset].value);
                    break;
                  }
                  offset += section.options.length;
                }
              } else if (activeIndex < filteredSuggestions.length) {
                handleSelect(filteredSuggestions[activeIndex].value);
              } else if (showCreate && activeIndex === filteredSuggestions.length) {
                handleCreate(inputValue);
              } else {
                // Additional section items
                let offset = filteredSuggestions.length + (showCreate ? 1 : 0);
                for (const section of filteredAdditionalSections) {
                  if (activeIndex < offset + section.options.length) {
                    handleSelect(section.options[activeIndex - offset].value);
                    break;
                  }
                  offset += section.options.length;
                }
              }
            } else if (allowCreate && inputValue.trim()) {
              handleCreate(inputValue);
            }
            break;
          }
          case 'Escape': {
            e.preventDefault();
            setIsOpen(false);
            setActiveIndex(-1);
            break;
          }
          case 'Backspace': {
            if (!inputValue && multiple && selectedValues.length > 0) {
              handleRemove(selectedValues[selectedValues.length - 1]);
            }
            break;
          }
          case 'Tab': {
            setIsOpen(false);
            setActiveIndex(-1);
            break;
          }
        }
      },
      [
        isOpen,
        totalItems,
        activeIndex,
        filteredSuggestions,
        filteredAdditionalSections,
        filteredFocusSections,
        showFocusState,
        showCreate,
        handleSelect,
        handleCreate,
        inputValue,
        allowCreate,
        multiple,
        selectedValues,
        handleRemove,
      ],
    );

    /* ---- scroll active item into view ---- */
    useEffect(() => {
      if (activeIndex >= 0) {
        itemRefs.current[activeIndex]?.scrollIntoView({
          block: 'nearest',
        });
      }
    }, [activeIndex]);

    /* ---- click outside ---- */
    useEffect(() => {
      function handleClickOutside(e: MouseEvent) {
        const target = e.target as Node;
        if (containerRef.current && !containerRef.current.contains(target)) {
          setIsOpen(false);
          setActiveIndex(-1);
        }
      }
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    /* ---- cleanup ---- */
    useEffect(() => {
      return () => clearTimeout(debounceTimerRef.current);
    }, []);

    /* ---- reset item refs ---- */
    useEffect(() => {
      itemRefs.current = itemRefs.current.slice(0, totalItems);
    }, [totalItems]);

    const anyAdditionalContent =
      additionalItemCount > 0 || filteredAdditionalSections.some((s) => s.isLoading);
    const showDropdown =
      showFocusState ||
      (isOpen &&
        inputValue.length >= minChars &&
        (filteredSuggestions.length > 0 || showCreate || isLoading || anyAdditionalContent));

    return (
      <div className={cn('relative w-full max-w-full', className)} ref={containerRef}>
        {/* Label */}
        {label && (
          <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-[var(--text)]">
            {label}
            {required && <span className="text-error ml-0.5">*</span>}
          </label>
        )}

        {/* The field's box with its list, which opens from the box itself. The
            list is beside the box, not in it: the box's click focuses the input */}
        <div ref={fieldBoxRef} className="relative">
          {/* Input container */}
          <div
            className={cn(
              'relative flex flex-wrap items-center gap-1.5',
              'rounded-lg border bg-white transition-colors duration-200',
              'focus-within:border-primary focus-within:ring-primary/20 focus-within:ring-2',
              error
                ? 'border-error focus-within:border-error focus-within:ring-error/20'
                : 'border-[var(--border)]',
              disabled ? 'cursor-not-allowed bg-[var(--bg-secondary)] opacity-60' : 'cursor-text',
              SIZE_STYLES[inputSize],
            )}
            onClick={(e) => {
              if (disabled) return;
              inputRef.current?.focus();
              // A click on the field opens its list, even when the input kept
              // focus after a pick closed it; a chip's remove button doesn't
              if (!isMaxReached && !(e.target as HTMLElement).closest('button')) setIsOpen(true);
            }}
          >
            {/* Selected tags (multi-mode) */}
            {multiple &&
              selectedValues.map((val) => {
                const opt = suggestions.find((s) => s.value === val);
                return (
                  <Tag
                    key={val}
                    label={opt?.label ?? val}
                    variant="primary"
                    size="sm"
                    onRemove={disabled ? undefined : () => handleRemove(val)}
                  />
                );
              })}

            {/* Input */}
            <input
              ref={inputRef}
              id={inputId}
              data-field={fieldName}
              type="text"
              value={inputValue}
              onChange={handleInputValueChange}
              onFocus={() => {
                if (skipNextFocusOpenRef.current) {
                  skipNextFocusOpenRef.current = false;
                  return;
                }
                if (!disabled) setIsOpen(true);
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                multiple && selectedValues.length > 0
                  ? isMaxReached
                    ? `Max ${maxSelections} selected`
                    : 'Add more...'
                  : placeholder
              }
              disabled={disabled || isMaxReached}
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-expanded={showDropdown}
              aria-autocomplete="list"
              aria-controls={showDropdown ? listboxId : undefined}
              aria-activedescendant={
                showDropdown && activeIndex >= 0 ? optionId(activeIndex) : undefined
              }
              className={cn(
                'min-w-[80px] flex-1 border-none bg-transparent p-0 text-[var(--text)] placeholder:text-[var(--text-muted)]',
                'focus:ring-0 focus:outline-none',
                inputSize === 'sm' && 'text-sm',
                inputSize === 'lg' && 'text-base',
              )}
            />

            {/* Right side: loading / clear / dropdown arrow */}
            <div className="flex shrink-0 items-center gap-1">
              {isLoading && <Spinner size="sm" />}
              {!multiple && !disabled && inputValue && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setInputValue('');
                    handleChange('');
                    onInputChange?.('');
                    inputRef.current?.focus();
                  }}
                  className="rounded-full p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-secondary)]"
                  aria-label="Clear"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {!multiple && !disabled && !inputValue && (
                <ChevronDown
                  className={cn(
                    'h-4 w-4 text-[var(--text-muted)] transition-transform duration-200',
                    isOpen && 'rotate-180',
                  )}
                />
              )}
            </div>
          </div>

          {/* Dropdown */}
          {showDropdown && (
            <div
              ref={dropdownRef}
              id={listboxId}
              role="listbox"
              data-lenis-prevent
              aria-multiselectable={multiple}
              className={cn(
                // At least as wide as the trigger, but free to grow to fit
                // option labels (narrow sidebar fields would otherwise clamp the
                // list to an unreadable sliver), never past the screen's edge:
                // it hangs from the side with room, as wide as the room there
                // (a phone's long places). CSS min-width beats max-width, so
                // wide triggers keep their full-width dropdown.
                'scroll-inset absolute z-50 max-h-60 w-max max-w-[22rem] min-w-full overflow-y-auto overscroll-contain',
                dropdown.align === 'right' ? 'right-0' : 'left-0',
                'rounded-lg border border-[var(--border)] bg-white shadow-lg',
                'animate-in fade-in-0 slide-in-from-top-1 duration-150',
                dropdown.side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
              )}
              style={{
                ...roomStyle(dropdown.room, '15rem'),
                ...widthStyle(dropdown.width, '22rem'),
              }}
            >
              {/* ---- Focus sections (empty input + focused) ---- */}
              {showFocusState && (
                <>
                  {filteredFocusSections.map((section) => {
                    if (section.options.length === 0 && !section.isLoading) return null;
                    const sectionStartIdx = filteredFocusSections
                      .slice(0, filteredFocusSections.indexOf(section))
                      .reduce((sum, s) => sum + s.options.length, 0);

                    return (
                      <div key={section.label}>
                        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5">
                          <span className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
                            {section.label}
                          </span>
                          {section.onClear && section.options.length > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                section.onClear!();
                              }}
                              className="hover:text-error flex items-center gap-1 text-xs text-[var(--text-muted)] transition-colors"
                            >
                              <Trash2 className="h-3 w-3" />
                              Clear
                            </button>
                          )}
                        </div>
                        {section.isLoading && section.options.length === 0 && (
                          <div className="flex items-center justify-center gap-2 p-2 text-xs text-[var(--text-muted)]">
                            <Spinner size="sm" />
                            <span>Loading...</span>
                          </div>
                        )}
                        {section.options.map((option, i) => {
                          const globalIdx = sectionStartIdx + i;
                          return (
                            <button
                              key={option.value}
                              ref={(el) => {
                                itemRefs.current[globalIdx] = el;
                              }}
                              id={optionId(globalIdx)}
                              role="option"
                              aria-selected={activeIndex === globalIdx}
                              onClick={() => handleSelect(option.value)}
                              className={cn(
                                'flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors',
                                activeIndex === globalIdx
                                  ? 'text-primary bg-[var(--primary-light)]'
                                  : 'text-[var(--text)] hover:bg-[var(--bg-secondary)]',
                              )}
                            >
                              <div className="min-w-0 flex-1 truncate">{option.label}</div>
                              {option.count !== undefined && (
                                <span className="shrink-0 text-xs text-[var(--text-muted)]">
                                  {option.count.toLocaleString()}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </>
              )}

              {/* ---- Typing-state content ---- */}
              {!showFocusState && (
                <>
                  {/* Loading */}
                  {isLoading && filteredSuggestions.length === 0 && !showCreate && (
                    <div className="flex items-center justify-center gap-2 p-3 text-sm text-[var(--text-muted)]">
                      <Spinner size="sm" />
                      <span>Loading suggestions...</span>
                    </div>
                  )}

                  {/* Suggestions */}
                  {filteredSuggestions.map((option, i) => {
                    const isSelected = selectedValues.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        ref={(el) => {
                          itemRefs.current[i] = el;
                        }}
                        id={optionId(i)}
                        role="option"
                        aria-selected={isSelected || activeIndex === i}
                        onClick={() => handleSelect(option.value)}
                        className={cn(
                          'flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors',
                          activeIndex === i
                            ? 'text-primary bg-[var(--primary-light)]'
                            : 'text-[var(--text)] hover:bg-[var(--bg-secondary)]',
                        )}
                      >
                        {multiple && (
                          <div
                            className={cn(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                              isSelected
                                ? 'border-primary bg-primary text-white'
                                : 'border-[var(--border)]',
                            )}
                          >
                            {isSelected && <Check className="h-3 w-3" />}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate">
                            <OptionHighlight text={option.label} query={inputValue} />
                          </div>
                          {option.description && (
                            <div className="truncate text-xs text-[var(--text-muted)]">
                              {option.description}
                            </div>
                          )}
                        </div>
                        {option.count !== undefined && (
                          <span className="shrink-0 text-xs text-[var(--text-muted)]">
                            {option.count.toLocaleString()}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {/* More results indicator */}
                  {hasMoreResults && (
                    <div className="border-t border-[var(--border)] px-3 py-2 text-center text-xs text-[var(--text-muted)]">
                      {allFiltered.length - 50} more results — type to narrow down
                    </div>
                  )}

                  {/* Create option */}
                  {showCreate && (
                    <button
                      ref={(el) => {
                        itemRefs.current[filteredSuggestions.length] = el;
                      }}
                      id={optionId(filteredSuggestions.length)}
                      role="option"
                      aria-selected={activeIndex === filteredSuggestions.length}
                      onClick={() => handleCreate(inputValue)}
                      className={cn(
                        'flex w-full items-center gap-2 border-t border-[var(--border)] px-3 py-2 text-left text-sm transition-colors',
                        activeIndex === filteredSuggestions.length
                          ? 'text-primary bg-[var(--primary-light)]'
                          : 'text-primary hover:bg-[var(--bg-secondary)]',
                      )}
                    >
                      <span className="bg-primary/10 text-primary flex h-4 w-4 shrink-0 items-center justify-center rounded-full">
                        +
                      </span>
                      <span>{createLabel(inputValue.trim())}</span>
                    </button>
                  )}

                  {/* Additional suggestion sections */}
                  {filteredAdditionalSections.map((section) => {
                    if (section.options.length === 0 && !section.isLoading) return null;
                    const sectionStartIdx =
                      filteredSuggestions.length +
                      (showCreate ? 1 : 0) +
                      filteredAdditionalSections
                        .slice(0, filteredAdditionalSections.indexOf(section))
                        .reduce((sum, s) => sum + s.options.length, 0);

                    return (
                      <div key={section.label}>
                        <div className="border-t border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5">
                          <span className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
                            {section.label}
                          </span>
                        </div>
                        {section.isLoading && section.options.length === 0 && (
                          <div className="flex items-center justify-center gap-2 p-2 text-xs text-[var(--text-muted)]">
                            <Spinner size="sm" />
                            <span>Loading...</span>
                          </div>
                        )}
                        {section.options.map((option, i) => {
                          const globalIdx = sectionStartIdx + i;
                          const isSelected = selectedValues.includes(option.value);
                          return (
                            <button
                              key={option.value}
                              ref={(el) => {
                                itemRefs.current[globalIdx] = el;
                              }}
                              id={optionId(globalIdx)}
                              role="option"
                              aria-selected={isSelected || activeIndex === globalIdx}
                              onClick={() => handleSelect(option.value)}
                              className={cn(
                                'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors',
                                activeIndex === globalIdx
                                  ? 'text-primary bg-[var(--primary-light)]'
                                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                              )}
                            >
                              <div className="min-w-0 flex-1 truncate">
                                <OptionHighlight text={option.label} query={inputValue} />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}

                  {/* No results (non-loading, non-create) */}
                  {!isLoading &&
                    filteredSuggestions.length === 0 &&
                    !showCreate &&
                    !anyAdditionalContent &&
                    inputValue.length >= minChars && (
                      <div className="p-3 text-center text-sm text-[var(--text-muted)]">
                        No matches found
                      </div>
                    )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Error / helper */}
        {error && <p className="text-error mt-1 text-sm">{error}</p>}
        {entryError && !error && (
          <p className="mt-1 text-sm text-[var(--warning-dark)]" role="status">
            {entryError}
          </p>
        )}
        {helperText && !error && !entryError && (
          <p className="mt-1 text-sm text-[var(--text-muted)]">{helperText}</p>
        )}
        {multiple && maxSelections && (
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {selectedValues.length}/{maxSelections} selected
          </p>
        )}
      </div>
    );
  },
);

AutoSuggest.displayName = 'AutoSuggest';

export default AutoSuggest;

/* ---------- helper: highlight match in option label ---------- */

function OptionHighlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  // The typed words where a word starts with them (pune in "Navi Mumbai, Pune"),
  // else the typed text wherever it is
  const parts = markWords(text, query);
  if (parts) {
    return (
      <>
        {parts.map((part, i) =>
          part.marked ? (
            <span key={i} className="text-primary font-semibold">
              {part.text}
            </span>
          ) : (
            <span key={i}>{part.text}</span>
          ),
        )}
      </>
    );
  }

  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const index = lowerText.indexOf(lowerQuery);

  if (index === -1) return <>{text}</>;

  const before = text.slice(0, index);
  const match = text.slice(index, index + query.length);
  const after = text.slice(index + query.length);

  return (
    <>
      {before}
      <span className="text-primary font-semibold">{match}</span>
      {after}
    </>
  );
}
