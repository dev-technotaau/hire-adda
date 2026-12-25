'use client';

import {
  createContext,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { ArrowRight, PartyPopper, X } from 'lucide-react';
import IntentLink from '@/components/common/IntentLink';
import { ROLE_DASHBOARDS, ROUTES } from '@/constants/routes';
import { usePauseOffscreen } from '@/hooks/use-pause-offscreen';
import { LAUNCH_CLOSED_KEY, phaseAt, type LaunchPhase } from '@/lib/launch';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import Countdown from './Countdown';
import { everySecond } from './ticker';

/** The phase as the server drew the page: the first draw in the browser must match it */
const DrawnPhase = createContext<LaunchPhase>('over');

export function LaunchProvider({ phase, children }: { phase: LaunchPhase; children: ReactNode }) {
  return <DrawnPhase value={phase}>{children}</DrawnPhase>;
}

/** Closed on this page load, in a browser that keeps nothing */
let closedHere: string | null = null;
const listeners = new Set<() => void>();

function closedPhase(): string | null {
  try {
    return localStorage.getItem(LAUNCH_CLOSED_KEY) ?? closedHere;
  } catch {
    return closedHere;
  }
}

function rememberClosed(phase: LaunchPhase) {
  // Someone who closed the countdown gets "live" on their next visit, not
  // pushed into the page they are reading at midnight
  document.documentElement.setAttribute('data-launch-bar', 'off');
  try {
    localStorage.setItem(LAUNCH_CLOSED_KEY, phase);
  } catch {
    closedHere = phase;
  }
  listeners.forEach((changed) => changed());
}

/** Closing it in one tab closes it in the others */
function onClosed(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener('storage', changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener('storage', changed);
  };
}

/** The New Year's night the bar is dressed in (NewYear.tsx) */
type Art = typeof import('./NewYear');
let loadedArt: Art | null = null;

/**
 * The drawings, once the bar itself is up: a page never waits for them, and a
 * bar without them is still whole. `fresh`: they arrive on this page, so they
 * fade in; on the next pages they are just there.
 */
function useArt(): { art: Art | null; fresh: boolean } {
  const [first] = useState(loadedArt);
  const [art, setArt] = useState(loadedArt);
  useEffect(() => {
    // Someone who asked their browser to save data gets the plain bar
    const line = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (line?.saveData) return;
    let here = true;
    import('./NewYear')
      .then((drawings) => {
        loadedArt = drawings;
        if (here) setArt(drawings);
      })
      .catch(() => {
        // Offline, or a new release: the bar does without
      });
    return () => {
      here = false;
    };
  }, []);
  return { art, fresh: first === null };
}

const CLOSE_MS = 250;

/**
 * The launch announcement above the public header (PublicLayout), so on every
 * public page and on no sign-in page or dashboard. It scrolls away with the
 * page; the header under it stays. When it goes: lib/launch.ts.
 */
export default function LaunchBar() {
  const drawn = use(DrawnPhase);
  const phase = useSyncExternalStore(
    everySecond,
    () => phaseAt(Date.now()),
    () => drawn,
  );
  const closed = useSyncExternalStore(onClosed, closedPhase, () => null);
  const [leaving, setLeaving] = useState<LaunchPhase | null>(null);
  const user = useAuthStore((s) => s.user);
  const { art, fresh } = useArt();
  const pauseOffscreen = usePauseOffscreen<HTMLDivElement>();

  if (phase === 'over' || closed === phase) return null;

  const close = () => {
    setLeaving(phase);
    setTimeout(() => rememberClosed(phase), CLOSE_MS);
  };

  const live = phase === 'live';
  const cta = user
    ? { href: ROLE_DASHBOARDS[user.role], label: 'Dashboard' }
    : { href: ROUTES.AUTH.REGISTER, label: 'Sign up free' };

  return (
    <section
      aria-label="Hire Adda launch"
      data-nosnippet
      data-track-area="launch_bar"
      // No z-index: the page's windows (z-50) must cover it. How the header
      // under it makes room on a phone with a notch: globals.css.
      className={cn(
        'launch-bar grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none print:hidden',
        leaving === phase ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]',
      )}
    >
      <div
        ref={pauseOffscreen}
        data-fresh={fresh || undefined}
        className="bg-primary relative min-h-0 overflow-hidden bg-[radial-gradient(70%_160%_at_50%_0%,rgba(255,255,255,0.14),transparent_70%)] text-white"
      >
        {art && (
          <div aria-hidden="true">
            <art.Sky live={live} />
          </div>
        )}
        <div className="pt-[env(safe-area-inset-top)]">
          <div className="relative mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 pt-1.5 pr-9 pb-3 pl-3 sm:gap-4 sm:pr-14 sm:pl-6 lg:justify-center lg:gap-5 lg:px-14">
            {live ? (
              <p className="flex min-w-0 items-center gap-2 text-[15px] font-bold sm:text-lg">
                <PartyPopper className="h-5 w-5 shrink-0 min-[390px]:hidden" aria-hidden="true" />
                Hire Adda is live!
              </p>
            ) : (
              <div className="flex min-w-0 flex-col items-start gap-1 lg:flex-row lg:items-center lg:gap-5">
                <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-3">
                  <p
                    aria-hidden="true"
                    className="text-[13px] font-semibold whitespace-nowrap max-[319px]:hidden sm:text-sm lg:text-[15px]"
                  >
                    <span className="sm:hidden">Launch in</span>
                    <span className="max-sm:hidden">Official launch in</span>
                  </p>
                  <p className="sr-only">
                    Hire Adda officially launches on 1 January 2027 at 12 midnight, India time.
                  </p>
                  <Countdown />
                </div>
                <span aria-hidden="true" className="hidden h-6 w-px bg-white/25 lg:block" />
                <p className="flex items-center gap-1.5 text-[11px] leading-4 font-medium whitespace-nowrap sm:text-xs lg:gap-2 lg:text-sm">
                  <span aria-hidden="true" className="relative flex h-1.5 w-1.5 lg:h-2 lg:w-2">
                    <span className="animate-cta-ping absolute inset-0 rounded-full bg-emerald-300 motion-reduce:animate-none" />
                    <span className="relative h-full w-full rounded-full bg-emerald-300" />
                  </span>
                  Early access is open
                </p>
              </div>
            )}

            {/* Room kept for the drawings, so nothing moves when they arrive */}
            <div
              aria-hidden="true"
              className="pointer-events-none -mb-2.5 w-11 shrink-0 self-end max-[389px]:hidden sm:w-[58px] lg:order-first"
            >
              {art && <art.Robot />}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none -mb-2 hidden w-[95px] shrink-0 self-end md:block lg:hidden xl:order-last xl:block"
            >
              {art && <art.Year />}
            </div>

            <span className="relative inline-flex shrink-0">
              <IntentLink
                href={cta.href}
                data-track-cta={user ? 'launch_bar_dashboard' : 'launch_bar_signup'}
                className="group bg-secondary hover:bg-secondary-hover active:bg-secondary-dark relative inline-flex h-8 items-center gap-1 overflow-hidden rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap text-white shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:h-9 sm:px-4 sm:text-sm"
              >
                <span
                  aria-hidden="true"
                  className="animate-cta-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent motion-reduce:hidden"
                />
                {cta.label}
                <ArrowRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 max-[359px]:hidden sm:h-4 sm:w-4"
                />
              </IntentLink>
              {art && (
                <span aria-hidden="true">
                  <art.ButtonSnow />
                </span>
              )}
            </span>

            <button
              type="button"
              onClick={close}
              aria-label="Close the launch announcement"
              data-track-cta="launch_bar_close"
              className="absolute top-[calc(50%-3px)] right-0.5 flex h-9 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:right-3 sm:w-9"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {art && (
          <div aria-hidden="true">
            <art.SnowLine />
          </div>
        )}
      </div>
    </section>
  );
}
