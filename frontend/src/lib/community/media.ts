import type { CSSProperties } from 'react';
import type { ImageSize, PostMedia, VideoLink } from './types';

/** How a post's photos, videos and files are shown (PLAN.md 5.5). */

/** A photo's copies, for the browser to pick the one it needs. */
export const srcSetOf = (sizes: ImageSize[]): string | undefined =>
  sizes.length > 1 ? sizes.map((s) => `${s.url} ${s.width}w`).join(', ') : undefined;

/** How wide a photo is drawn, by where its post is */
export const IMAGE_SIZES = {
  full: '(min-width: 1280px) 720px, (min-width: 1024px) 55vw, 100vw',
  grid: '(min-width: 1280px) 360px, (min-width: 640px) 50vw, 100vw',
  thumb: '112px',
  screen: '100vw',
} as const;

type Sized = Pick<PostMedia, 'kind' | 'width' | 'height'>;

/**
 * Until 26 Dec 2026 a post's photos shared one box of a fixed shape, with a
 * blurred copy filling what was left beside them. Now the box takes the shape
 * of what's in it: as wide as the post, and as tall as the photo needs.
 *
 * A story poster (9:16) still gets the whole width. Something longer, like a
 * phone's screenshot, is drawn narrower instead of ever taller.
 */
const TALLEST = 9 / 16;

/**
 * A video has to fit the screen to be watched, with its controls, so on a wide
 * card a tall one is drawn smaller. Set by MediaSlider: a phone has no limit.
 */
export const VIDEO_CAP = 'var(--video-cap)';

/**
 * The tallest an item is drawn. A photo may be longer than the screen, as a
 * poster is read from top to bottom; its cap is only met on a tablet's very
 * wide card, or by a story poster on its own page.
 */
export const capOf = (item: Sized): string => (item.kind === 'VIDEO' ? VIDEO_CAP : '75rem');

/** An item's own shape: its width over its height */
const shapeOf = ({ width, height }: Sized): number => (width && height ? width / height : 16 / 9);

/** The shape of the room an item takes across the whole post */
export const roomOf = (item: Sized): number => Math.max(TALLEST, shapeOf(item));

/** The canvas an item is drawn on: exactly its own shape, so nothing shows beside it */
export function canvasOf(item: Sized): CSSProperties {
  const shape = shapeOf(item);
  const width = Math.min(1, shape / TALLEST) * 100;
  return { aspectRatio: shape, width: `min(${width}%, calc(${capOf(item)} * ${shape}))` };
}

/**
 * The small cards' picture. In the grid it's as wide as the card and follows
 * its photo too, but a tall poster stops at a square, with its top showing: a
 * row's cards are all as tall as its tallest.
 */
export const gridCanvas = (item: Sized | undefined): CSSProperties => ({
  aspectRatio: item ? Math.max(1, shapeOf(item)) : 16 / 9,
});

/** In a compact row: its own shape, inside the room `--thumb-w` by `--thumb-h` gives it */
export function rowCanvas(item: Sized | undefined): CSSProperties {
  const shape = item ? Math.min(2.5, Math.max(0.5, shapeOf(item))) : 16 / 9;
  return { aspectRatio: shape, width: `min(var(--thumb-w), calc(var(--thumb-h) * ${shape}))` };
}

/** "1:05", "1:02:09" */
export function clockTime(ms: number | null): string {
  if (!ms || ms < 0) return '';
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  const rest = `${hours ? two(minutes) : minutes}:${two(total % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

/** The player for a YouTube or Vimeo video; it's only loaded once it's tapped. */
export function embedUrl(video: VideoLink): string {
  if (video.kind === 'youtube') {
    const query = new URLSearchParams({ autoplay: '1', rel: '0' });
    if (video.start) query.set('start', String(video.start));
    return `https://www.youtube-nocookie.com/embed/${video.id}?${query.toString()}`;
  }
  const query = new URLSearchParams({ dnt: '1', autoplay: '1' });
  if (video.hash) query.set('h', video.hash);
  return `https://player.vimeo.com/video/${video.id}?${query.toString()}`;
}

/** Where the video is, for people whose browser blocks the player */
export function watchUrl(video: VideoLink): string {
  if (video.kind === 'vimeo') {
    return `https://vimeo.com/${video.id}${video.hash ? `/${video.hash}` : ''}`;
  }
  return `https://www.youtube.com/watch?v=${video.id}${video.start ? `&t=${video.start}` : ''}`;
}

export const VIDEO_SITE: Record<VideoLink['kind'], string> = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
};

/** What one item is, for its button and screen readers: "Photo 2 of 5: Walk-in poster" */
export function itemName(media: PostMedia, index: number, count: number): string {
  const what = media.kind === 'VIDEO' ? 'Video' : media.kind === 'GIF' ? 'GIF' : 'Photo';
  const which = count > 1 ? ` ${index + 1} of ${count}` : '';
  const about = media.alt || media.caption;
  return about ? `${what}${which}: ${about}` : `${what}${which}`;
}

// ── One at a time ─────────────────────────────────────────────────────

const PLAYING = 'community:playing';

/** Something started playing, so anything else on the page that's playing stops. */
export function announcePlaying(id: string): void {
  window.dispatchEvent(new CustomEvent(PLAYING, { detail: id }));
}

export function onOtherPlaying(id: string, stop: () => void): () => void {
  const listen = (e: Event) => {
    if ((e as CustomEvent<string>).detail !== id) stop();
  };
  window.addEventListener(PLAYING, listen);
  return () => window.removeEventListener(PLAYING, listen);
}
