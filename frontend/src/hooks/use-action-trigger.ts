'use client';

/**
 * use-action-trigger — companion hook to `use-auth-gate`.
 *
 * After a guest bounces through login from a gated CTA, they return to
 * the original URL with `?action=apply|save|contact|fetch_more|follow|
 * save_search|create_alert` appended. This hook fires the matching
 * effect on mount, then strips the param so it doesn't re-trigger
 * across re-renders or back-button navigations.
 *
 * Usage:
 *
 *   useActionTrigger('apply', () => openApplyModal());
 *   useActionTrigger('save', () => saveJobMutation.mutate());
 *
 * The hook compares the URL's `?action=` against `intent`. If matched,
 * `handler` runs once + the param is removed from the URL via
 * `router.replace`. The handler is given the auth-state snapshot at
 * trigger time so it can no-op gracefully if auth somehow rolled back.
 */

import { useEffect, useRef } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useAuthStore } from '@/store/auth.store';
import type { AuthIntent } from '@/lib/auth-intent';

interface Options {
  /**
   * Skip when the user isn't authenticated. Default: true. Most
   * post-auth actions only make sense for authed users; guests
   * shouldn't see action triggers fire.
   */
  authedOnly?: boolean;
  /**
   * Which of the page's buttons this is, where the page has several that do
   * the same (a list of companies, each with its Follow). An address that
   * names one (`?for=`) carries on with that one only: after signing in to
   * follow a company from a list, every company on the page was followed.
   */
  target?: string;
}

export function useActionTrigger(
  intent: AuthIntent,
  handler: () => void,
  options: Options = {},
): void {
  const { authedOnly = true, target } = options;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Signed in, and checked with the server (hooks/use-auth): a browser that
  // still has the cookies of an ended session looks signed in until then, and
  // what was asked for was used up before they were sent to sign in
  const isSignedIn = useAuthStore((s) => s.isAuthenticated && !s.isLoading);
  const handlerRef = useRef(handler);
  // eslint-disable-next-line react-hooks/refs
  handlerRef.current = handler;
  const firedRef = useRef(false);

  useEffect(() => {
    if (firedRef.current) return;
    if (authedOnly && !isSignedIn) return;
    const action = searchParams?.get('action');
    if (action !== intent) return;
    const named = searchParams?.get('for');
    if (named && target && named !== target) return;

    firedRef.current = true;
    // Defer to the next tick so the host component has finished its
    // initial render — the handler may need to call a hook (e.g.
    // openModal) whose state hasn't been wired yet.
    queueMicrotask(() => {
      try {
        handlerRef.current();
      } catch {
        // Swallow handler errors; consumer's mutation will surface them.
      }
    });

    // Strip the action param so a re-render or back-button doesn't
    // re-trigger the handler. Keep all other params + the pathname.
    const next = new URLSearchParams(searchParams?.toString() ?? '');
    next.delete('action');
    next.delete('for');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  }, [authedOnly, intent, isSignedIn, pathname, router, searchParams, target]);
}
