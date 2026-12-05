'use client';

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  type KeyboardEvent,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  Search,
  X,
  Clock,
  TrendingUp,
  Briefcase,
  MapPin,
  Building2,
  Trash2,
  ArrowRight,
  CornerDownLeft,
  Wrench,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { markWords, matchRank } from '@/lib/search-highlight';
import {
  useAutocomplete,
  useSearchHistory,
  usePopularSearches,
  useAddToSearchHistory,
  useClearSearchHistory,
} from '@/hooks/use-search';
import { useSuggest } from '@/hooks/use-suggestions';
import { roomStyle, usePopoverPlacement } from '@/hooks/use-popover-placement';
import { useAuthStore } from '@/store/auth.store';
import Spinner from '@/components/ui/Spinner';
import type { AutocompleteResult, SuggestionType } from '@/types/search';

/* ---------- types ---------- */

export type SearchBarType = 'jobs' | 'candidates' | 'companies' | 'all';

/** A company hiring, picked from a job search box's suggestions ("Jobs at Nasdaq") */
export interface SearchBarCompany {
  id: string;
  name: string;
  logo: string | null;
}

interface SearchBarProps {
  placeholder?: string;
  /**
   * What the suggestions are about: jobs / all (job titles, skills,
   * companies, places), candidates (roles, skills, places), companies
   * (company names).
   */
  searchType?: SearchBarType;
  /** Initial query value */
  defaultValue?: string;
  /** Called when user submits a search (enter key or click) */
  onSearch?: (query: string) => void;
  /** Called when suggestion is selected */
  onSelect?: (item: AutocompleteResult) => void;
  /**
   * A place picked from the suggestions ("Pune" typed in the keyword box):
   * set as the location filter instead of searched as words. The box is
   * cleared. Without it, a place is searched like any suggestion.
   */
  onLocationSelect?: (place: string) => void;
  /**
   * A company hiring, picked from the suggestions: offered as "Jobs at …" and
   * applied as the Company filter rather than its name searched as words.
   * Without it, a company suggestion is searched like any other.
   */
  onCompanySelect?: (company: SearchBarCompany) => void;
  /**
   * The box keeps a picked company's name (forms searched by their own
   * button); otherwise it empties, the Company filter naming the company.
   */
  keepCompanyName?: boolean;
  /** Size variant */
  size?: 'sm' | 'md' | 'lg';
  /** Full-width mode (e.g., for hero sections) */
  fullWidth?: boolean;
  /** Show search type tabs */
  showTypeTabs?: boolean;
  /** Additional className */
  className?: string;
  /** Auto-focus on mount */
  autoFocus?: boolean;
  /**
   * A control at the field's right end while it is empty (the search syntax
   * help). Once there is text the clear (×) button takes its place. Pages
   * used to draw it on top of the field and hide it by the SUBMITTED words,
   * so while new words were typed it covered the × (18 Nov 2026).
   */
  trailing?: ReactNode;
}

type NavigableItem = {
  id: string;
  label: string;
  type: 'query' | 'suggestion' | 'history' | 'popular' | 'seeded';
  data?: AutocompleteResult;
};

/* ---------- constants ---------- */

const TYPE_ICONS: Record<SuggestionType, typeof Briefcase> = {
  job_title: Briefcase,
  skill: Wrench,
  company: Building2,
  location: MapPin,
};

const TYPE_LABELS: Record<SuggestionType, string> = {
  job_title: 'Job Title',
  skill: 'Skill',
  company: 'Company',
  location: 'Location',
};

const SIZE_STYLES = {
  sm: {
    input: 'h-9 text-sm pl-9 pr-8',
    icon: 'left-2.5 h-4 w-4',
    clear: 'right-2 h-4 w-4',
    dropdown: 'text-sm',
  },
  md: {
    input: 'h-11 text-sm pl-10 pr-9',
    icon: 'left-3 h-4.5 w-4.5',
    clear: 'right-2.5 h-4 w-4',
    dropdown: 'text-sm',
  },
  lg: {
    // h-12 (48 px) matches Button lg so SearchBar lines up cleanly with
    // the Search button + ExperienceSelect lg + AutoSuggest lg.
    input: 'h-12 text-base pl-11 pr-10',
    icon: 'left-3 h-5 w-5',
    clear: 'right-3 h-5 w-5',
    dropdown: 'text-base',
  },
};

/** The row styles: the keyboard's row is marked; the pointer only shows hover. */
const rowClass = (active: boolean, muted = false) =>
  cn(
    'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors',
    active
      ? 'text-primary bg-[var(--primary-light)]'
      : cn(
          muted ? 'text-[var(--text-secondary)]' : 'text-[var(--text)]',
          'hover:bg-[var(--bg-secondary)]',
        ),
  );

/* ---------- component ---------- */

export default function SearchBar({
  placeholder = 'Search jobs, skills, companies...',
  searchType = 'all',
  defaultValue = '',
  onSearch,
  onSelect,
  onLocationSelect,
  onCompanySelect,
  keepCompanyName = false,
  size = 'md',
  fullWidth = false,
  showTypeTabs = false,
  className,
  autoFocus = false,
  trailing,
}: SearchBarProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  /* ---- state ---- */
  const [query, setQuery] = useState(defaultValue);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  // The row the arrow keys moved to, for the list it was picked in. The
  // pointer never moves it: a list redrawn under a resting pointer used to
  // "hover" a suggestion, and Enter then searched that suggestion instead
  // of the words typed. Enter searches the typed words unless the arrow
  // keys chose a row.
  const [keyboardRow, setKeyboardRow] = useState<{ index: number; list: string }>({
    index: -1,
    list: '',
  });
  const [activeType, setActiveType] = useState<SearchBarType>(searchType);

  /* ---- refs ---- */
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  /* ---- a11y: unique listbox id ----
     Per-instance id so multiple SearchBars on the same page don't
     collide (the public job listing shell + hero search both render
     on /jobs, for example). `aria-controls` / `aria-owns` reference
     this id but ONLY when the dropdown is actually in the DOM —
     axe-core / Lighthouse flag aria-* attributes that point at a
     non-existent target ("[aria-*] attributes do not have valid
     values"). */
  const reactId = useId();
  const listboxId = `search-listbox-${reactId.replace(/[:]/g, '')}`;
  // max-h-[400px] + padding: up when there's no room below, in the window or
  // the pane the bar is in
  const dropdown = usePopoverPlacement(containerRef, isOpen, 420);

  /* ---- queries ---- */
  const { data: autocompleteData, isLoading: isLoadingAutocomplete } = useAutocomplete(
    debouncedQuery,
    activeType,
  );
  const { data: historyData } = useSearchHistory();
  const { data: popularData } = usePopularSearches();
  const addToHistory = useAddToSearchHistory();
  const clearHistory = useClearSearchHistory();

  const suggestions = useMemo(() => autocompleteData?.data?.suggestions ?? [], [autocompleteData]);
  // This box's own past searches: job searches in a jobs box, CV searches in
  // a candidates box (the companies page keeps its own history)
  const history = useMemo(() => {
    if (activeType === 'companies') return [];
    const own = activeType === 'candidates' ? 'candidate' : 'job';
    return (historyData?.data?.history ?? []).filter((h) => !h.type || h.type === own);
  }, [historyData, activeType]);
  const popular = useMemo(() => popularData?.data?.searches ?? [], [popularData]);
  // Past searches that fit what's typed, offered first ("web d" → "web developer pune")
  const recentMatches = useMemo(() => {
    if (!isAuthenticated || debouncedQuery.length < 2) return [];
    const typed = debouncedQuery.toLowerCase();
    return history
      .filter((h) => {
        const rank = matchRank(h.query, debouncedQuery);
        return rank >= 0 && rank <= 1 && h.query.trim().toLowerCase() !== typed;
      })
      .slice(0, 2);
  }, [isAuthenticated, debouncedQuery, history]);

  /* ---- seeded suggestions from suggestions index ----
     Titles and skills: not for the companies box, which suggests names. */
  const seedsWanted = activeType !== 'companies';
  const { suggestions: seedSkills, isLoading: isLoadingSeedSkills } = useSuggest({
    category: 'skill',
    query: debouncedQuery,
    limit: 5,
    minChars: 2,
    enabled: seedsWanted,
  });
  const { suggestions: seedJobTitles, isLoading: isLoadingSeedTitles } = useSuggest({
    category: 'job_title',
    query: debouncedQuery,
    limit: 5,
    minChars: 2,
    enabled: seedsWanted,
  });
  const isLoadingSeedSuggestions = seedsWanted && (isLoadingSeedSkills || isLoadingSeedTitles);

  const seededSuggestions = useMemo(() => {
    if (!seedsWanted || debouncedQuery.length < 2) return [];
    const existingTexts = new Set(suggestions.map((s) => s.text.toLowerCase()));
    const items: { text: string; category: string }[] = [];
    const add = (text: string, category: string) => {
      const key = text.toLowerCase();
      if (existingTexts.has(key)) return;
      existingTexts.add(key);
      items.push({ text, category });
    };
    for (const s of seedJobTitles) add(s, 'job_title');
    for (const s of seedSkills) add(s, 'skill');
    return items.slice(0, 8);
  }, [seedsWanted, debouncedQuery, suggestions, seedJobTitles, seedSkills]);

  /* ---- suggestions grouped by kind, in the order the server ranked them ---- */
  const groupedSuggestions = useMemo(() => {
    const groups = new Map<SuggestionType, AutocompleteResult[]>();
    for (const s of suggestions) {
      const group = groups.get(s.type) ?? [];
      group.push(s);
      groups.set(s.type, group);
    }
    return [...groups.entries()];
  }, [suggestions]);

  /* ---- flat list of navigable rows, in the order they're drawn ---- */
  const navigableItems = useMemo((): NavigableItem[] => {
    const items: NavigableItem[] = [];
    if (debouncedQuery.length >= 2) {
      // The words as typed come first: what Enter searches
      items.push({ id: `${listboxId}-query`, label: query.trim(), type: 'query' });
      recentMatches.forEach((h, i) => {
        items.push({ id: `${listboxId}-recent-${i}`, label: h.query, type: 'history' });
      });
      groupedSuggestions.forEach(([kind, group]) => {
        group.forEach((s, i) => {
          items.push({
            id: `${listboxId}-${kind}-${i}`,
            label: s.text,
            type: 'suggestion',
            data: s,
          });
        });
      });
      seededSuggestions.forEach((s, i) => {
        items.push({ id: `${listboxId}-seeded-${i}`, label: s.text, type: 'seeded' });
      });
    } else if (!debouncedQuery) {
      // Show history first, then popular
      if (isAuthenticated && history.length > 0) {
        history.slice(0, 5).forEach((h, i) => {
          items.push({ id: `${listboxId}-history-${i}`, label: h.query, type: 'history' });
        });
      }
      if (popular.length > 0) {
        popular.slice(0, 5).forEach((p, i) => {
          items.push({ id: `${listboxId}-popular-${i}`, label: p.query, type: 'popular' });
        });
      }
    }
    return items;
  }, [
    listboxId,
    debouncedQuery,
    query,
    recentMatches,
    groupedSuggestions,
    seededSuggestions,
    isAuthenticated,
    history,
    popular,
  ]);

  // The list as drawn: a keyboard row belongs to it and lapses when it changes
  const listKey = `${activeType}\u0000${debouncedQuery}\u0000${navigableItems
    .map((item) => (item.type === 'query' ? 'q' : item.label))
    .join('\u0001')}`;
  const activeIndex = keyboardRow.list === listKey ? keyboardRow.index : -1;
  const moveTo = useCallback(
    (index: number) => {
      setKeyboardRow({ index, list: listKey });
      itemRefs.current[index]?.scrollIntoView({ block: 'nearest' });
    },
    [listKey],
  );

  /* ---- debounced query update ---- */
  const handleInputChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setQuery(value);
    setIsOpen(true);
    setKeyboardRow({ index: -1, list: '' });

    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      setDebouncedQuery(value.trim());
    }, 250);
  }, []);

  /* ---- search history (jobs and candidates; the companies page keeps its own) ---- */
  const remember = useCallback(
    (text: string) => {
      if (!isAuthenticated || activeType === 'companies') return;
      addToHistory.mutate({
        query: text,
        type: activeType === 'candidates' ? 'candidate' : 'job',
      });
    },
    [isAuthenticated, activeType, addToHistory],
  );

  const closeDropdown = useCallback(() => {
    clearTimeout(debounceTimerRef.current);
    setIsOpen(false);
    setDebouncedQuery('');
    setKeyboardRow({ index: -1, list: '' });
    inputRef.current?.blur();
  }, []);

  /* ---- submit ---- */
  const handleSubmit = useCallback(
    (searchQuery: string) => {
      const trimmed = searchQuery.trim();
      if (!trimmed) return;
      setQuery(trimmed);
      closeDropdown();
      remember(trimmed);
      onSearch?.(trimmed);
    },
    [closeDropdown, remember, onSearch],
  );

  /* ---- selection ---- */
  const handleSelectSuggestion = useCallback(
    (item: AutocompleteResult) => {
      // A place typed in the keyword box is where, not what
      if (item.type === 'location' && onLocationSelect) {
        setQuery('');
        closeDropdown();
        onLocationSelect(item.text);
        return;
      }
      // "Jobs at …": the company's jobs (its Company filter), not its name as words
      if (item.type === 'company' && item.id && onCompanySelect) {
        setQuery(keepCompanyName ? item.text : '');
        closeDropdown();
        onCompanySelect({ id: item.id, name: item.text, logo: item.logo ?? null });
        return;
      }
      setQuery(item.text);
      closeDropdown();
      remember(item.text);
      if (onSelect) {
        onSelect(item);
      } else if (onSearch) {
        onSearch(item.text);
      }
    },
    [
      onLocationSelect,
      onCompanySelect,
      keepCompanyName,
      closeDropdown,
      remember,
      onSelect,
      onSearch,
    ],
  );

  const handleSelectItem = useCallback(
    (item: NavigableItem) => {
      if (item.type === 'suggestion' && item.data) {
        handleSelectSuggestion(item.data);
      } else if (item.type === 'query') {
        handleSubmit(query);
      } else {
        handleSubmit(item.label);
      }
    },
    [handleSelectSuggestion, handleSubmit, query],
  );

  /* ---- keyboard navigation ---- */
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      // An IME composing (Hindi, Japanese…): its Enter confirms the word
      if (e.nativeEvent.isComposing) return;
      if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        setIsOpen(true);
        return;
      }

      switch (e.key) {
        case 'ArrowDown': {
          if (navigableItems.length === 0) return;
          e.preventDefault();
          moveTo(activeIndex < navigableItems.length - 1 ? activeIndex + 1 : 0);
          break;
        }
        case 'ArrowUp': {
          if (navigableItems.length === 0) return;
          e.preventDefault();
          moveTo(activeIndex > 0 ? activeIndex - 1 : navigableItems.length - 1);
          break;
        }
        case 'Enter': {
          e.preventDefault();
          // The arrow keys' row, else exactly what was typed
          if (isOpen && activeIndex >= 0 && navigableItems[activeIndex]) {
            handleSelectItem(navigableItems[activeIndex]);
          } else {
            handleSubmit(query);
          }
          break;
        }
        case 'Escape': {
          e.preventDefault();
          setIsOpen(false);
          setKeyboardRow({ index: -1, list: '' });
          inputRef.current?.blur();
          break;
        }
        case 'Tab': {
          setIsOpen(false);
          setKeyboardRow({ index: -1, list: '' });
          break;
        }
      }
    },
    [isOpen, activeIndex, navigableItems, moveTo, handleSelectItem, handleSubmit, query],
  );

  /* ---- clear ---- */
  const handleClear = useCallback(() => {
    clearTimeout(debounceTimerRef.current);
    setQuery('');
    setDebouncedQuery('');
    setKeyboardRow({ index: -1, list: '' });
    inputRef.current?.focus();
    onSearch?.('');
  }, [onSearch]);

  /* ---- click outside ---- */
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        inputRef.current &&
        !inputRef.current.contains(target)
      ) {
        setIsOpen(false);
        setKeyboardRow({ index: -1, list: '' });
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /* ---- reset refs array on item count change ---- */
  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, navigableItems.length);
  }, [navigableItems.length]);

  /* ---- cleanup debounce ---- */
  useEffect(() => {
    return () => clearTimeout(debounceTimerRef.current);
  }, []);

  /* ---- sync defaultValue ---- */
  useEffect(() => {
    setQuery(defaultValue);
  }, [defaultValue]);

  const styles = SIZE_STYLES[size];
  const showDropdown =
    isOpen && (navigableItems.length > 0 || isLoadingAutocomplete || isLoadingSeedSuggestions);

  /* ---- a row's props: its place in the list, for the keyboard and screen readers ---- */
  const rowProps = (index: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      itemRefs.current[index] = el;
    },
    id: navigableItems[index]?.id,
    role: 'option' as const,
    type: 'button' as const,
    'aria-selected': activeIndex === index,
    // Keep the input focused while a row is clicked
    onMouseDown: (e: ReactMouseEvent) => e.preventDefault(),
  });

  let flatIndexCounter = 0;

  return (
    <div
      ref={containerRef}
      className={cn('relative', fullWidth ? 'w-full' : 'w-full max-w-2xl', className)}
    >
      {/* Type tabs */}
      {showTypeTabs && (
        <div className="mb-2 flex gap-1">
          {(['all', 'jobs', 'candidates'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setActiveType(t);
                setDebouncedQuery(query.trim());
              }}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                activeType === t
                  ? 'bg-primary text-white'
                  : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:bg-[var(--border)]',
              )}
            >
              {t === 'all' ? 'All' : t === 'jobs' ? 'Jobs' : 'Candidates'}
            </button>
          ))}
        </div>
      )}

      {/* Input field */}
      <div className="relative">
        {/* Suggestions loading: the spinner stands in for the magnifier. At
            the right end it sat beside the ×, past the room the text keeps
            clear there, so longer words ran under it. */}
        {isLoadingAutocomplete && debouncedQuery.length >= 2 ? (
          <span
            className={cn(
              'pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center justify-center',
              styles.icon,
            )}
          >
            <Spinner size="sm" />
          </span>
        ) : (
          <Search
            className={cn(
              'pointer-events-none absolute top-1/2 -translate-y-1/2 text-[var(--text-muted)]',
              styles.icon,
            )}
          />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleInputChange}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          // The ARIA 1.2 combobox: the input owns the popup it controls
          role="combobox"
          aria-label={placeholder}
          aria-expanded={showDropdown}
          aria-haspopup="listbox"
          aria-autocomplete="list"
          aria-controls={showDropdown ? listboxId : undefined}
          aria-activedescendant={
            showDropdown && activeIndex >= 0 ? navigableItems[activeIndex]?.id : undefined
          }
          className={cn(
            // rounded-lg matches Button + AutoSuggest + ExperienceSelect for
            // a uniform corner radius across every search-row element.
            'w-full rounded-lg border border-[var(--border)] bg-white text-[var(--text)]',
            'transition-all duration-200 placeholder:text-[var(--text-muted)]',
            'focus:border-primary focus:ring-primary/20 focus:ring-2 focus:outline-none',
            'hover:border-[var(--text-muted)]',
            styles.input,
            // The trailing control is 24 px, wider than the small sizes' ×
            trailing && 'pr-10',
          )}
        />

        {/* One control at the right end: the × while there is text, else the
            page's trailing control (search syntax help) */}
        {(query || trailing) && (
          <div className="absolute top-1/2 right-0 flex -translate-y-1/2 items-center pr-2.5">
            {query ? (
              <button
                type="button"
                onClick={handleClear}
                className="rounded-full p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-secondary)]"
                aria-label="Clear search"
              >
                <X className={styles.clear} />
              </button>
            ) : (
              trailing
            )}
          </div>
        )}
      </div>

      {/* Dropdown */}
      {showDropdown && (
        <div
          ref={dropdownRef}
          id={listboxId}
          role="listbox"
          data-lenis-prevent
          className={cn(
            'absolute right-0 left-0 z-50',
            'scroll-inset max-h-[400px] overflow-y-auto overscroll-contain',
            'rounded-xl border border-[var(--border)] bg-white shadow-lg',
            'animate-slide-down',
            dropdown.side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
            styles.dropdown,
          )}
          style={roomStyle(dropdown.room, '400px')}
        >
          {debouncedQuery.length >= 2 && (
            <div className="py-1">
              {/* The words as typed: what Enter searches */}
              {(() => {
                const idx = flatIndexCounter++;
                return (
                  <button
                    {...rowProps(idx)}
                    onClick={() => handleSubmit(query)}
                    className={cn(rowClass(activeIndex === idx), 'group')}
                  >
                    <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                    <span className="min-w-0 flex-1 truncate">
                      Search for <span className="font-semibold">&ldquo;{query.trim()}&rdquo;</span>
                    </span>
                    <CornerDownLeft
                      className={cn(
                        'h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]',
                        activeIndex === idx || activeIndex < 0 ? 'opacity-100' : 'opacity-0',
                      )}
                      aria-hidden
                    />
                  </button>
                );
              })()}

              {/* Their own past searches that fit what's typed */}
              {recentMatches.map((h) => {
                const idx = flatIndexCounter++;
                return (
                  <button
                    key={`recent-${h.query}`}
                    {...rowProps(idx)}
                    onClick={() => handleSubmit(h.query)}
                    className={rowClass(activeIndex === idx)}
                  >
                    <Clock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                    <span className="min-w-0 flex-1 truncate">
                      <HighlightMatch text={h.query} query={debouncedQuery} />
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--text-muted)]">Recent</span>
                  </button>
                );
              })}

              {/* Loading state */}
              {isLoadingAutocomplete &&
                suggestions.length === 0 &&
                seededSuggestions.length === 0 && (
                  <div className="flex items-center justify-center gap-2 p-3 text-[var(--text-muted)]">
                    <Spinner size="sm" />
                    <span>Searching...</span>
                  </div>
                )}

              {/* Autocomplete suggestions (grouped by type) */}
              {groupedSuggestions.map(([type, items]) => {
                const Icon = TYPE_ICONS[type] ?? Search;
                return (
                  <div key={type}>
                    <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      {TYPE_LABELS[type] ?? type}
                      {type === 'location' && onLocationSelect && (
                        <span className="ml-1 font-normal tracking-normal normal-case">
                          · sets the location
                        </span>
                      )}
                    </div>
                    {items.map((item) => {
                      const idx = flatIndexCounter++;
                      // A company hiring: "Jobs at Nasdaq", its Company filter
                      const jobsAt = type === 'company' && Boolean(item.id && onCompanySelect);
                      return (
                        <button
                          key={`${type}-${item.id ?? item.text}`}
                          {...rowProps(idx)}
                          onClick={() => handleSelectSuggestion(item)}
                          className={cn(rowClass(activeIndex === idx), 'group')}
                        >
                          <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                          <span className="min-w-0 flex-1 truncate">
                            {jobsAt && 'Jobs at '}
                            <HighlightMatch text={item.text} query={debouncedQuery} />
                          </span>
                          {item.count !== undefined && item.count > 0 && (
                            <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                              {item.count.toLocaleString()}
                            </span>
                          )}
                          <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)] opacity-0 group-hover:opacity-100" />
                        </button>
                      );
                    })}
                  </div>
                );
              })}

              {/* Seeded suggestions section */}
              {(seededSuggestions.length > 0 || isLoadingSeedSuggestions) && (
                <div>
                  <div className="border-t border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Suggestions
                  </div>
                  {isLoadingSeedSuggestions && seededSuggestions.length === 0 && (
                    <div className="flex items-center justify-center gap-2 p-2 text-xs text-[var(--text-muted)]">
                      <Spinner size="sm" />
                      <span>Loading...</span>
                    </div>
                  )}
                  {seededSuggestions.map((item) => {
                    const idx = flatIndexCounter++;
                    const Icon = item.category === 'skill' ? Wrench : Briefcase;
                    return (
                      <button
                        key={`seeded-${item.text}`}
                        {...rowProps(idx)}
                        onClick={() => handleSubmit(item.text)}
                        className={rowClass(activeIndex === idx, true)}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        <span className="min-w-0 flex-1 truncate">
                          <HighlightMatch text={item.text} query={debouncedQuery} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* No suggestions: the typed words are still searched */}
              {!isLoadingAutocomplete &&
                !isLoadingSeedSuggestions &&
                suggestions.length === 0 &&
                seededSuggestions.length === 0 && (
                  <div className="px-3 pt-1 pb-2 text-xs text-[var(--text-muted)]">
                    No suggestions for &ldquo;{debouncedQuery}&rdquo;. Press Enter to search it.
                  </div>
                )}
            </div>
          )}

          {/* Empty state: show history + popular */}
          {!debouncedQuery && (
            <div className="py-1">
              {/* Recent searches */}
              {isAuthenticated && history.length > 0 && (
                <div>
                  <div className="flex items-center justify-between px-3 py-1.5">
                    <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      Recent Searches
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        clearHistory.mutate();
                      }}
                      className="hover:text-error flex items-center gap-1 text-[11px] text-[var(--text-muted)] transition-colors"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  </div>
                  {history.slice(0, 5).map((h) => {
                    const idx = flatIndexCounter++;
                    return (
                      <button
                        key={`history-${h.query}`}
                        {...rowProps(idx)}
                        onClick={() => handleSubmit(h.query)}
                        className={rowClass(activeIndex === idx)}
                      >
                        <Clock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        <span className="min-w-0 flex-1 truncate">{h.query}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Popular searches */}
              {popular.length > 0 && (
                <div>
                  {isAuthenticated && history.length > 0 && (
                    <div className="mx-3 border-t border-[var(--border)]" />
                  )}
                  <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Trending Searches
                  </div>
                  {popular.slice(0, 5).map((p) => {
                    const idx = flatIndexCounter++;
                    return (
                      <button
                        key={`popular-${p.query}`}
                        {...rowProps(idx)}
                        onClick={() => handleSubmit(p.query)}
                        className={rowClass(activeIndex === idx)}
                      >
                        <TrendingUp className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        <span className="min-w-0 flex-1 truncate">{p.query}</span>
                        {p.count > 0 && (
                          <span className="shrink-0 text-xs text-[var(--text-muted)]">
                            {p.count.toLocaleString()} searches
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Keyboard hint */}
          <div className="flex items-center gap-3 border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-[var(--border)] bg-[var(--bg-secondary)] px-1 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>
              navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-[var(--border)] bg-[var(--bg-secondary)] px-1 py-0.5 font-mono text-[10px]">
                ↵
              </kbd>
              {activeIndex > 0 ? 'select' : 'search'}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-[var(--border)] bg-[var(--bg-secondary)] px-1 py-0.5 font-mono text-[10px]">
                esc
              </kbd>
              close
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- helper: highlight match ---------- */

/**
 * A suggestion with the typed words in bold where a word starts with them:
 * "web dev" bolds "Senior **Web** **Dev**eloper".
 */
function HighlightMatch({ text, query }: { text: string; query: string }) {
  const parts = markWords(text, query);
  if (!parts) return <>{text}</>;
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
