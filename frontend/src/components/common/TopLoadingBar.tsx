'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { onNavigationStart } from '@/lib/navigation-start';

/**
 * Global navigation progress bar.
 *
 * ── Why it starts before the new page is in ──
 * It used to trigger off `pathname !== prev`, which only becomes true once the
 * new route has COMMITTED — its own comment admitted it ran "after page already
 * rendered". So it animated after the wait rather than during it, and the only
 * thing covering the real click→paint gap was the root `app/loading.tsx`
 * full-screen spinner.
 *
 * That spinner was removed because it was a Suspense fallback: React streamed it
 * inline and parked the real page in `<div hidden id="S:0">`, so non-JS crawlers
 * (Bing) saw ~38 words of "Loading..." on every URL instead of the content. A
 * progress bar cannot cause that — it renders outside the content tree and
 * suspends nothing.
 *
 * ── What starts it ──
 * Next says when it starts going to another page (lib/navigation-start.ts):
 * for a `<Link>`, `router.push()` or `router.replace()`, Back and Forward. It
 * used to be any click nothing had cancelled, but `<Link>` cancels every click
 * it takes. So the bar never started for one, and only flashed once the new
 * page was in (30 Nov 2026).
 *
 * Clicks still start it for links the browser follows itself (a full page
 * load). That decision is deferred one macrotask: the listener is on the
 * CAPTURE phase, so it runs BEFORE React's own handlers, and a
 * `preventDefault()` in one of those must land first for `defaultPrevented`
 * to be accurate.
 */

/**
 * Hard stops: the bar must never hang when nothing ends it. A link the browser
 * follows can turn out to be a download, which opens no page. Next only says
 * it's going when it is, so a slow page gets longer: a bar that ends early
 * looks as if the page had loaded.
 */
const SAFETY_MS = 2500;
const NAVIGATION_SAFETY_MS = 10_000;

export default function TopLoadingBar() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  const prevPath = useRef(pathname);
  const active = useRef(false);
  const tick = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const safety = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fade = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const finish = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    clearInterval(tick.current);
    clearTimeout(safety.current);
    setProgress(100);
    fade.current = setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 200);
  }, []);

  const start = useCallback(
    (limitMs: number) => {
      if (active.current) return;
      active.current = true;
      clearTimeout(fade.current);
      setVisible(true);
      setProgress(15);
      tick.current = setInterval(() => {
        setProgress((p) => (p >= 90 ? 90 : p + Math.random() * 12));
      }, 180);
      // A cancelled navigation never changes `pathname`, so the completion effect
      // below would never fire. This guarantees the bar always clears.
      safety.current = setTimeout(finish, limitMs);
    },
    [finish],
  );

  /* ── Start: Next going to another page ── */
  useEffect(
    () =>
      onNavigationStart((url) => {
        const target = new URL(url);
        if (target.origin !== window.location.origin) return;
        // Compared with the page last shown: on Back and Forward the address
        // has changed by now. One that stays on that page (a filter, a
        // #section) has nothing to wait for, and takes the place of one still
        // under way, which then never arrives to end the bar.
        if (target.pathname === prevPath.current) finish();
        else start(NAVIGATION_SAFETY_MS);
      }),
    [start, finish],
  );

  /* ── Start: links the browser follows itself ── */
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      // Let the browser handle new-tab / new-window / download / non-primary.
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const anchor = (e.target as HTMLElement | null)?.closest?.('a');
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      // Same-origin, path-changing navigations only. This filters out mailto:,
      // tel:, external hosts, and pure `#hash` links in one check.
      const href = anchor.getAttribute('href');
      if (!href || !href.startsWith('/')) return;
      const target = new URL(href, window.location.origin);
      if (target.pathname === window.location.pathname) return;

      // Deferred so a bubble-phase preventDefault() is visible — see the note
      // in the file header.
      setTimeout(() => {
        if (!e.defaultPrevented) start(SAFETY_MS);
      }, 0);
    };

    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [start]);

  /* ── Finish: the new route committed ── */
  useEffect(() => {
    if (pathname === prevPath.current) return;
    prevPath.current = pathname;

    // Deferred out of the effect body: setting state synchronously during an
    // effect trips react-hooks/set-state-in-effect and forces an extra render
    // pass. The previous implementation used queueMicrotask here for the same
    // reason.
    queueMicrotask(() => {
      if (active.current) {
        finish();
        return;
      }
      // A navigation we never saw begin (one that started before this was
      // listening). Brief post-commit flash, matching the previous behaviour
      // so this is never worse than before.
      active.current = true;
      setVisible(true);
      setProgress(80);
      fade.current = setTimeout(finish, 120);
    });
  }, [pathname, finish]);

  /* ── Unmount ── */
  useEffect(
    () => () => {
      clearInterval(tick.current);
      clearTimeout(safety.current);
      clearTimeout(fade.current);
    },
    [],
  );

  if (!visible) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-[300] h-0.5">
      <div
        // The white line under it shows only on the blue launch bar (components/launch)
        className="bg-primary h-full shadow-[0_1px_0_#fff] transition-all duration-200 ease-out"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
