'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ServerSort } from '@/components/ui/data-table/types';

/**
 * Page state kept in the address bar — `?tab=`, `?sub=`, `?q=`, filters,
 * `?sort=`, `?page=` — so a reload, Back/Forward or a shared link opens the
 * page the way it was left.
 *
 * HOW IT BEHAVES
 *   · The value lives in ordinary React state, so the screen reacts exactly as
 *     it did before. Each change is then copied into the address with
 *     `history.replaceState`: in place, no extra Back step and no data reload
 *     (the settings tabs work the same way). Typing waits for a pause first.
 *   · Defaults are never written. A page opened fresh — from the sidebar or a
 *     plain link — starts clean, and a key missing from the address means
 *     "the default".
 *   · When the address changes under the page (Back/Forward, a link to the
 *     same page, another control clearing a key) the value follows it. A write
 *     of our own that lands late is told apart, so typing is never undone.
 *   · The address is untrusted input: `read` falls back to the default for
 *     anything it does not recognise.
 */

type ParamValue = string | readonly string[] | null;
/** Address keys to set; `null` removes a key. */
export type UrlPatch = Readonly<Record<string, ParamValue>>;

/** A patch as one comparable string. */
function canon(patch: UrlPatch): string {
  return JSON.stringify(
    Object.keys(patch)
      .sort()
      .map((key) => [key, patch[key]]),
  );
}

// ── Remembering where each list was left (for "Back to …" links) ──

const LAST_URL_PREFIX = 'ha:last-url:';
/** Every hook on a page reports the same address; write it once. */
let lastRemembered = '';

function rememberAddress(): void {
  const { pathname, search } = window.location;
  const address = pathname + search;
  if (address === lastRemembered) return;
  lastRemembered = address;
  try {
    window.sessionStorage.setItem(LAST_URL_PREFIX + pathname, address);
  } catch {
    // Storage blocked: "Back to …" links fall back to the plain list address
  }
}

const noopSubscribe = () => () => {};

/**
 * Where a "Back to …" link should go: the list at `path` as it was last left
 * in this browser tab (its tab, search, filters, sort and page), or `path`
 * when it was not visited. The sidebar keeps plain links, so it starts fresh.
 */
export function useListHref(path: string): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => {
      try {
        return window.sessionStorage.getItem(LAST_URL_PREFIX + path) ?? path;
      } catch {
        return path;
      }
    },
    () => path,
  );
}

/**
 * For a list that keeps its state in the address by itself, not through the
 * hooks below: remembers where it was left, for "Back to …" links.
 */
export function useRememberAddress(): void {
  const address = useSearchParams().toString();
  useEffect(() => {
    rememberAddress();
  }, [address]);
}

// ── Writing the address ──

/**
 * Changes keys of the current address in place: no new history entry and no
 * data reload. `null` removes a key; `dropPrefix` first removes every key that
 * starts with it (a group of keys, like one table's filters).
 */
export function replaceUrlParams(patch: UrlPatch, dropPrefix?: string): void {
  const url = new URL(window.location.href);
  const params = url.searchParams;
  if (dropPrefix) {
    for (const key of Array.from(params.keys())) {
      if (key.startsWith(dropPrefix)) params.delete(key);
    }
  }
  for (const [key, value] of Object.entries(patch)) {
    params.delete(key);
    if (value === null) continue;
    for (const v of typeof value === 'string' ? [value] : value) params.append(key, v);
  }
  if (url.href === window.location.href) return;
  // Next.js keeps its router state on the entry and updates useSearchParams
  window.history.replaceState(null, '', url.href);
  rememberAddress();
}

/** Text still waiting for a pause in typing, written early if the page is left. */
const pendingWrites = new Set<() => void>();
let listeningForLeave = false;

function flushPendingWrites(): void {
  Array.from(pendingWrites).forEach((write) => write());
}

function flushOnEnter(e: KeyboardEvent): void {
  if (e.key === 'Enter') flushPendingWrites();
}

function listenForLeave(): void {
  if (listeningForLeave) return;
  listeningForLeave = true;
  // A click on a result (pointerdown comes before the navigation), Enter on a
  // link, or a reload: write what is still waiting first, so coming back
  // finds it in the address.
  document.addEventListener('pointerdown', flushPendingWrites, true);
  document.addEventListener('keydown', flushOnEnter, true);
  window.addEventListener('pagehide', flushPendingWrites);
}

// ── The hooks ──

/** Sets the value, or derives it from the current one (like a React state setter). */
export type SetUrlState<T> = (next: T | ((prev: T) => T)) => void;

export interface UrlStateOptions<T> {
  /** The value in the address — the default when its key is missing or unusable. */
  read: (params: URLSearchParams) => T;
  /** The address keys for a value; a default value removes its keys. Keep it stable. */
  write: (value: T) => UrlPatch;
  /** Remove every key starting with this before writing (a group of keys). */
  dropPrefix?: string;
  /** Milliseconds of quiet before a change is written (text typed into a box). */
  delay?: number;
}

/** State mirrored into the page address; see the notes at the top of this file. */
export function useUrlState<T>({
  read,
  write,
  dropPrefix,
  delay = 0,
}: UrlStateOptions<T>): [T, SetUrlState<T>] {
  const params = useSearchParams();
  const fromUrl = read(params);
  const fromUrlKey = canon(write(fromUrl));
  const [state, setState] = useState(() => ({
    value: fromUrl,
    /** The address (as `canon`) the value was last matched against. */
    seen: fromUrlKey,
    /** What this hook last wrote: that landing is not a change. */
    written: fromUrlKey,
    /** Bumped when the address takes over, so a write still waiting is dropped. */
    gen: 0,
  }));

  let current = state;
  if (fromUrlKey !== state.seen) {
    current =
      fromUrlKey === state.written
        ? { ...state, seen: fromUrlKey }
        : { value: fromUrl, seen: fromUrlKey, written: fromUrlKey, gen: state.gen + 1 };
    setState(current);
  }

  const latest = useRef(current.value);
  const gen = useRef(current.gen);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const waiting = useRef<(() => void) | null>(null);

  useEffect(() => {
    latest.current = current.value;
    gen.current = current.gen;
  });

  // Remember where this page is, for "Back to …" links (useListHref)
  const address = params.toString();
  useEffect(() => {
    rememberAddress();
  }, [address]);

  // Leaving the component (a tab switch, say) still writes what was typed
  useEffect(() => {
    const pending = waiting;
    return () => pending.current?.();
  }, []);

  const setValue = useCallback(
    (update: T | ((prev: T) => T)) => {
      const next =
        typeof update === 'function' ? (update as (prev: T) => T)(latest.current) : update;
      if (Object.is(next, latest.current)) return;
      // Two changes in one event build on each other
      latest.current = next;
      setState((s) => (Object.is(s.value, next) ? s : { ...s, value: next }));
      clearTimeout(timer.current);
      if (waiting.current) pendingWrites.delete(waiting.current);
      const startGen = gen.current;
      const startPath = window.location.pathname;
      const commit = () => {
        clearTimeout(timer.current);
        pendingWrites.delete(commit);
        if (waiting.current === commit) waiting.current = null;
        // The page was left, or the address took over since (Back, a link)
        if (window.location.pathname !== startPath || gen.current !== startGen) return;
        const patch = write(next);
        setState((s) => ({ ...s, written: canon(patch) }));
        replaceUrlParams(patch, dropPrefix);
      };
      if (delay > 0) {
        waiting.current = commit;
        pendingWrites.add(commit);
        listenForLeave();
        timer.current = setTimeout(commit, delay);
      } else {
        commit();
      }
    },
    [write, dropPrefix, delay],
  );

  return [current.value, setValue];
}

/**
 * A text value under `?key=` — a tab, a status filter. `fallback` is never
 * written; `allowed` limits what the address may select. Without a type
 * argument the value is a plain string, like `useState('')`.
 */
export function useUrlParam(
  key: string,
  fallback: string,
  allowed?: readonly string[],
): [string, SetUrlState<string>];
export function useUrlParam<T extends string>(
  key: string,
  fallback: T,
  allowed?: readonly T[],
): [T, SetUrlState<T>];
export function useUrlParam<T extends string>(
  key: string,
  fallback: T,
  allowed?: readonly T[],
): [T, SetUrlState<T>] {
  const write = useCallback(
    (value: T): UrlPatch => ({ [key]: value === fallback ? null : value }),
    [key, fallback],
  );
  return useUrlState({
    read: (params) => {
      const raw = params.get(key);
      return raw !== null && (!allowed || allowed.includes(raw as T)) ? (raw as T) : fallback;
    },
    write,
  });
}

/**
 * A whole number under `?key=` — a page, a page size. `fallback` is never
 * written; `allowed` limits it (otherwise any whole number from 1 up).
 */
export function useUrlNumber(
  key: string,
  fallback: number,
  allowed?: readonly number[],
): [number, SetUrlState<number>] {
  const write = useCallback(
    (value: number): UrlPatch => ({ [key]: value === fallback ? null : String(value) }),
    [key, fallback],
  );
  return useUrlState({
    read: (params) => {
      const raw = params.get(key);
      const n = raw === null ? NaN : Number(raw);
      const ok = allowed ? allowed.includes(n) : Number.isSafeInteger(n) && n >= 1;
      return ok ? n : fallback;
    },
    write,
  });
}

/**
 * An optional number under `?key=` (one end of a range filter): none when the
 * key is missing or outside `min`..`max`. `delay` suits a number typed in a box.
 */
export function useUrlOptionalNumber(
  key: string,
  {
    min = -Infinity,
    max = Infinity,
    delay = 0,
  }: { min?: number; max?: number; delay?: number } = {},
): [number | undefined, SetUrlState<number | undefined>] {
  const write = useCallback(
    (value: number | undefined): UrlPatch => ({
      [key]: value === undefined ? null : String(value),
    }),
    [key],
  );
  return useUrlState({
    read: (params) => {
      const raw = params.get(key);
      const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
      return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
    },
    write,
    delay,
  });
}

/** An on/off filter under `?key=true`; off leaves the key out. */
export function useUrlFlag(key: string): [boolean, SetUrlState<boolean>] {
  const write = useCallback(
    (value: boolean): UrlPatch => ({ [key]: value ? 'true' : null }),
    [key],
  );
  return useUrlState({ read: (params) => params.get(key) === 'true', write });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day picked in a date filter, `yyyy-MM-dd` under `?key=`; empty when unset or malformed. */
export function useUrlDate(key: string): [string, SetUrlState<string>] {
  const write = useCallback((value: string): UrlPatch => ({ [key]: value || null }), [key]);
  return useUrlState({
    read: (params) => {
      const raw = params.get(key) ?? '';
      return DAY.test(raw) ? raw : '';
    },
    write,
  });
}

/** The page sizes the Pagination control offers (components/ui/Pagination.tsx). */
const PAGE_SIZES = [10, 20, 50, 100];

/** Rows per page under `?key=`: only a size the pager offers, or `fallback`. */
export function useUrlPageSize(
  key: string,
  fallback: number,
  options: readonly number[] = PAGE_SIZES,
): [number, SetUrlState<number>] {
  return useUrlNumber(key, fallback, [...options, fallback]);
}

/** Several values under a repeated `?key=` (a multi-select filter); `allowed` limits them. */
export function useUrlList<T extends string>(
  key: string,
  allowed?: readonly T[],
): [T[], SetUrlState<T[]>] {
  const write = useCallback(
    (value: T[]): UrlPatch => ({ [key]: value.length > 0 ? value : null }),
    [key],
  );
  return useUrlState({
    read: (params) =>
      params.getAll(key).filter((v): v is T => !allowed || allowed.includes(v as T)),
    write,
  });
}

/** A server sort under `?key=`: `field` ascending, `-field` descending; none is the usual order. */
export function useUrlServerSort(
  key = 'sort',
): [ServerSort | null, SetUrlState<ServerSort | null>] {
  const write = useCallback(
    (value: ServerSort | null): UrlPatch => ({
      [key]: value ? `${value.sortOrder === 'desc' ? '-' : ''}${value.sortBy}` : null,
    }),
    [key],
  );
  return useUrlState({
    read: (params): ServerSort | null => {
      const match = /^(-?)([A-Za-z][\w.]*)$/.exec(params.get(key) ?? '');
      return match ? { sortBy: match[2], sortOrder: match[1] ? 'desc' : 'asc' } : null;
    },
    write,
  });
}

/**
 * A search box under `?key=`. Returns what the box shows (it changes on every
 * keystroke), its setter, and the term in the address — written `delay` ms
 * after typing stops — which is what a request should use. `resetKeys` (a
 * page number, say) are cleared whenever a new term is written.
 */
export function useUrlSearch(
  key = 'q',
  { delay = 400, resetKeys = [] }: { delay?: number; resetKeys?: readonly string[] } = {},
): [string, SetUrlState<string>, string] {
  const resets = resetKeys.join('\n');
  const write = useCallback(
    (value: string): UrlPatch => {
      const patch: Record<string, ParamValue> = { [key]: value === '' ? null : value };
      for (const k of resets ? resets.split('\n') : []) patch[k] = null;
      return patch;
    },
    [key, resets],
  );
  const [input, setInput] = useUrlState({
    read: (params) => params.get(key) ?? '',
    write,
    delay,
  });
  const term = useSearchParams().get(key) ?? '';
  return [input, setInput, term];
}
