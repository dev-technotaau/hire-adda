'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { confirmDialog } from '@/components/ui/dialog-service';

interface Guard {
  /** Why leaving now would lose something; null when it wouldn't */
  reason: () => string | null;
  /** Save what can be saved first */
  save: () => Promise<void>;
}

/**
 * Warn before leaving with something unsaved (docs/community-feed/PLAN.md
 * 6.2). Closing or reloading the tab asks at once, in the browser's own
 * words. A link inside the site saves first, and asks only if something
 * still isn't safe. The browser's Back button can't be stopped, but the
 * editor saves as it closes and keeps a copy in this browser.
 */
export function useLeaveGuard(guard: Guard): void {
  const router = useRouter();
  const latest = useRef(guard);
  useEffect(() => {
    latest.current = guard;
  });

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (latest.current.reason()) e.preventDefault();
    };

    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) {
        return;
      }
      const to = new URL(link.href, window.location.href);
      const here = window.location;
      const samePage = to.pathname === here.pathname && to.search === here.search;
      if (to.origin !== here.origin || samePage || !latest.current.reason()) return;

      // Before the link's own click: <Link> would go at once
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        await latest.current.save();
        const reason = latest.current.reason();
        const leave =
          !reason ||
          (await confirmDialog({
            title: 'Leave this page?',
            message: reason,
            confirmLabel: 'Leave',
            cancelLabel: 'Stay',
            variant: 'warning',
          }));
        if (leave) router.push(`${to.pathname}${to.search}${to.hash}`);
      })();
    };

    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [router]);
}
