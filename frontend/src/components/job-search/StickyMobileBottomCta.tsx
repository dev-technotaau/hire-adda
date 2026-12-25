'use client';

/**
 * Mobile-only sticky bottom CTA. Visible to guests on the public
 * listing surface; auto-hides for auth users. Persists dismiss in
 * sessionStorage so closing it sticks for the session.
 */

import { useEffect, useState } from 'react';
import { LogIn, X, BellRing } from 'lucide-react';
import { useAuthGate } from '@/hooks/use-auth-gate';
import { useBottomBar } from '@/hooks/use-bottom-bar';

const DISMISS_KEY = 'ha_sticky_cta_dismissed';

export default function StickyMobileBottomCta({
  saveSearchAt,
}: {
  /** Where the search is saved after signing in (InlineSignupCard's `saveSearchAt`) */
  saveSearchAt?: string;
}) {
  const { isAuthenticated, gatedAction, signInAndReturn } = useAuthGate();
  const [dismissed, setDismissed] = useState(true); // Default hidden until hydrated
  // The floating buttons in the corner move up above this strip
  const barRef = useBottomBar();

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDismissed(sessionStorage.getItem(DISMISS_KEY) === '1');
    } catch {
      setDismissed(false);
    }
  }, []);

  if (isAuthenticated || dismissed) return null;

  return (
    // pb-safe: clear of an iPhone's home indicator
    <div
      ref={barRef}
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-white shadow-lg sm:hidden"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <div className="from-primary to-accent flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gradient-to-br text-white">
          <BellRing className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[var(--text)]">Sign up free to apply</p>
          <p className="truncate text-[11px] text-[var(--text-muted)]">
            Save jobs · email alerts · one-click apply
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const surface = 'register-candidate';
            if (saveSearchAt) gatedAction('save_search', { surface, redirectTo: saveSearchAt });
            else signInAndReturn(surface);
          }}
          className="bg-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-white"
        >
          <LogIn className="h-3 w-3" />
          Sign up
        </button>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => {
            try {
              sessionStorage.setItem(DISMISS_KEY, '1');
            } catch {
              /* sessionStorage blocked — UI stays hidden until refresh */
            }
            setDismissed(true);
          }}
          className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
