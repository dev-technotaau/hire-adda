'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { communityApi } from './api';
import type { NotUsefulReason, PostLive } from './types';
import { newVisitorCode, visitorCode } from './visitor';

/**
 * Each post's live numbers, and what this browser has done (docs/
 * community-feed/PLAN.md 5.6, 7.5). They load apart from the posts. So
 * nobody's own choices end up in a page that's kept for everyone, and a new
 * reaction doesn't clear the saved feed.
 *
 * Cards ask as they appear, and their requests go together. A choice shows
 * straight away, and goes back if it couldn't be saved.
 */

const live = new Map<string, PostLive>();
const loadedAt = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();

/** Asked for again after this long, if the post is still on the page */
const FRESH_MS = 60_000;
const MOST = 50;

function tell(id: string): void {
  listeners.get(id)?.forEach((listener) => listener());
}

function set(id: string, value: PostLive): void {
  live.set(id, value);
  loadedAt.set(id, Date.now());
  tell(id);
}

const wanted = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Posts with a choice on its way */
const saving = new Set<string>();
/**
 * Goes up as each choice starts and ends. Each post keeps its latest, so
 * nothing from before a choice can replace it, however late it arrives.
 */
let moves = 0;
const lastMove = new Map<string, number>();
const move = (id: string): number => {
  moves += 1;
  lastMove.set(id, moves);
  return moves;
};

async function load(): Promise<void> {
  timer = undefined;
  const ids = [...wanted].slice(0, MOST);
  ids.forEach((id) => wanted.delete(id));
  if (wanted.size > 0) timer = setTimeout(() => void load(), 0);
  if (ids.length === 0) return;
  // Marked first, so a card that appears meanwhile doesn't ask again
  ids.forEach((id) => loadedAt.set(id, Date.now()));
  const asked = moves;
  try {
    const found = await communityApi.live(ids, visitorCode());
    for (const [id, value] of Object.entries(found)) {
      // A choice made or saved since this was asked for is newer
      if (!saving.has(id) && (lastMove.get(id) ?? 0) <= asked) set(id, value);
    }
  } catch {
    // The posts still work without their numbers; try again next time
    ids.forEach((id) => loadedAt.delete(id));
  }
}

/** Ask for some posts' numbers, if they aren't fresh. */
export function wantLive(ids: string[]): void {
  const now = Date.now();
  for (const id of ids) {
    if (now - (loadedAt.get(id) ?? 0) > FRESH_MS) wanted.add(id);
  }
  if (wanted.size > 0) timer ??= setTimeout(() => void load(), 30);
}

/** A post's live numbers; undefined until they've loaded. */
export function useLive(id: string, enabled: boolean): PostLive | undefined {
  useEffect(() => {
    if (enabled) wantLive([id]);
  }, [id, enabled]);
  return useSyncExternalStore(
    (listener) => {
      const all = listeners.get(id) ?? new Set();
      all.add(listener);
      listeners.set(id, all);
      return () => {
        all.delete(listener);
        if (all.size === 0) listeners.delete(id);
      };
    },
    () => live.get(id),
    () => undefined,
  );
}

// ── Choices ───────────────────────────────────────────────────────────

/**
 * Show a choice now, save it, and go back to how it was if that fails. If
 * someone changes their mind before it's saved, only their newest choice
 * changes what's shown.
 */
async function choose(
  id: string,
  guess: (now: PostLive) => PostLive,
  save: () => Promise<PostLive>,
): Promise<void> {
  const before = live.get(id);
  const mine = move(id);
  const newest = () => lastMove.get(id) === mine;
  saving.add(id);
  if (before) set(id, guess(before));
  try {
    const saved = await save();
    if (newest()) set(id, saved);
  } catch (err) {
    if (newest() && before) set(id, before);
    throw err;
  } finally {
    if (newest()) {
      saving.delete(id);
      move(id);
    }
  }
}

const moved = (count: number | null, by: number): number | null =>
  count === null ? null : Math.max(0, count + by);

/** Mark a post Useful or Not useful, or take it back (null). */
export function react(
  id: string,
  value: 'USEFUL' | 'NOT_USEFUL' | null,
  reason: NotUsefulReason | null = null,
  check?: string,
): Promise<void> {
  return choose(
    id,
    (now) => ({
      ...now,
      reaction: value,
      reason: value === 'NOT_USEFUL' ? reason : null,
      useful: moved(now.useful, Number(value === 'USEFUL') - Number(now.reaction === 'USEFUL')),
      notUseful: moved(
        now.notUseful,
        Number(value === 'NOT_USEFUL') - Number(now.reaction === 'NOT_USEFUL'),
      ),
    }),
    () => communityApi.react(id, { visitor: newVisitorCode(), value, reason }, check),
  );
}

/** Vote in a post's poll, or change a vote. */
export function vote(id: string, options: string[], check?: string): Promise<void> {
  return choose(
    id,
    (now) => {
      if (!now.poll) return now;
      const { mine, results } = now.poll;
      if (!results) return { ...now, poll: { ...now.poll, mine: options } };
      const votes = { ...results.votes };
      mine?.forEach((key) => (votes[key] = Math.max(0, (votes[key] ?? 0) - 1)));
      options.forEach((key) => (votes[key] = (votes[key] ?? 0) + 1));
      return {
        ...now,
        poll: {
          ...now.poll,
          mine: options,
          results: { voters: results.voters + (mine ? 0 : 1), votes },
        },
      };
    },
    () => communityApi.vote(id, { visitor: newVisitorCode(), options }, check),
  );
}

/** A post was shared from here: its count goes up by one. */
export function countShare(id: string): void {
  const now = live.get(id);
  if (now && now.shares !== null) set(id, { ...now, shares: now.shares + 1 });
}
