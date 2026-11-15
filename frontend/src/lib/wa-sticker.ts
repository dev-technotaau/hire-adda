/**
 * Turn a picture into something WhatsApp accepts as a sticker.
 *
 * Meta's rules: a WebP of exactly 512 × 512 pixels, at most 100 KB when still and
 * 500 KB when animated. A PNG or JPEG is fitted inside the square on a
 * transparent background and re-encoded as WebP, stepping the quality down until
 * it fits. An animated WebP is passed through untouched, since a canvas would
 * keep only its first frame.
 */

import { isAnimatedWebpFile } from '@/lib/wa-webp';

const STICKER_PX = 512;
const STATIC_MAX_BYTES = 100 * 1024;
const ANIMATED_MAX_BYTES = 500 * 1024;

function encodeWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
}

export async function toWhatsAppSticker(file: File): Promise<File> {
  if (!/^image\/(webp|png|jpeg)$/.test(file.type)) {
    throw new Error('A sticker is made from a WebP, PNG or JPEG picture.');
  }
  if (file.type === 'image/webp' && (await isAnimatedWebpFile(file))) {
    if (file.size > ANIMATED_MAX_BYTES) {
      throw new Error('An animated sticker must be 500 KB or less.');
    }
    return file;
  }

  const bitmap = await createImageBitmap(file);
  try {
    if (
      file.type === 'image/webp' &&
      bitmap.width === STICKER_PX &&
      bitmap.height === STICKER_PX &&
      file.size <= STATIC_MAX_BYTES
    ) {
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = STICKER_PX;
    canvas.height = STICKER_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("This browser can't prepare stickers.");
    const scale = Math.min(STICKER_PX / bitmap.width, STICKER_PX / bitmap.height);
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    ctx.drawImage(bitmap, Math.round((STICKER_PX - w) / 2), Math.round((STICKER_PX - h) / 2), w, h);

    const name = `${file.name.replace(/\.[^.]+$/, '') || 'sticker'}.webp`;
    for (const quality of [0.92, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) {
      const blob = await encodeWebp(canvas, quality);
      // A browser that can't write WebP hands back a PNG instead
      if (!blob || blob.type !== 'image/webp') {
        throw new Error("This browser can't make WebP stickers. Pick a .webp file instead.");
      }
      if (blob.size <= STATIC_MAX_BYTES) return new File([blob], name, { type: 'image/webp' });
    }
    throw new Error('This picture is too detailed for a 100 KB sticker. Try a simpler one.');
  } finally {
    bitmap.close();
  }
}
