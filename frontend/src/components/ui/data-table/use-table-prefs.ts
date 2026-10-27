'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

/** A table's layout as this browser remembers it. */
export interface TablePrefs {
  /** Movable column ids in display order. */
  order?: string[];
  hidden?: string[];
  /** Every column id the table had when this was saved. */
  known?: string[];
  compact?: boolean;
  pageSize?: number;
}

const PREFIX = 'ha:table:';
const listeners = new Set<() => void>();
// This session's copy: the source of truth when storage is blocked or full
const memory = new Map<string, string | null>();

function read(id: string): string | null {
  if (memory.has(id)) return memory.get(id) ?? null;
  let value: string | null = null;
  try {
    value = window.localStorage.getItem(PREFIX + id);
  } catch {
    // Storage blocked (private mode, site data off): layouts last this session
  }
  memory.set(id, value);
  return value;
}

function write(id: string, value: string | null): void {
  memory.set(id, value);
  try {
    if (value === null) window.localStorage.removeItem(PREFIX + id);
    else window.localStorage.setItem(PREFIX + id, value);
  } catch {
    // Kept in memory for this session
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab changed a layout: forget our copy and read it again
  const onStorage = (e: StorageEvent) => {
    if (e.key === null) memory.clear();
    else if (e.key.startsWith(PREFIX)) memory.delete(e.key.slice(PREFIX.length));
    else return;
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function parse(raw: string | null): TablePrefs {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' ? (value as TablePrefs) : {};
  } catch {
    return {};
  }
}

/**
 * The saved layout of table `id`, and a setter that merges a change into it
 * (`null` forgets it). The server render and the first client render use no
 * saved layout, so hydration matches; the saved one applies right after.
 */
export function useTablePrefs(id: string): [TablePrefs, (patch: TablePrefs | null) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(id),
    () => null,
  );
  const prefs = useMemo(() => parse(raw), [raw]);
  const update = useCallback(
    (patch: TablePrefs | null) => {
      write(id, patch === null ? null : JSON.stringify({ ...parse(read(id)), ...patch }));
    },
    [id],
  );
  return [prefs, update];
}
