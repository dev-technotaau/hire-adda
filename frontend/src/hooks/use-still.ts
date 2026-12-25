'use client';

import { useSyncExternalStore } from 'react';

/**
 * Set once a visitor turned the animations off. The button for it is part of
 * the winter of 2027 (components/launch/Winter.tsx); what they chose stays.
 */
const STILL_KEY = 'ha_season_still';
let stillHere = false;
const listeners = new Set<() => void>();

/** A phone with 2 GB of memory or less has better things to do */
const isWeakPhone = (): boolean =>
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 2;

export function isStill(): boolean {
  if (stillHere || isWeakPhone()) return true;
  try {
    return localStorage.getItem(STILL_KEY) !== null;
  } catch {
    return false;
  }
}

const onStill = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

/** Nothing decorative moves: neither the logo's robot nor anything of the season */
export const useStill = (): boolean => useSyncExternalStore(onStill, isStill, () => true);

export function turnOffAnimations() {
  try {
    localStorage.setItem(STILL_KEY, '1');
  } catch {
    // A browser that keeps nothing: off for this page load
    stillHere = true;
  }
  listeners.forEach((changed) => changed());
}
