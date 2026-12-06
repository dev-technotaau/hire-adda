'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Lenis from 'lenis';
import { useMediaQuery } from '@/hooks/use-media-query';
import { keepScrollStateOffClasses, MOUSE_POINTER } from '@/lib/lenis-state';
import { registerSmoothScroll } from '@/lib/scroll-lock';

/**
 * Global smooth scroll provider using Lenis.
 * - Only while the main pointer is a mouse or trackpad (MOUSE_POINTER): a
 *   touch screen keeps the browser's own momentum scroll, while a laptop
 *   with a touch screen still glides for its mouse and trackpad
 * - Leaves every box that scrolls on its own (tables, modals, sidebars,
 *   dropdowns) to the browser while it can still scroll that way
 *   (`allowNestedScroll`); `data-lenis-prevent` is no longer needed for it
 * - Pauses during hash navigation for instant jumps
 * - Stops when a new page goes in, so that the page opens at its top
 * - Scrolls again when a link to where you already are is clicked again,
 *   which Next's <Link> doesn't
 */

/**
 * A box between the element and the page that scrolls on its own: content
 * taller or wider than it, and overflow set to scroll.
 */
function insideScrollBox(el: HTMLElement): boolean {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    const scrollsY =
      /(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight;
    const scrollsX =
      /(auto|scroll|overlay)/.test(style.overflowX) && node.scrollWidth > node.clientWidth;
    if (scrollsY || scrollsX) return true;
  }
  return false;
}

/**
 * Make the next Tab press go on from `el`, as the browser does when it follows
 * a #link itself (the "Skip to main content" link relies on it). One that
 * can't take focus gets it for a moment, with no time for a focus ring to
 * show: where Tab goes on from stays there after the focus is gone.
 */
function startTabbingFrom(el: HTMLElement) {
  el.focus({ preventScroll: true });
  if (document.activeElement === el || el.hasAttribute('tabindex')) return;
  el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  el.blur();
  el.removeAttribute('tabindex');
}

export default function SmoothScroll({ children }: { children: React.ReactNode }) {
  const lenisRef = useRef<Lenis | null>(null);
  const pathname = usePathname();
  const mouse = useMediaQuery(MOUSE_POINTER);

  useEffect(() => {
    // Only while the main pointer is a mouse or trackpad (lib/lenis-state.ts)
    if (!mouse) return;

    const lenis = new Lenis({
      duration: 1.0,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      touchMultiplier: 0, // Touches stay the browser's own, a laptop's touch screen's too
      infinite: false,
      // A wheel or trackpad over a box that scrolls on its own (a table, a
      // modal, a sidebar, a dropdown) scrolls that box, and the page once the
      // box is at its end. Without it Lenis took every wheel event for the
      // page: such boxes scrolled only by dragging their scrollbar unless each
      // carried data-lenis-prevent, and 47 didn't (12 Nov 2026).
      allowNestedScroll: true,
    });

    lenisRef.current = lenis;
    // Each scroll's start and end as attributes on <html>, not classes, which
    // made the page stutter (lib/lenis-state.ts)
    const undoScrollState = keepScrollStateOffClasses(lenis);
    // Paused while a dialog locks the page (lib/scroll-lock.ts)
    registerSmoothScroll(lenis);

    // Stopped with this Lenis: it can stop and start again now, when the main pointer changes
    let frame = 0;
    function raf(time: number) {
      lenis.raf(time);
      frame = requestAnimationFrame(raf);
    }
    frame = requestAnimationFrame(raf);

    // Override native scrollIntoView to use Lenis
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      // If called with { behavior: 'instant' } or boolean, use native
      if (typeof arg === 'boolean' || (arg && arg.behavior === 'instant')) {
        originalScrollIntoView.call(this, arg);
        return;
      }
      // If element is inside a box that scrolls on its own (dropdowns, sidebars,
      // modal bodies, tables), marked or not, use native scrollIntoView so that
      // box moves to show it. Lenis would scroll the page instead.
      if (
        (this as HTMLElement).closest?.('[data-lenis-prevent]') ||
        insideScrollBox(this as HTMLElement)
      ) {
        originalScrollIntoView.call(this, arg);
        return;
      }
      // Use Lenis for smooth scrolling on regular page elements. Lenis finds the target
      // from its own record of the scroll position, which only catches up on the next
      // scroll event, while the browser moves the page at once when it gets shorter. That
      // left the scroll short of the target by however much the page had shrunk, so
      // bring the record up to date first, which is part of what resize() does.
      lenis.resize();
      lenis.scrollTo(this as HTMLElement, {
        offset: 0,
        duration: 0.8,
      });
    };

    return () => {
      cancelAnimationFrame(frame);
      registerSmoothScroll(null);
      undoScrollState();
      lenis.destroy();
      lenisRef.current = null;
      Element.prototype.scrollIntoView = originalScrollIntoView;
    };
    // Starts or stops if the main pointer changes, as a 2-in-1 going into tablet mode
  }, [mouse]);

  // A new page has gone in, and Next has already jumped to its top (its layout effects
  // sit inside `children`, so they run before this one). A wheel scroll still gliding
  // from the old page would undo that jump on its next frame and leave the new page
  // scrolled down, so stop it here. No resize() first: that makes the target equal this
  // position, and scrollTo then returns without stopping anything. An idle Lenis is left
  // alone, because on Back or Forward the browser is restoring the old position and
  // scrolling now would cancel that.
  useLayoutEffect(() => {
    const lenis = lenisRef.current;
    if (lenis?.isScrolling === 'smooth') {
      lenis.scrollTo(window.scrollY, { immediate: true, force: true });
    }
  }, [pathname]);

  // Hash-anchor navigation. Lenis owns the page scroll, so the browser's
  // native scroll-to-#fragment (and Next's <Link> hash scroll) is overridden
  // by Lenis's RAF loop and never lands on the target — that's why deep links
  // like /pricing/employer#vendor_connect only ever worked on a hard reload.
  // Drive the scroll through Lenis instead (with a sticky-header offset),
  // retrying until the section has mounted after a client-side navigation.
  // Falls back to native scrollIntoView where Lenis is off (no mouse or trackpad).
  useEffect(() => {
    const HEADER_OFFSET = 96; // clears the sticky h-20 (80px) header

    const scrollToId = (id: string) => {
      // Ignore empty + data-style fragments (e.g. the OAuth callback's
      // #access_token=…&refresh_token=…) — they're not anchor targets.
      if (!id || id.includes('=') || id.includes('&')) return;
      let tries = 0;
      const attempt = () => {
        const el = document.getElementById(id);
        if (el) {
          const lenis = lenisRef.current;
          if (lenis) {
            // Lenis already subtracts the target's own `scroll-margin-top`,
            // and anchors like the pricing sections set the whole gap that way
            // (`scroll-mt-24` = 96px). Only top up what the margin leaves —
            // adding the full offset on top stopped those sections 96px short.
            const ownMargin = Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
            lenis.resize();
            lenis.scrollTo(el, { offset: -Math.max(0, HEADER_OFFSET - ownMargin), duration: 0.9 });
          } else {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
        // Section may still be mounting after a client-side navigation.
        if (tries++ < 25) window.setTimeout(attempt, 60);
      };
      requestAnimationFrame(attempt);
    };

    const scrollToCurrentHash = () => {
      const raw = window.location.hash;
      if (!raw || raw === '#') return;
      scrollToId(decodeURIComponent(raw.slice(1)));
    };

    // A click on a link to exactly where you are already (same path, query
    // and #section), say after scrolling back up. Next's <Link> takes it as a
    // refresh of the page and never scrolls, so the link did nothing. It also
    // keeps the #section for its next scroll, looks for it on the next page
    // you open and, not finding it, leaves that page scrolled down instead of
    // at its top (30 Nov 2026). So this answers the click first (capture
    // phase) and cancels it: <Link> still runs its own onClick (closing a
    // menu), then leaves a cancelled click alone.
    const onRepeatClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement) || anchor.href !== window.location.href) return;
      if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      e.preventDefault();
      // <Link> won't cancel it again, so anything that still does is a control
      // inside the link, like a "mark as read" button: not a click on the link.
      // (A <Button> that only dresses the link cancels nothing.)
      let forTheLink = true;
      e.preventDefault = () => {
        forTheLink = false;
      };
      // Once every other handler has run
      window.setTimeout(() => {
        if (!forTheLink) return;
        scrollToId(id);
        startTabbingFrom(target);
      }, 0);
    };

    // Same-page clicks on a plain <a href="#id">. A <Link> click never gets
    // past the first check: React listens on document too, and first, so
    // <Link> has cancelled it by now. Next scrolls to a new #section itself
    // (the scrollIntoView above); a repeat click is onRepeatClick's.
    const onDocClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.(
        'a[href*="#"]',
      ) as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      const hashIndex = href.indexOf('#');
      if (hashIndex < 0) return;
      const path = href.slice(0, hashIndex);
      const id = decodeURIComponent(href.slice(hashIndex + 1));
      // Only handle links targeting the current page — cross-page links are
      // handled by the pathname effect once navigation completes.
      if (path === '' || path === window.location.pathname) {
        // Defer so Next can update the URL hash first; we scroll by id.
        window.setTimeout(() => scrollToId(id), 0);
      }
    };

    scrollToCurrentHash();
    window.addEventListener('hashchange', scrollToCurrentHash);
    document.addEventListener('click', onRepeatClick, true);
    document.addEventListener('click', onDocClick);
    return () => {
      window.removeEventListener('hashchange', scrollToCurrentHash);
      document.removeEventListener('click', onRepeatClick, true);
      document.removeEventListener('click', onDocClick);
    };
  }, [pathname]);

  return <>{children}</>;
}
