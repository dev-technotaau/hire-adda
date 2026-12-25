'use client';

import { useEffect } from 'react';
import { LAUNCH_AT, NEW_YEAR_GREETED_KEY } from '@/lib/launch';
import { usePhase } from './season';

/** Up to a minute after midnight is still midnight */
const MIDNIGHT_MS = 60_000;
/** Let the page settle before greeting */
const GREETING_AFTER_MS = 1_200;

let greetedHere = false;

/** True once for each browser; in one that keeps nothing, once for each page load */
function greetNow(): boolean {
  try {
    if (localStorage.getItem(NEW_YEAR_GREETED_KEY) !== null) return false;
    localStorage.setItem(NEW_YEAR_GREETED_KEY, '1');
    return true;
  } catch {
    const first = !greetedHere;
    greetedHere = true;
    return first;
  }
}

/**
 * The New Year, once for each visitor: fireworks over the whole page for
 * whoever is here as 1 January 2027 begins in India, and a short burst of
 * confetti on a later first visit in January. Draws nothing itself.
 */
export default function NewYearMoment() {
  const phase = usePhase();

  useEffect(() => {
    if (phase !== 'live') return;
    let stop: (() => void) | undefined;
    let gone = false;
    let wait: ReturnType<typeof setTimeout> | undefined;

    const start = () => {
      // Nobody sees it in a tab behind another one: it waits for them
      if (document.visibilityState !== 'visible') {
        document.addEventListener('visibilitychange', start, { once: true });
        return;
      }
      if (!greetNow()) return;
      const midnight = Date.now() - LAUNCH_AT < MIDNIGHT_MS;
      wait = setTimeout(
        () => {
          import('./celebrate')
            .then(({ celebrate }) => {
              if (!gone) stop = celebrate(midnight ? 'fireworks' : 'greeting');
            })
            .catch(() => {
              // Offline: the bar says it all the same
            });
        },
        midnight ? 0 : GREETING_AFTER_MS,
      );
    };

    start();
    return () => {
      gone = true;
      clearTimeout(wait);
      stop?.();
      document.removeEventListener('visibilitychange', start);
    };
  }, [phase]);

  return null;
}
