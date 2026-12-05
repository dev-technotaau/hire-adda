import logger from '../config/logger';
import { redis } from '../config/redis';

/**
 * A Vimeo video's picture (4 Dec 2026), from Vimeo's own oEmbed endpoint.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Search engines list a video only with a picture of it. A YouTube video's is
 * at an address its id gives (i.ytimg.com); a Vimeo video's has to be asked
 * for. Asked when a page or the sitemap first needs it, and kept in Redis: a
 * week once found, a day when Vimeo has none (a private or removed video), an
 * hour after a failure. One request a video at a time, never longer than a
 * page should wait. Null when there's none: the video is then not described
 * to search engines, and plays as before.
 */

const KEPT_FOUND = 7 * 24 * 60 * 60;
const KEPT_NONE = 24 * 60 * 60;
const KEPT_FAILED = 60 * 60;
const TIMEOUT_MS = 4_000;

/** The pictures Vimeo serves */
const VIMEO_PICTURE = /^https:\/\/i\.vimeocdn\.com\/[\w./-]+$/;

const asking = new Map<string, Promise<string | null>>();

/** At most two requests to Vimeo at once, whoever asks: a sitemap file can name many */
const AT_ONCE = 2;
let running = 0;
const waiting: Array<() => void> = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  // A waiter is handed the finished one's place, so there are never more
  if (running >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

const keyOf = (id: string, hash: string | null) => `vimeo-thumbnail:${id}:${hash ?? ''}`;

async function kept(key: string): Promise<string | null | undefined> {
  if (redis.status !== 'ready') return undefined;
  try {
    const value = await redis.get(key);
    return value === null ? undefined : value || null;
  } catch {
    return undefined;
  }
}

async function keep(key: string, value: string | null, seconds: number): Promise<void> {
  if (redis.status !== 'ready') return;
  try {
    await redis.set(key, value ?? '', 'EX', seconds);
  } catch {
    // Asked again next time
  }
}

/** Ask Vimeo, and keep the answer */
async function ask(id: string, hash: string | null): Promise<string | null> {
  const key = keyOf(id, hash);
  const page = `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`;
  try {
    const res = await fetch(
      `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(page)}&width=1280`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'HireAdda/1.0 (+https://hireadda.in)',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );
    if (res.status === 404 || res.status === 403) {
      await keep(key, null, KEPT_NONE);
      return null;
    }
    if (!res.ok) throw new Error(`Vimeo answered ${res.status}`);
    const body = (await res.json()) as { thumbnail_url?: unknown };
    const picture =
      typeof body.thumbnail_url === 'string' && VIMEO_PICTURE.test(body.thumbnail_url)
        ? body.thumbnail_url
        : null;
    await keep(key, picture, picture ? KEPT_FOUND : KEPT_NONE);
    return picture;
  } catch (err) {
    logger.debug(`Vimeo picture for ${id} not read: ${(err as Error).message}`);
    await keep(key, null, KEPT_FAILED);
    return null;
  }
}

/**
 * A Vimeo video's picture, by its id (and an unlisted video's hash), or null.
 * `wait: false` (a page): not kept yet, it's asked for in the background and
 * this answer is null, so no visitor waits on Vimeo; the next render has it.
 */
export async function vimeoThumbnail(
  id: string,
  hash: string | null = null,
  { wait = true }: { wait?: boolean } = {}
): Promise<string | null> {
  if (!/^\d{5,12}$/.test(id) || (hash !== null && !/^[a-f0-9]{6,20}$/i.test(hash))) return null;
  const key = keyOf(id, hash);
  const found = await kept(key);
  if (found !== undefined) return found;
  let pending = asking.get(key);
  if (!pending) {
    // ask() answers null on any failure: it never rejects
    pending = inTurn(() => ask(id, hash)).finally(() => asking.delete(key));
    asking.set(key, pending);
  }
  return wait ? pending : null;
}
