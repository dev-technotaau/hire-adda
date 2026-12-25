'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import Button from '@/components/ui/Button';
import { daysToLaunch, type LaunchPhase } from '@/lib/launch';
import SeasonCard from './SeasonCard';
import { usePhase } from './season';
import { everySecond } from './ticker';

/** The one useful thing to do now */
export interface LaunchAsk {
  text: string;
  label: string;
  href: string;
}

const CLOSED_KEY = 'ha_launch_card_closed';
let closedHere: string | null = null;
const listeners = new Set<() => void>();

const daysNow = (): number => daysToLaunch(Date.now());

function closedPhase(): string | null {
  try {
    return localStorage.getItem(CLOSED_KEY) ?? closedHere;
  } catch {
    return closedHere;
  }
}
const onClosed = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};
function close(phase: LaunchPhase) {
  try {
    localStorage.setItem(CLOSED_KEY, phase);
  } catch {
    // A browser that keeps nothing: closed for this page load
    closedHere = phase;
  }
  listeners.forEach((changed) => changed());
}

/**
 * On a candidate's or an employer's dashboard (user, 25 Dec 2026): the days to
 * the launch, and one thing worth doing before it. In January the page may ask
 * something else (`live`). Without anything to ask it isn't there. Closing it
 * before the launch doesn't close the one in January.
 */
export default function LaunchCard({
  countdown,
  live,
}: {
  countdown?: LaunchAsk | null;
  live?: LaunchAsk | null;
}) {
  const phase = usePhase();
  const closed = useSyncExternalStore(onClosed, closedPhase, () => null);
  const days = useSyncExternalStore(everySecond, daysNow, daysNow);
  const ask = phase === 'countdown' ? countdown : phase === 'live' ? live : null;
  if (!ask || closed === phase) return null;

  return (
    <SeasonCard
      title={
        phase === 'live'
          ? 'We’re live. Happy New Year!'
          : days > 1
            ? 'Our launch is on 1 January 2027'
            : 'We launch tonight at midnight'
      }
      text={ask.text}
      figure={phase === 'countdown' && days > 0 ? <DaysLeft days={days} /> : undefined}
      action={
        <Link href={ask.href} data-track-cta="launch_card_do">
          <Button variant="highlight" size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>
            {ask.label}
          </Button>
        </Link>
      }
      area="launch_card"
      onClose={() => close(phase)}
    />
  );
}

function DaysLeft({ days }: { days: number }) {
  return (
    <p className="bg-primary flex h-16 w-16 flex-col items-center justify-center rounded-xl text-white shadow-sm sm:h-[4.5rem] sm:w-[4.5rem]">
      <span className="text-3xl leading-none font-extrabold tabular-nums">{days}</span>
      <span className="mt-1 text-xs leading-none font-semibold">
        {days === 1 ? 'day to go' : 'days to go'}
      </span>
    </p>
  );
}
