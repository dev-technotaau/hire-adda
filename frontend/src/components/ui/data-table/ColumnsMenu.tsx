'use client';

import { useState, type DragEvent } from 'react';
import { ChevronDown, ChevronUp, Columns3, GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import ToolbarPopover from './ToolbarPopover';
import { canHide, columnLabel } from './logic';
import type { TablePrefs } from './use-table-prefs';
import type { DataTableColumn } from './types';

/** Show, hide and reorder columns, and pick the row density. Saved per table. */
export default function ColumnsMenu<T>({
  columns,
  order,
  hidden,
  compact,
  onChange,
}: {
  columns: DataTableColumn<T>[];
  /** Every column id in display order. */
  order: string[];
  hidden: Set<string>;
  compact: boolean;
  onChange: (patch: TablePrefs | null) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const byId = new Map(columns.map((c) => [c.id, c]));
  const movable = order.filter((id) => !byId.get(id)?.pin);
  const shownCount = movable.filter((id) => !hidden.has(id)).length;
  const known = columns.map((c) => c.id);

  const saveOrder = (next: string[]) => onChange({ order: next });
  const move = (id: string, delta: number) => {
    const from = movable.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= movable.length) return;
    const next = [...movable];
    next.splice(to, 0, ...next.splice(from, 1));
    saveOrder(next);
  };
  const toggle = (id: string, show: boolean) => {
    const next = new Set(hidden);
    if (show) next.delete(id);
    else next.add(id);
    onChange({ hidden: [...next], known });
  };
  const onDrop = (e: DragEvent, target: string) => {
    e.preventDefault();
    const id = dragging ?? e.dataTransfer.getData('text/plain');
    setDragging(null);
    if (!id || id === target || !movable.includes(id)) return;
    const next = movable.filter((m) => m !== id);
    // Dropped on a row below: lands after it; above: before it
    const at = next.indexOf(target) + (movable.indexOf(id) < movable.indexOf(target) ? 1 : 0);
    next.splice(at, 0, id);
    saveOrder(next);
  };

  return (
    <ToolbarPopover
      label="Columns"
      icon={<Columns3 className="h-4 w-4" aria-hidden />}
      active={hidden.size > 0}
      badge={
        hidden.size > 0 ? (
          <span className="bg-primary/10 rounded-full px-1.5 text-xs">{hidden.size} hidden</span>
        ) : null
      }
      width={300}
    >
      {() => (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
              Columns
            </p>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-primary text-xs font-medium hover:underline"
            >
              Reset view
            </button>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Tick to show. Drag, or use the arrows, to change the order.
          </p>
          <ul className="max-h-72 space-y-0.5 overflow-y-auto">
            {movable.map((id, i) => {
              const col = byId.get(id);
              if (!col) return null;
              const label = columnLabel(col);
              const shown = !hidden.has(id);
              const locked = !canHide(col) || (shown && shownCount <= 1);
              return (
                <li
                  key={id}
                  draggable
                  onDragStart={(e) => {
                    setDragging(id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                  }}
                  onDrop={(e) => onDrop(e, id)}
                  onDragEnd={() => setDragging(null)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-[var(--bg-secondary)]',
                    dragging === id && 'opacity-40',
                  )}
                >
                  <GripVertical
                    className="h-3.5 w-3.5 shrink-0 cursor-grab text-[var(--text-muted)]"
                    aria-hidden
                  />
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={shown}
                      disabled={locked}
                      onChange={(e) => toggle(id, e.target.checked)}
                      className="accent-primary h-4 w-4 shrink-0"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => move(id, -1)}
                    disabled={i === 0}
                    aria-label={`Move ${label} up`}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text)] disabled:opacity-30"
                  >
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(id, 1)}
                    disabled={i === movable.length - 1}
                    aria-label={`Move ${label} down`}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text)] disabled:opacity-30"
                  >
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
          <label className="flex cursor-pointer items-center gap-2 border-t border-[var(--border)] pt-2">
            <input
              type="checkbox"
              checked={compact}
              onChange={(e) => onChange({ compact: e.target.checked })}
              className="accent-primary h-4 w-4"
            />
            <span>Compact rows</span>
          </label>
        </div>
      )}
    </ToolbarPopover>
  );
}
