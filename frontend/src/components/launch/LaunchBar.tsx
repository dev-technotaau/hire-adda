'use client';

import { useState, useSyncExternalStore } from 'react';
import { ArrowRight, PartyPopper, X } from 'lucide-react';
import IntentLink from '@/components/common/IntentLink';
import { ROLE_DASHBOARDS, ROUTES } from '@/constants/routes';
import { usePageScrolled } from '@/hooks/use-page-scrolled';
import { usePauseOffscreen } from '@/hooks/use-pause-offscreen';
import { LAUNCH_CLOSED_KEY, type LaunchPhase } from '@/lib/launch';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import Countdown from './Countdown';
import { useArt, usePhase } from './season';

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

const CLOSE_MS = 250;

/**
 * The launch announcement above the public header (PublicLayout), so on every
 * public page and on no sign-in page or dashboard. It stays at the top of the
 * screen with the header (user, 26 Dec 2026); while someone reads further
 * down, its clock runs and its drawings rest. When it goes: lib/launch.ts.
 */
export default function LaunchBar() {
  const phase = usePhase();
  const closed = useSyncExternalStore(onClosed, closedPhase, () => null);
  const [leaving, setLeaving] = useState<LaunchPhase | null>(null);
  const user = useAuthStore((s) => s.user);
  const { art, fresh } = useArt();
  const pauseOffscreen = usePauseOffscreen<HTMLDivElement>();
  const scrolled = usePageScrolled();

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
      data-resting={scrolled || undefined}
      // It lies over the page together with the header (PublicLayout); the
      // page's windows cover both. What makes room for it: globals.css.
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
                    {/* It fades, and doesn't grow: movement costs (NewYear.module.css) */}
                    <span className="absolute -inset-1 animate-pulse rounded-full bg-emerald-300/50 motion-reduce:animate-none" />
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
                {art && (
                  <span aria-hidden="true">
                    <art.Shine />
                  </span>
                )}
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
