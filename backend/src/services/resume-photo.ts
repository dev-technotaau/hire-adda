/**
 * The candidate's photo on a resume (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The profile photo, when the candidate chooses to show it, goes into the
 * resume as a data: URI: a 400 x 400 JPEG, cropped to the face on Cloudinary
 * (its own servers do the work) and squared with sharp otherwise. Chromium
 * then never fetches anything while it prints, and the preview needs no
 * image host in the page's CSP (img-src allows data:).
 *
 * Only our own image hosts are read (Cloudinary, where profile photos are
 * uploaded, and the R2 public bucket): the stored link is never a place the
 * server can be pointed at. A photo that can't be read is left off; the
 * resume never fails because of it. Results are kept in memory for half an
 * hour, so the live preview reads a photo once, not on every change.
 */
import sharp from 'sharp';
import logger from '../config/logger';

const MAX_BYTES = 6 * 1024 * 1024;
const TIMEOUT_MS = 5000;
const SIZE = 400;
const TTL_MS = 30 * 60 * 1000;
const MAX_CACHED = 300;

const cache = new Map<string, { uri: string | null; at: number }>();

/** The hosts a photo may come from: Cloudinary and the R2 public bucket. */
function allowedHost(url: URL): boolean {
  if (url.protocol !== 'https:') return false;
  if (url.hostname === 'res.cloudinary.com') return true;
  const r2 = process.env.R2_PUBLIC_URL;
  if (r2) {
    try {
      if (new URL(r2).hostname === url.hostname) return true;
    } catch {
      /* not a URL */
    }
  }
  return url.hostname === 'assets.hireadda.in';
}

/** A Cloudinary image link that asks Cloudinary for a face-centred square JPEG. */
export function cloudinaryFaceCrop(url: string): string {
  return url.replace(
    /\/image\/upload\//,
    `/image/upload/c_thumb,g_face,w_${SIZE},h_${SIZE},z_0.75,f_jpg,q_auto:good/`
  );
}

async function download(url: string): Promise<Buffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'error' });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return null;
    const length = Number(res.headers.get('content-length') ?? 0);
    if (length > MAX_BYTES) return null;
    const body = Buffer.from(await res.arrayBuffer());
    return body.length > MAX_BYTES ? null : body;
  } finally {
    clearTimeout(timer);
  }
}

/** The photo at this link as a square JPEG data: URI, or null when it can't be used. */
export async function resumePhotoDataUri(link: string | null | undefined): Promise<string | null> {
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!allowedHost(url)) return null;

  const hit = cache.get(link);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.uri;

  let uri: string | null = null;
  try {
    const source = url.hostname === 'res.cloudinary.com' ? cloudinaryFaceCrop(link) : link;
    const body = await download(source);
    if (body) {
      const jpeg = await sharp(body, { failOn: 'none' })
        .rotate()
        .resize(SIZE, SIZE, { fit: 'cover', position: 'attention' })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      uri = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    }
  } catch (err) {
    logger.warn('Resume photo not used', {
      error: err instanceof Error ? err.message : String(err),
    });
    uri = null;
  }

  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(link, { uri, at: Date.now() });
  return uri;
}

/** The best link to the candidate's photo: a mid-size variant, the photo, then the account's. */
export function profilePhotoLink(profile: {
  profileImage?: string | null;
  imageVariants?: unknown;
  user?: { avatar?: string | null } | null;
}): string | null {
  const variants =
    profile.imageVariants && typeof profile.imageVariants === 'object'
      ? (profile.imageVariants as Record<string, unknown>)
      : {};
  for (const v of [
    variants.medium,
    variants.original,
    profile.profileImage,
    profile.user?.avatar,
  ]) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}
