'use client';

/**
 * Full-width "Login to see more" interstitial rendered after the 30th
 * result on the public listing surface: a guest's last page, above the
 * pagination control everyone gets. Shown only to guests.
 *
 * The CTA preserves the current filter URL via `useAuthGate('fetch_more')`
 * so post-login the user lands on the next page of the same search.
 *
 * Redesigned 12 Nov 2026: a deep brand gradient with a padlock coming open
 * over the waiting results, what a free account gives (checks, no sparkles),
 * and sign up or log in. Lays itself out by its own width (@container).
 */

import { useState } from 'react';
import { ArrowRight, CheckCircle2, LogIn, LockOpen } from 'lucide-react';
import { useAuthGate } from '@/hooks/use-auth-gate';
import { cn } from '@/lib/utils';
import { UnlockArt } from './cta/Illustrations';

interface Props {
  /** What a signed-in visitor would find, so "N more" is the real number left. */
  totalAvailable: number;
  /** Cap actually shown to the guest (typically 30). */
  shown: number;
  /** Optional extra Tailwind classes. */
  className?: string;
  /** What the list holds: the wording follows it. */
  listing?: 'jobs' | 'companies';
}

const COPY = {
  jobs: {
    more: 'more matching jobs are waiting for you',
    oneMore: 'more matching job is waiting for you',
    all: 'See every matching job after free signup',
    why: 'Sign up free to unlock unlimited job results, save searches, get email alerts, and apply with one click.',
    perks: ['Unlimited results', 'Save jobs & searches', 'Daily job alerts', 'One-click apply'],
  },
  companies: {
    more: 'more matching companies are waiting for you',
    oneMore: 'more matching company is waiting for you',
    all: 'See every matching company after free signup',
    why: 'Sign up free to see every company, follow the ones you like, and get notified about new openings.',
    perks: ['Unlimited results', 'Follow companies', 'New opening alerts', 'One-click apply'],
  },
};

export default function LoginToContinueBanner({
  totalAvailable,
  shown,
  className,
  listing = 'jobs',
}: Props) {
  const { gatedAction } = useAuthGate();
  const [busy, setBusy] = useState(false);

  const remaining = Math.max(totalAvailable - shown, 0);
  const copy = COPY[listing];

  return (
    <div
      className={cn(
        'from-primary-800 via-primary to-accent-700 @container relative my-6 overflow-hidden rounded-3xl bg-gradient-to-br p-6 text-white shadow-lg sm:p-8',
        className,
      )}
      role="region"
      aria-label="Login to continue"
    >
      {/* A faint dot grid and two glows behind the content */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 [background-image:radial-gradient(rgba(255,255,255,0.35)_1px,transparent_1px)] [background-size:18px_18px] opacity-25"
      />
      <div
        aria-hidden="true"
        className="bg-secondary/30 pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full blur-3xl"
      />
      <div
        aria-hidden="true"
        className="bg-accent/30 pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full blur-3xl"
      />

      <div className="relative grid items-center gap-6 @2xl:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold ring-1 ring-white/25">
            <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Free account
          </span>
          <h2 className="mt-3 text-2xl leading-tight font-extrabold @lg:text-3xl">
            {remaining > 0
              ? `${remaining.toLocaleString('en-IN')} ${remaining === 1 ? copy.oneMore : copy.more}`
              : copy.all}
          </h2>
          <p className="mt-2 max-w-xl text-sm text-white/85 @lg:text-base">{copy.why}</p>
          <ul className="mt-4 grid gap-x-6 gap-y-2 @md:grid-cols-2">
            {copy.perks.map((perk) => (
              <li key={perk} className="flex items-center gap-2 text-sm font-medium text-white/95">
                <CheckCircle2 className="text-secondary-100 h-4 w-4 shrink-0" aria-hidden="true" />
                {perk}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col gap-3 @md:flex-row @md:items-center">
            <button
              type="button"
              onClick={() => {
                setBusy(true);
                gatedAction('fetch_more', { surface: 'register-candidate' });
              }}
              disabled={busy}
              className="text-primary-800 hover:bg-primary-50 inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70"
              data-track-cta="listing_wall_signup"
            >
              Sign up free
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setBusy(true);
                gatedAction('fetch_more', { surface: 'login-candidate' });
              }}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold text-white ring-1 ring-white/40 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70"
              data-track-cta="listing_wall_login"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              Already have an account? Log in
            </button>
          </div>
          <p className="mt-3 text-xs text-white/70">Free to join · No spam · Unsubscribe anytime</p>
        </div>
        <UnlockArt className="hidden h-44 w-60 @2xl:block" />
      </div>
    </div>
  );
}
