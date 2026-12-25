'use client';

import { useState, useSyncExternalStore, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { clockOf, digitVariable, secondsLeftAt } from '@/lib/launch';
import { everySecond } from './ticker';

const UNITS = [
  { label: 'Days', short: 'd' },
  { label: 'Hours', short: 'h' },
  { label: 'Mins', short: 'm' },
  { label: 'Secs', short: 's' },
];

const FROM_ABOVE = { '--roll': '-80%' } as CSSProperties;

/**
 * One digit on its card. It rolls when it changes, not when the page opens.
 * Empty until the page's own code runs: until then it shows the digit the
 * script in <head> worked out (`.launch-digit` in globals.css).
 */
function Digit({ value, waiting }: { value: string | null; waiting: string }) {
  const [shown, setShown] = useState({ value, rolls: false });
  if (shown.value !== value) setShown({ value, rolls: shown.value !== null });

  return (
    <span
      style={{ '--digit': `var(${waiting}, '')` } as CSSProperties}
      className="launch-digit text-primary after:bg-primary/15 relative inline-flex h-[22px] w-[8.5px] items-center justify-center overflow-hidden text-[13px] leading-none font-bold tabular-nums after:absolute after:inset-x-0 after:top-1/2 after:h-px max-lg:after:hidden sm:h-6 sm:w-[9.5px] sm:text-sm lg:h-[26px] lg:w-[21px] lg:rounded-[5px] lg:bg-white lg:text-base lg:shadow-sm"
    >
      {value !== null && (
        <span
          key={value}
          style={FROM_ABOVE}
          className={cn('inline-block', shown.rolls && 'community-roll-in')}
        >
          {value}
        </span>
      )}
    </span>
  );
}

/**
 * Days, hours, minutes and (not on phones) seconds to the launch. For the eye
 * only: LaunchBar says the date in words for screen readers.
 */
export default function Countdown() {
  const left = useSyncExternalStore(
    everySecond,
    () => secondsLeftAt(Date.now()),
    () => null,
  );
  const clock = left === null ? null : clockOf(left);
  // A phone shows no seconds, and 00:00:00 for a whole minute would look stuck
  const lastMinute = left !== null && left < 60;

  return (
    <span aria-hidden="true" className="inline-flex items-center">
      {lastMinute && (
        <span className="text-[13px] font-semibold whitespace-nowrap sm:hidden">
          under a minute
        </span>
      )}
      <span
        className={cn(
          'inline-flex items-start gap-[5px] sm:gap-2 lg:gap-1.5',
          lastMinute && 'max-sm:hidden',
        )}
      >
        {UNITS.map(({ label, short }, unit) => (
          <span
            key={label}
            className={cn('inline-flex items-start gap-1.5', unit === 3 && 'max-sm:hidden')}
          >
            {unit > 0 && (
              <span className="hidden text-sm font-bold text-white/70 lg:inline lg:leading-[26px]">
                :
              </span>
            )}
            <span className="inline-flex items-center gap-0.5 lg:flex-col lg:gap-[3px]">
              <span className="inline-flex rounded-[5px] bg-white px-[2.5px] shadow-sm sm:px-[3px] lg:gap-0.5 lg:bg-transparent lg:p-0 lg:shadow-none">
                {[0, 1].map((place) => (
                  <Digit
                    key={place}
                    value={clock?.[unit][place] ?? null}
                    waiting={digitVariable(unit, place)}
                  />
                ))}
              </span>
              <span className="text-[11px] leading-none font-medium text-white/90 sm:text-xs lg:hidden">
                {short}
              </span>
              <span className="hidden text-[10px] leading-none font-medium tracking-wide text-white lg:block">
                {label}
              </span>
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}
