/**
 * Sideways-scrolling rows (tab bars, chip rows) for mouse users.
 *
 * Such rows hide their scrollbar, so touch and trackpads can swipe them but a mouse had nothing
 * to grab and its wheel scrolled the page. These are the sums behind the fix: which sides still
 * hide content (for the arrow buttons and the edge fade), and how far a wheel turn should move
 * the row. The DOM side is hooks/use-sideways-scroll.ts.
 */

/** Whether each side of the row still hides content. */
export interface RowEdges {
  left: boolean;
  right: boolean;
}

export const NO_EDGES: RowEdges = { left: false, right: false };

/** Sub-pixel scroll positions (zoom, fractional widths) shouldn't leave an arrow up at an end. */
const EPSILON = 1;

/**
 * Which sides of a row hide content. In a right-to-left row scrollLeft runs from 0 (the start,
 * on the right) down to minus the overflow, as browsers report it today.
 */
export function rowEdges(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
  rtl = false,
): RowEdges {
  const overflow = scrollWidth - clientWidth;
  if (overflow <= EPSILON) return NO_EDGES;
  if (!rtl) return { left: scrollLeft > EPSILON, right: scrollLeft < overflow - EPSILON };
  return { left: scrollLeft > -overflow + EPSILON, right: scrollLeft < -EPSILON };
}

/** WheelEvent.deltaMode: pixels, lines or pages. */
const DELTA_LINE = 1;
const DELTA_PAGE = 2;
const LINE_PX = 16;

/**
 * How far (in pixels, as a scrollLeft change) a wheel turn over the row should move it, or 0 to
 * leave the turn to the page.
 *
 * Only an up-and-down turn is taken: a sideways one (trackpad, tilt wheel) already scrolls the
 * row natively. It moves toward the row's end (right, or left in a right-to-left row) and is
 * taken only while the row can still move that way, so at either end the page scrolls as usual
 * and nobody gets stuck over a tab bar.
 */
export function wheelStep(
  wheel: { deltaX: number; deltaY: number; deltaMode: number },
  edges: RowEdges,
  rtl: boolean,
  rowWidth: number,
): number {
  if (Math.abs(wheel.deltaY) <= Math.abs(wheel.deltaX)) return 0;
  const px =
    wheel.deltaMode === DELTA_PAGE
      ? wheel.deltaY * rowWidth
      : wheel.deltaMode === DELTA_LINE
        ? wheel.deltaY * LINE_PX
        : wheel.deltaY;
  if (px === 0) return 0;
  const step = rtl ? -px : px;
  return (step > 0 ? edges.right : edges.left) ? step : 0;
}

/**
 * A mask that fades the row out toward each side that hides content: a hint that there is more,
 * matching any background (unlike a coloured gradient laid over it).
 */
export function fadeMask(edges: RowEdges, size = 40): string | undefined {
  if (edges.left && edges.right) {
    return `linear-gradient(to right, transparent 0, #000 ${size}px, #000 calc(100% - ${size}px), transparent 100%)`;
  }
  if (edges.left) return `linear-gradient(to right, transparent 0, #000 ${size}px)`;
  if (edges.right) return `linear-gradient(to left, transparent 0, #000 ${size}px)`;
  return undefined;
}
