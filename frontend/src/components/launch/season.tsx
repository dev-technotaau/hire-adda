'use client';

import { createContext, use, useSyncExternalStore, type ReactNode } from 'react';
import { useLater, type Later } from '@/hooks/use-later';
import { isStill, turnAnimations } from '@/hooks/use-still';
import { phaseAt, type LaunchPhase } from '@/lib/launch';
import { everySecond } from './ticker';

/** The phase as the server drew the page: the first draw in the browser must match it */
const DrawnPhase = createContext<LaunchPhase>('over');

export function LaunchProvider({ phase, children }: { phase: LaunchPhase; children: ReactNode }) {
  return <DrawnPhase value={phase}>{children}</DrawnPhase>;
}

/** Once it is over nothing changes any more: no clock */
const untilOver = (changed: () => void) =>
  phaseAt(Date.now()) === 'over' ? () => {} : everySecond(changed);

export function usePhase(): LaunchPhase {
  const drawn = use(DrawnPhase);
  return useSyncExternalStore(
    untilOver,
    () => phaseAt(Date.now()),
    () => drawn,
  );
}

/**
 * Whether the public and sign-in pages wear their winter: as long as the
 * launch bar runs, whether or not the visitor closed it (lib/launch.ts).
 */
export const useWinter = (): boolean => usePhase() !== 'over';

/** The drawings stand, or move (NewYear.module.css) */
const standStill = (still: boolean) =>
  void document.documentElement.toggleAttribute('data-still-season', still);

/** Everything of the season that moves, off or on again: the snow over the page, the walking robot, the drawings */
export function turnMotion(on: boolean) {
  turnAnimations(on);
  standStill(!on);
}

/** The season's drawings (NewYear.tsx) */
type Art = typeof import('./NewYear');
const DRAWINGS: Later<Art> = {
  file: null,
  load: async () => {
    const drawings = await import('./NewYear');
    if (isStill()) standStill(true);
    return drawings;
  },
};

export function useArt(): { art: Art | null; fresh: boolean; without: boolean } {
  const { file: art, fresh, without } = useLater(DRAWINGS, true);
  return { art, fresh, without };
}
