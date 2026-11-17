/**
 * The page's scroll lock, for modals, dialogs and drawers
 * ═══════════════════════════════════════════════════════════════════════
 *
 * It locks <html>, not <body>. globals.css gives <html> `overflow-x: clip` (no
 * page scrolls sideways), and once <html> has any overflow of its own the
 * browser stops handing <body>'s overflow to the window. `overflow: hidden` on
 * <body> then made <body> a scroll box of its own: the sticky header and
 * dashboard sidebar pinned themselves to it instead of the window and jumped
 * up with the page when a dialog opened on a scrolled page (the audit log's
 * entry modal, 18 Nov 2026), and the window behind the dialog still scrolled.
 * Overflow on <html> goes to the window itself, so the page stays where it is,
 * sticky parts included.
 *
 * - The window's scrollbar keeps its space while locked (`scrollbar-gutter`),
 *   so nothing shifts sideways when it hides.
 * - Locks are counted: a dialog opened over another dialog, or over the mobile
 *   sidebar, doesn't unlock the page when it closes.
 * - Smooth scroll (Lenis, components/common/SmoothScroll.tsx) is paused while
 *   locked: it moves the window itself, past any overflow. Paused, it still
 *   leaves a box that scrolls on its own (the dialog's body) to the browser.
 */

interface Pausable {
  stop(): void;
  start(): void;
}

let locks = 0;
let saved: { overflow: string; scrollbarGutter: string } | null = null;
let smoothScroll: Pausable | null = null;

/** SmoothScroll registers its Lenis here (null when it goes), so a lock can pause it. */
export function registerSmoothScroll(instance: Pausable | null): void {
  smoothScroll = instance;
  if (instance && locks > 0) instance.stop();
}

/** Lock the page's scroll. Returns the unlock; calling it more than once does nothing. */
export function lockPageScroll(): () => void {
  if (typeof document === 'undefined') return () => {};
  const html = document.documentElement;
  if (locks === 0) {
    // The window's own scrollbar, when it shows one (none on phones and macOS)
    const scrollbar = window.innerWidth - html.clientWidth;
    saved = { overflow: html.style.overflow, scrollbarGutter: html.style.scrollbarGutter };
    html.style.overflow = 'hidden';
    if (scrollbar > 0) html.style.scrollbarGutter = 'stable';
    smoothScroll?.stop();
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks = Math.max(0, locks - 1);
    if (locks > 0) return;
    if (saved) {
      html.style.overflow = saved.overflow;
      html.style.scrollbarGutter = saved.scrollbarGutter;
      saved = null;
    }
    smoothScroll?.start();
  };
}
