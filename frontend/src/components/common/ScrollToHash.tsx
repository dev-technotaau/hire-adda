'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Scrolls to the element matching the current URL hash once the page renders.
 *
 * Next.js App Router does not reliably perform the browser's native
 * hash-scroll when a server-rendered page is reached via a client-side
 * <Link> navigation (the browser only auto-scrolls to a `#fragment` on a full
 * document load). That left deep links such as
 * `/pricing/employer#employer_cv_database` from the header "Services" menu
 * landing at the top of the page instead of the targeted plan section.
 *
 * This bridges the gap: on mount and on route / hash change it locates the
 * target element and scrolls it into view, retrying briefly in case the
 * section paints a tick later. `scrollIntoView` walks to the nearest scroll
 * container (window or panel), and the target's `scroll-mt-*` keeps it clear
 * of the sticky header.
 */
export default function ScrollToHash() {
  const pathname = usePathname();

  useEffect(() => {
    const scrollToHash = () => {
      const raw = window.location.hash;
      if (!raw || raw === '#') return;
      const id = decodeURIComponent(raw.slice(1));
      let tries = 0;
      const attempt = () => {
        const el = document.getElementById(id);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        // Section may still be mounting — retry briefly before giving up.
        if (tries++ < 12) window.setTimeout(attempt, 60);
      };
      // Defer a frame so layout has settled before measuring.
      requestAnimationFrame(attempt);
    };

    scrollToHash();
    window.addEventListener('hashchange', scrollToHash);
    return () => window.removeEventListener('hashchange', scrollToHash);
  }, [pathname]);

  return null;
}
