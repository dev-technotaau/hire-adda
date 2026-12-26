/**
 * The canvas each photo and video is drawn on (26 Dec 2026): its own shape, so
 * nothing shows beside it. Before, a post's photos shared one box of a fixed
 * shape, with a blurred copy filling the rest.
 */
import { canvasOf, gridCanvas, roomOf, rowCanvas } from '../media';

const photo = (width: number | null, height: number | null) => ({
  kind: 'IMAGE' as const,
  width,
  height,
});
/** The part of a canvas's width that is a share of the post's */
const share = (width: unknown) => Number(/min\((\d+(?:\.\d+)?)%/.exec(String(width))?.[1]);

describe('a photo in its post', () => {
  it.each([
    ['a banner', 1600, 500],
    ['a landscape photo', 1024, 576],
    ['a square', 1080, 1080],
    ['a poster', 1024, 1536],
    ['a story', 1080, 1920],
  ])('gives %s the whole width, and as much height as it needs', (_what, width, height) => {
    const item = photo(width, height);
    expect(canvasOf(item).aspectRatio).toBeCloseTo(width / height);
    expect(share(canvasOf(item).width)).toBe(100);
    // The slider is exactly as tall as the photo
    expect(roomOf(item)).toBeCloseTo(width / height);
  });

  it('draws a long screenshot narrower, not ever taller, and still in its own shape', () => {
    const item = photo(1080, 2400);
    expect(canvasOf(item).aspectRatio).toBeCloseTo(0.45);
    expect(share(canvasOf(item).width)).toBeCloseTo(80);
    expect(roomOf(item)).toBeCloseTo(9 / 16);
  });

  it('keeps a video short enough to watch, whatever its shape', () => {
    const video = { ...photo(1080, 1920), kind: 'VIDEO' as const };
    expect(String(canvasOf(video).width)).toContain('var(--video-cap)');
  });

  it('has a shape before anyone knows its size', () => {
    expect(canvasOf(photo(null, null)).aspectRatio).toBeCloseTo(16 / 9);
  });
});

describe('a photo in a small card', () => {
  it('follows it in the grid, but a tall one stops at a square', () => {
    expect(gridCanvas(photo(1024, 576)).aspectRatio).toBeCloseTo(16 / 9);
    expect(gridCanvas(photo(1024, 1536)).aspectRatio).toBe(1);
  });

  it('follows it in a compact row, inside the room it has', () => {
    const row = rowCanvas(photo(1024, 1536));
    expect(row.aspectRatio).toBeCloseTo(2 / 3);
    expect(String(row.width)).toMatch(/^min\(var\(--thumb-w\), calc\(var\(--thumb-h\) \* 0\.66/);
  });
});
