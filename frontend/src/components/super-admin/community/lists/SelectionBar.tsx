'use client';

import type { RefObject } from 'react';
import { ChevronUp, Download, Loader2, X } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Tooltip from '@/components/ui/Tooltip';
import type { BulkSelect } from '@/hooks/use-bulk-select';
import { cn } from '@/lib/utils';
import type { PostStatus } from '@/types/community-admin';
import ActionMenu, { type MenuAction } from '../ActionMenu';
import BottomBar from '../BottomBar';
import { ACTIONS, actionLabel, type ListAction } from './actions';
import { posts } from './ListDialogs';

/** Choosing posts in a list, and what can be done to all of them (PLAN.md 6.5). */

/** Above the list: choose the page, or every post that matches. */
export function SelectionRow({
  selection,
  pageIds,
  total,
  narrowed,
  choosing,
  cap,
  onSelectAll,
}: {
  selection: BulkSelect;
  pageIds: string[];
  /** How many match, on every page */
  total: number;
  narrowed: boolean;
  choosing: boolean;
  /** More match than can be chosen at once, so only the first ones were */
  cap: { max: number; total: number } | null;
  onSelectAll: () => void;
}) {
  const { count } = selection;
  return (
    <div className="space-y-2 rounded-xl border border-[var(--border)] bg-white px-4 py-2.5 text-sm">
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
        <Checkbox
          checked={selection.allOnPage(pageIds)}
          indeterminate={selection.someOnPage(pageIds)}
          onChange={(e) => selection.setPage(pageIds, e.target.checked)}
          label="Select this page"
        />
        <p aria-live="polite" className="font-medium text-[var(--text)]">
          {count > 0 ? `${posts(count)} selected` : ''}
        </p>
        {total > pageIds.length && count < total && !cap && (
          <button
            type="button"
            disabled={choosing}
            onClick={onSelectAll}
            className="text-primary focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1.5 rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
          >
            {choosing && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {narrowed ? `Select all ${posts(total)} that match` : `Select all ${posts(total)}`}
          </button>
        )}
        {count > 0 && (
          <button
            type="button"
            onClick={selection.clear}
            className="focus-visible:ring-primary/50 min-h-9 rounded-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text)] hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Clear selection
          </button>
        )}
      </div>
      {cap && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
          {posts(cap.total)} match, and up to {cap.max.toLocaleString('en-IN')} can be changed at
          once, so the first {cap.max.toLocaleString('en-IN')} were selected. When they’re done, run
          it again for the rest.
        </p>
      )}
    </div>
  );
}

/**
 * Along the bottom of the screen while posts are selected. Screens without
 * room for all its buttons get one menu.
 */
export function SelectionBar({
  listRef,
  status,
  count,
  actions,
  onAction,
  onExport,
  onClear,
  disabled,
}: {
  listRef: RefObject<HTMLElement | null>;
  status: PostStatus;
  count: number;
  actions: ListAction[];
  onAction: (action: ListAction) => void;
  /** Left out when this person can't export */
  onExport?: () => void;
  onClear: () => void;
  disabled: boolean;
}) {
  if (count === 0) return null;

  const item = (action: ListAction): MenuAction => ({
    key: action,
    label: actionLabel(action, status),
    icon: ACTIONS[action].icon,
    danger: ACTIONS[action].danger,
    run: () => onAction(action),
  });
  // Deleting comes last, below a line
  const safe: MenuAction[] = actions.filter((a) => !ACTIONS[a].danger).map(item);
  if (onExport) safe.push({ key: 'export', label: 'Export', icon: Download, run: onExport });
  const menu = [
    ...safe,
    ...actions
      .filter((a) => ACTIONS[a].danger)
      .map((a) => ({ ...item(a), apart: safe.length > 0 })),
  ];

  return (
    <BottomBar alongside={listRef} label="Change the selected posts">
      <p className="mr-auto min-w-0 text-sm font-semibold text-[var(--text)]">
        {posts(count)} selected
      </p>
      <div className="hidden flex-wrap items-center gap-2 2xl:flex">
        {menu.map(({ key, label, icon: Icon, danger, run }) => (
          <Button
            key={key}
            size="sm"
            variant="outline"
            disabled={disabled}
            leftIcon={<Icon className="h-4 w-4" aria-hidden="true" />}
            onClick={run}
            className={cn(danger && 'text-error')}
          >
            {label}
          </Button>
        ))}
      </div>
      {menu.length > 0 && (
        <div className="2xl:hidden">
          <ActionMenu
            label={`Change ${posts(count)}`}
            items={menu}
            disabled={disabled}
            className={cn(buttonVariants({ size: 'sm' }), 'min-h-11 sm:min-h-9')}
          >
            Actions
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          </ActionMenu>
        </div>
      )}
      <Tooltip content="Clear selection">
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          className="focus-visible:ring-primary/50 flex h-11 w-11 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] focus-visible:ring-2 focus-visible:outline-none sm:h-9 sm:w-9"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
    </BottomBar>
  );
}
