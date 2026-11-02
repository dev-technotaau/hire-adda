import { unsafeUrlReason } from '../ingest/http/safe-host';
import { AppError } from '../middleware/error';

/**
 * An email's outside images, loaded for the inbox the way Gmail loads them
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The site's Content-Security-Policy keeps images to a short list of hosts, and a
 * message's frame inherits it, so a sender's own images never load in the browser.
 * Fetched here they come from our own address, which also keeps the reader's IP
 * away from the sender's trackers. Staff reach this only when signed in, and every
 * address and redirect goes through the engine's check for internal hosts.
 */

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;

const unavailable = () =>
  new AppError('The image is not available', 404, 'EMAIL_IMAGE_UNAVAILABLE');

/**
 * The image type its first bytes show, whatever the sender's server calls it.
 * SVG is left out on purpose: opened directly from our address, it could run scripts.
 */
function imageTypeOf(bytes: Buffer): string | null {
  const ascii = (start: number, end: number) => bytes.toString('latin1', start, end);
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'image/avif';
  if (ascii(0, 2) === 'BM') return 'image/bmp';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'image/x-icon';
  return null;
}

async function readLimited(res: Response): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length'));
  if (declared > MAX_BYTES || !res.body) throw unavailable();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw unavailable();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** One image from an email, or a 4xx: the message then shows its usual broken-image box. */
export async function fetchEmailImage(url: string): Promise<{ contentType: string; body: Buffer }> {
  if (!/^https?:\/\//i.test(url)) {
    throw new AppError('Not an image address', 400, 'EMAIL_IMAGE_BAD_URL');
  }
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (await unsafeUrlReason(current)) {
      throw new AppError('Not an image address', 400, 'EMAIL_IMAGE_BAD_URL');
    }
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'image/*' },
      });
    } catch {
      throw unavailable();
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      try {
        current = new URL(location, current).toString();
      } catch {
        throw unavailable();
      }
      continue;
    }
    if (!res.ok) throw unavailable();
    let body: Buffer;
    try {
      body = await readLimited(res);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw unavailable();
    }
    const contentType = imageTypeOf(body);
    if (!contentType) throw unavailable();
    return { contentType, body };
  }
  throw unavailable();
}
