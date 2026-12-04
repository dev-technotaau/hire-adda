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

/** Tall posters get a tall box, but not so tall that it fills the screen */
const TALLEST = 4 / 5;
const WIDEST = 1.91;

/**
 * The shape of a post's slider: its first item's, within limits. Every item
 * is shown whole inside it, so nothing is cut off, and its space is kept
 * from the start, so nothing moves as it loads.
 */
export function sliderRatio(media: ReadonlyArray<Pick<PostMedia, 'width' | 'height'>>): number {
  const first = media.find((m) => m.width && m.height);
  if (!first?.width || !first.height) return media.length > 0 ? 16 / 9 : 1;
  return Math.min(WIDEST, Math.max(TALLEST, first.width / first.height));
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
