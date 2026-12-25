import type { WatermarkConfig } from '@/types/resume-watermark';

/**
 * Where the watermark goes on a page: the server's own rules (backend
 * services/watermark-places.ts; a test there compares the two), so the preview
 * shows what a CV gets.
 */
export type MarkSettings = Pick<WatermarkConfig, 'position' | 'scale' | 'rotation'>;

export const A4 = { width: 595, height: 842 };
/** The mark's own shape: public/icons/watermark.svg, and the picture the server stamps */
export const MARK_SHAPE = 4452 / 4012;

export interface MarkPlace {
  /** The middle of the mark, from the page's lower left corner */
  x: number;
  y: number;
  /** In degrees, clockwise */
  angle: number;
}

/** From the edges of the page, in points */
const MARGIN = 24;

/** How wide a mark is. Tiled ones are smaller: at "Large", half a page wide alone, three stand side by side. */
export const markWidth = (pageWidth: number, { position, scale }: MarkSettings): number =>
  pageWidth * scale * (position === 'tiled' ? 0.4 : 1);

/** `shape`: how high the mark is for its width */
export function markPlaces(
  page: { width: number; height: number },
  shape: number,
  settings: MarkSettings,
): MarkPlace[] {
  const { position, rotation: angle } = settings;
  const width = markWidth(page.width, settings);
  const height = width * shape;
  const middle = { x: page.width / 2, y: page.height / 2 };

  if (position === 'tiled') {
    // Around the middle, as far as any part of a mark can still be seen
    const step = { x: width * 1.7, y: height * 1.7 };
    const reach = Math.hypot(width, height) / 2;
    const across = Math.floor((middle.x + reach) / step.x);
    const up = Math.floor((middle.y + reach) / step.y);
    const places: MarkPlace[] = [];
    for (let row = -up; row <= up; row++) {
      for (let column = -across; column <= across; column++) {
        places.push({ x: middle.x + column * step.x, y: middle.y + row * step.y, angle });
      }
    }
    return places;
  }

  // Half of the room it takes, turned as it is, so a corner never cuts it off
  const turn = (Math.abs(angle) * Math.PI) / 180;
  const halfWidth = (width * Math.cos(turn) + height * Math.sin(turn)) / 2;
  const halfHeight = (width * Math.sin(turn) + height * Math.cos(turn)) / 2;
  let { x, y } = middle;
  if (position.endsWith('left')) x = Math.min(x, MARGIN + halfWidth);
  if (position.endsWith('right')) x = Math.max(x, page.width - MARGIN - halfWidth);
  if (position.startsWith('top')) y = Math.max(y, page.height - MARGIN - halfHeight);
  if (position.startsWith('bottom')) y = Math.min(y, MARGIN + halfHeight);
  return [{ x, y, angle }];
}
