'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  Star,
  StarOff,
  Trash2,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Mail,
  MailOpen,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Checkbox from '@/components/ui/Checkbox';
import Badge from '@/components/ui/Badge';
import { cn } from '@/lib/utils';
import type { MailListProps, MailFilter } from '@/components/super-admin/email/mail/props';
import type { MailSummary } from '@/types/email-mailbox';

const FILTERS: { value: MailFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'flagged', label: 'Flagged' },
];

const AMBER = '#F59E0B';

/** Short, locale-aware date: today -> time, this year -> "DD MMM", else "DD MMM YYYY". */
function formatDate(date: string | null): string {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d);
  }
  if (d.getFullYear() === now.getFullYear()) {
    return new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short' }).format(d);
  }
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** Primary display name for a row: recipient in Sent/Drafts, otherwise sender. */
function primaryName(m: MailSummary, folderRole: string | null): string {
  const isSentLike = folderRole === 'sent' || folderRole === 'drafts';
  if (isSentLike) {
    const first = m.to[0];
    return first ? first.name || first.address : '(no recipient)';
  }
  return m.from ? m.from.name || m.from.address : '(unknown sender)';
}

export default function MailList({
  messages,
  total,
  page,
  limit,
  onPageChange,
  activeUid,
  onOpen,
  selectedUids,
  onToggleSelect,
  onSelectAll,
  onClearSelect,
  search,
  onSearch,
  filter,
  onFilterChange,
  view,
  onViewChange,
  loading,
  folders,
  folderRole,
  currentFolderPath,
  onBulkFlag,
  onBulkSeen,
  onBulkDelete,
  onBulkMove,
  onBulkCopy,
  onRefresh,
}: MailListProps) {
  const [searchInput, setSearchInput] = useState<string>(search);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the local field in sync when the parent changes the search externally
  // (e.g. clearing on folder switch). Only fires when the prop itself changes,
  // so it never clobbers mid-typing (the prop is stable until debounce resolves).
  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      onSearch(value);
    }, 400);
  };

  const flushSearch = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    onSearch(searchInput);
  };

  const selectedCount = selectedUids.length;
  const hasSelection = selectedCount > 0;
  const allSelected = messages.length > 0 && messages.every((m) => selectedUids.includes(m.uid));

  // Exclude the active folder (custom folders have role=null, so we must use the
  // real path, not the role) from Move/Copy targets.
  const moveTargets = folders.filter((f) => f.path !== currentFolderPath);

  return (
    <div className="flex h-full min-w-0 flex-col bg-[var(--bg)]">
      {/* Toolbar */}
      <div className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--bg)] p-2">
        <div className="flex items-center gap-2">
          <div className="pl-1">
            <Checkbox
              checked={allSelected}
              onChange={(e) => (e.target.checked ? onSelectAll() : onClearSelect())}
              aria-label="Select all messages"
            />
          </div>

          {hasSelection ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Badge variant="info" size="sm">
                {selectedCount} selected
              </Badge>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                tooltip="Mark read"
                aria-label="Mark read"
                onClick={() => onBulkSeen(true)}
              >
                <MailOpen className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                tooltip="Mark unread"
                aria-label="Mark unread"
                onClick={() => onBulkSeen(false)}
              >
                <Mail className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                tooltip="Flag"
                aria-label="Flag"
                onClick={() => onBulkFlag(true)}
              >
                <Star className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                tooltip="Unflag"
                aria-label="Unflag"
                onClick={() => onBulkFlag(false)}
              >
                <StarOff className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-error h-8 w-8"
                tooltip="Delete"
                aria-label="Delete"
                onClick={onBulkDelete}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              <select
                value=""
                aria-label="Move selected to folder"
                onChange={(e) => {
                  const target = e.target.value;
                  if (target) onBulkMove(target);
                  e.currentTarget.value = '';
                }}
                className="focus:border-primary ml-auto h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-sm text-[var(--text)] focus:outline-none"
              >
                <option value="">Move to…</option>
                {moveTargets.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.name}
                  </option>
                ))}
              </select>
              <select
                value=""
                aria-label="Copy selected to folder"
                onChange={(e) => {
                  const target = e.target.value;
                  if (target) onBulkCopy(target);
                  e.currentTarget.value = '';
                }}
                className="focus:border-primary h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-sm text-[var(--text)] focus:outline-none"
              >
                <option value="">Copy to…</option>
                {moveTargets.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => onFilterChange(f.value)}
                    className={cn(
                      'h-8 px-3 text-sm transition-colors',
                      filter === f.value
                        ? 'bg-primary text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
                {(
                  [
                    ['threads', 'Conversations'],
                    ['messages', 'Messages'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => onViewChange(v)}
                    className={cn(
                      'h-8 px-3 text-sm transition-colors',
                      view === v
                        ? 'bg-primary text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto h-8 w-8"
                tooltip="Refresh"
                aria-label="Refresh"
                onClick={onRefresh}
              >
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              </Button>
            </div>
          )}
        </div>

        {/* Search */}
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            flushSearch();
          }}
        >
          <Input
            inputSize="sm"
            type="search"
            placeholder="Search mail…"
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
            aria-label="Search mail"
          />
        </form>
      </div>

      {/* Message list */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div>
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="flex items-start gap-3 border-b border-[var(--border)] px-3 py-2.5"
              >
                <div className="mt-0.5 h-[18px] w-[18px] shrink-0 animate-pulse rounded bg-[var(--bg-tertiary)]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-1/3 animate-pulse rounded bg-[var(--bg-tertiary)]" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--bg-tertiary)]" />
                </div>
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
            <Inbox className="h-10 w-10 text-[var(--text-tertiary)]" />
            <p className="text-sm text-[var(--text-secondary)]">No messages</p>
          </div>
        ) : (
          <ul>
            {messages.map((m) => {
              const isActive = activeUid === m.uid;
              const isSelected = selectedUids.includes(m.uid);
              return (
                <li key={m.uid}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpen(m.uid)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpen(m.uid);
                      }
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-2 border-b border-[var(--border)] px-3 py-2 text-left transition-colors',
                      isActive ? 'bg-[var(--bg-secondary)]' : 'hover:bg-[var(--bg-secondary)]',
                    )}
                  >
                    <div
                      className="pt-0.5"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={isSelected}
                        onChange={() => onToggleSelect(m.uid)}
                        aria-label={`Select message: ${m.subject || '(no subject)'}`}
                      />
                    </div>

                    <Star
                      aria-hidden
                      fill={m.flagged ? AMBER : 'none'}
                      style={m.flagged ? { color: AMBER } : undefined}
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0',
                        !m.flagged && 'text-[var(--text-tertiary)]',
                      )}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            'truncate text-sm',
                            m.seen
                              ? 'font-medium text-[var(--text-secondary)]'
                              : 'font-semibold text-[var(--text)]',
                          )}
                        >
                          {primaryName(m, folderRole)}
                        </span>
                        <span className="ml-auto shrink-0 text-xs text-[var(--text-tertiary)]">
                          {formatDate(m.date)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className={cn(
                            'truncate text-sm',
                            m.seen
                              ? 'text-[var(--text-tertiary)]'
                              : 'font-medium text-[var(--text-secondary)]',
                          )}
                        >
                          {m.subject || '(no subject)'}
                        </span>
                        {m.hasAttachments && (
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer / pagination */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] p-2 text-sm text-[var(--text-secondary)]">
        <span className="truncate">
          {total} message{total === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ChevronLeft className="h-4 w-4" />}
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Prev
          </Button>
          <span className="whitespace-nowrap text-[var(--text-secondary)]">Page {page}</span>
          <Button
            variant="ghost"
            size="sm"
            rightIcon={<ChevronRight className="h-4 w-4" />}
            disabled={page * limit >= total}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
