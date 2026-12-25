/**
 * Where the watermark goes on a page. Every setting counts, in every position:
 * until 26 Dec 2026 "diagonal" always turned by 45 degrees, the corners never
 * turned, a tiled one was mostly one large mark, and all of them leaned the
 * other way from the preview.
 *
 * The preview in the settings has the same rules (frontend
 * components/super-admin/resume-watermark/watermark-places.ts), so it shows what
 * a CV gets: a test compares the two.
 */
export interface MarkSettings {
  position: string;
  /** The mark's width as a part of the page's */
  scale: number;
  /** In degrees, clockwise */
  rotation: number;
}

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
  settings: MarkSettings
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
