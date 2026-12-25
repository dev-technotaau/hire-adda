'use client';

/**
 * The robot that walks along the onboarding's progress bar (user, 25 Dec 2026):
 * it hurries to each new step, turns round to go back, and calls out when it
 * reaches the flag at the end. It says nothing the words above the bar don't,
 * so it is hidden from screen readers; for someone who asked for less motion it
 * stands at the step.
 */
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Flag } from 'lucide-react';
import { useWinter } from '@/components/launch/season';
import { cn } from '@/lib/utils';

// Its room is kept, so nothing moves when it arrives
const Mascot = dynamic(() => import('@/components/mascot/Mascot'), { ssr: false });

/** How long it is on its way to the next step, and calls out at the end */
const WAY_MS = 1_400;
const CALL_MS = 1_950;

export default function ProgressRobot({ progress }: { progress: number }) {
  const winter = useWinter();
  const [way, setWay] = useState({ to: progress, heading: 0 });
  const [calls, setCalls] = useState(false);
  if (way.to !== progress) {
    setWay({ to: progress, heading: Math.sign(progress - way.to) });
    setCalls(false);
  }

  useEffect(() => {
    if (way.heading === 0) return;
    const there = setTimeout(() => {
      setWay({ to: way.to, heading: 0 });
      setCalls(way.to >= 100);
    }, WAY_MS);
    return () => clearTimeout(there);
  }, [way]);
  useEffect(() => {
    if (!calls) return;
    const done = setTimeout(() => setCalls(false), CALL_MS);
    return () => clearTimeout(done);
  }, [calls]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative h-11 [--robot:3.1rem] sm:h-14 sm:[--robot:3.95rem]"
    >
      <Flag
        className={cn(
          'text-secondary fill-secondary absolute right-0 bottom-0 h-5 w-5 transition-opacity duration-500 sm:h-6 sm:w-6',
          progress >= 100 && 'opacity-0',
        )}
      />
      {/* As wide as the bar and moved by its own width, less the robot's: at the
          end the robot stands on the bar's end, not past it */}
      <div
        className="absolute inset-0 ease-in-out motion-safe:transition-transform"
        style={{
          transform: `translateX(calc(${progress}% - ${progress / 100} * var(--robot)))`,
          transitionDuration: `${WAY_MS}ms`,
        }}
      >
        <Mascot
          act={way.heading !== 0 ? 'hurry' : calls ? 'announce' : 'rest'}
          turned={way.heading < 0}
          winter={winter}
          className="h-full w-[var(--robot)]"
        />
      </div>
    </div>
  );
}
