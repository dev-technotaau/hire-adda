'use client';

import { useSyncExternalStore } from 'react';

/**
 * Set while a visitor has the animations turned off. The button for it is part
 * of the winter of 2027 (components/launch/Winter.tsx); what they chose stays.
 */
const STILL_KEY = 'ha_season_still';
let stillHere = false;
const listeners = new Set<() => void>();

/** A phone with 2 GB of memory or less has better things to do */
const isWeakPhone = (): boolean =>
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 2;

function isTurnedOff(): boolean {
  if (stillHere) return true;
  try {
    return localStorage.getItem(STILL_KEY) !== null;
  } catch {
    return false;
  }
}

export const isStill = (): boolean => isWeakPhone() || isTurnedOff();

const onStill = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

/** Nothing decorative moves: neither the logo's robot nor anything of the season */
export const useStill = (): boolean => useSyncExternalStore(onStill, isStill, () => true);

/** Because they turned it off, and can turn it on again. A weak phone stands still without that. */
export const useTurnedOff = (): boolean => useSyncExternalStore(onStill, isTurnedOff, () => false);

export function turnAnimations(on: boolean) {
  stillHere = false;
  try {
    if (on) localStorage.removeItem(STILL_KEY);
    else localStorage.setItem(STILL_KEY, '1');
  } catch {
    // A browser that keeps nothing: for this page load
    stillHere = !on;
  }
  listeners.forEach((changed) => changed());
}
