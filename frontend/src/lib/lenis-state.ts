import type Lenis from 'lenis';

/**
 * Where Lenis runs: the main pointer is a mouse or trackpad (6 Dec 2026).
 * A touch screen keeps the browser's own momentum scrolling, which is
 * smoother there and leaves pull-to-refresh and the other gestures alone.
 * This asks about the main pointer, not whether there's a touch screen at
 * all, so a laptop with a touch screen gets smooth wheel scrolling too. Its
 * touches stay the browser's own (`touchMultiplier: 0`), and it switches if
 * the device does, as a 2-in-1 going into tablet mode.
 */
export const MOUSE_POINTER = '(hover: hover) and (pointer: fine)';

/**
 * Lenis's "scrolling now" as attributes on its root, not classes (6 Dec 2026).
 *
 * Lenis marks each scroll as it starts and as it stops with classes on its
 * root, lenis-scrolling and lenis-smooth: four class writes for one turn of
 * the wheel. The page's root is <html>, and a class change there makes the
 * browser recheck every element's styles, 40 to 65 ms on /jobs and 39 ms on
 * the homepage, so every scroll stuttered as it began and as it ended. An
 * attribute change costs almost nothing (0.6 ms on the same page), so those
 * two are data-lenis-scrolling and data-lenis-smooth, and globals.css reads
 * those. lenis-stopped and lenis-locked stay classes: they change only when a
 * dialog opens or closes.
 *
 * Returns what to undo when the Lenis goes.
 */
export function keepScrollStateOffClasses(lenis: Lenis): () => void {
  // Lenis keeps this method to itself (its types say private), so it's reached past them
  const own = lenis as unknown as { updateClassName?: () => void };
  // A later Lenis without it keeps its own classes: they still work, only slower
  if (typeof own.updateClassName !== 'function') return () => undefined;
  const root = lenis.rootElement;
  const write = () => {
    root.toggleAttribute('data-lenis-scrolling', Boolean(lenis.isScrolling));
    root.toggleAttribute('data-lenis-smooth', lenis.isScrolling === 'smooth');
    // A class that's already right isn't written again, so these rarely change anything
    root.classList.toggle('lenis-stopped', lenis.isStopped);
    root.classList.toggle('lenis-locked', lenis.isLocked);
  };
  own.updateClassName = write;
  root.classList.remove('lenis-scrolling', 'lenis-smooth');
  write();
  return () => {
    root.removeAttribute('data-lenis-scrolling');
    root.removeAttribute('data-lenis-smooth');
  };
}
