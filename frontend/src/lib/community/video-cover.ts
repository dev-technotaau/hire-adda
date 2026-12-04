import type { Measured } from '@/services/community-admin.service';

/**
 * A video's size and length, and a picture from it to use as its cover, read
 * in the staff member's browser before it's uploaded (PLAN.md 6.2). A video
 * this browser can't play gives neither; the server decides whether it can
 * be used.
 */

const WAIT_MS = 12_000;

/** Wait for one event, or give up. */
function once(el: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener('error', bad);
    };
    const ok = () => {
      done();
      resolve();
    };
    const bad = () => {
      done();
      reject(new Error('This browser can’t play the video'));
    };
    const timer = setTimeout(bad, WAIT_MS);
    el.addEventListener(event, ok);
    el.addEventListener('error', bad);
  });
}

/** The picture at a moment in a video that's ready, no larger than posts need. */
async function frameOf(video: HTMLVideoElement, at: number): Promise<Blob | null> {
  if (Math.abs(video.currentTime - at) > 0.01) {
    const seeked = once(video, 'seeked');
    video.currentTime = at;
    await seeked;
  }
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const draw = canvas.getContext('2d');
  if (!draw || canvas.width === 0 || canvas.height === 0) return null;
  draw.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
}

async function withVideo<T>(file: Blob, read: (video: HTMLVideoElement) => Promise<T>): Promise<T> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const ready = once(video, 'loadeddata');
    video.src = url;
    await ready;
    return await read(video);
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Its size, its length, and a picture from a second in (the very start is often black). */
export async function readVideo(file: Blob): Promise<{ measured: Measured; cover: Blob | null }> {
  try {
    return await withVideo(file, async (video) => {
      const length = Number.isFinite(video.duration) ? video.duration : 0;
      const cover = await frameOf(video, Math.min(1, length / 4)).catch(() => null);
      return {
        measured: {
          width: video.videoWidth || null,
          height: video.videoHeight || null,
          durationMs: length > 0 ? Math.round(length * 1000) : null,
        },
        cover,
      };
    });
  } catch {
    return { measured: {}, cover: null };
  }
}

/** How long an audio clip is, in milliseconds. */
export function readAudioLength(file: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (ms: number | null) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    const timer = setTimeout(() => done(null), WAIT_MS);
    audio.onloadedmetadata = () =>
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : null);
    audio.onerror = () => done(null);
    audio.preload = 'metadata';
    audio.src = url;
  });
}
