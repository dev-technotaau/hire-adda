'use client';

import { useCallback, useState } from 'react';
import { CARD_LOOKS, type CardName } from '@/lib/community/card-looks';

/**
 * The cards someone has hidden, until they close the tab (sessionStorage).
 * One that's hidden leaves its place empty: the next one doesn't move into
 * it until other posts load.
 *
 * Its first value is only read in the browser. The cards it's for are never
 * part of a page made on the server, so nothing can differ.
 */

const KEY = 'ha_community_hidden_cards';

const isCard = (name: unknown): name is CardName =>
  typeof name === 'string' && Object.hasOwn(CARD_LOOKS, name);

function read(): CardName[] {
  if (typeof window === 'undefined') return [];
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isCard) : [];
  } catch {
    return [];
  }
}

function save(name: CardName): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify([...new Set([...read(), name])]));
  } catch {
    // Storage is off, so it's only hidden until the page is loaded again
  }
}

export interface HiddenCards {
  /** Left out when the cards are placed */
  before: ReadonlySet<CardName>;
  /** Hidden since these posts loaded */
  now: ReadonlySet<CardName>;
  hide: (name: CardName) => void;
  /** It has done its job, such as a question that's been answered. It stays for now. */
  finish: (name: CardName) => void;
}

/** `posts` says which posts are on the page: new ones place the cards again. */
export function useHiddenCards(posts: string): HiddenCards {
  const [state, setState] = useState(() => ({
    posts,
    before: new Set(read()),
    now: new Set<CardName>(),
    finished: new Set<CardName>(),
  }));
  if (state.posts !== posts) {
    setState({
      posts,
      before: new Set([...state.before, ...state.now, ...state.finished]),
      now: new Set(),
      finished: new Set(),
    });
  }
  const hide = useCallback((name: CardName) => {
    save(name);
    setState((s) => ({ ...s, now: new Set([...s.now, name]) }));
  }, []);
  const finish = useCallback((name: CardName) => {
    save(name);
    setState((s) => ({ ...s, finished: new Set([...s.finished, name]) }));
  }, []);
  return { before: state.before, now: state.now, hide, finish };
}
