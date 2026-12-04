'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BellRing, X } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { useBottomBar } from '@/hooks/use-bottom-bar';
import { withRedirect } from '@/lib/safe-redirect';

/**
 * Phones have no rail, so guests get a bar along the bottom that offers free
 * job alerts (docs/community-feed/PLAN.md 5.10). The floating buttons move
 * up above it, and the page ends above it too (globals.css). Closing it
 * hides it until they close the tab.
 *
 * It only appears once it's known they're a guest, so never in a page made
 * on the server. That makes it safe to read what was saved straight away.
 */

const KEY = 'ha_community_alerts_bar';

function wasClosed(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

const FOCUS = 'focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:outline-none';

export default function JobAlertsBar() {
  const [closed, setClosed] = useState(wasClosed);
  const bar = useBottomBar();
  if (closed) return null;

  const close = () => {
    setClosed(true);
    try {
      window.sessionStorage.setItem(KEY, 'closed');
    } catch {
      // Storage is off, so it's only closed until the page is loaded again
    }
  };

  return (
    <div
      ref={bar}
      role="region"
      aria-label="Free job alerts"
      className="community-bar pb-safe px-safe fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-white shadow-lg sm:hidden print:hidden [@media(max-height:400px)]:hidden"
    >
      <div className="flex items-center gap-2 py-1.5 pl-3">
        <span className="hidden h-9 w-9 flex-none items-center justify-center rounded-full bg-[#1e5caf] text-white min-[360px]:flex">
          <BellRing className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className="min-w-0 flex-1 text-sm leading-tight font-semibold [overflow-wrap:anywhere] text-[var(--text)]">
          Get new jobs by email, free
        </p>
        <Link
          href={withRedirect(ROUTES.AUTH.REGISTER_CANDIDATE, ROUTES.CANDIDATE.JOB_ALERTS)}
          data-track-cta="community_bar_alerts"
          className={`bg-primary hover:bg-primary-hover inline-flex min-h-11 flex-none items-center rounded-full px-4 text-sm font-bold text-white ${FOCUS}`}
        >
          Sign up
        </Link>
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className={`flex h-11 w-11 flex-none items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text)] ${FOCUS}`}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
