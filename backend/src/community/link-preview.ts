import type dns from 'dns';
import https from 'https';
import net from 'net';
import zlib from 'zlib';
import * as cheerio from 'cheerio';
import { circuitOpenUntil } from '../ingest/http/circuit';
import type { CrawlContext } from '../ingest/http/crawl-context';
import { mayAsk } from '../ingest/http/guard';
import { BOT_FROM, BOT_USER_AGENT } from '../ingest/http/identity';
import { bucketFor, getCooldown, reserveSlot, setCooldown, sleep } from '../ingest/http/pacing';
import { logRequest } from '../ingest/http/request-log';
import { checkRobots, type RobotsFetcher } from '../ingest/http/robots';
import { decodeEntities } from '../ingest/pipeline/text';
import { AppError } from '../middleware/error';
import { checkUrlShape, resolvePublicAddress } from '../services/webhooks/url-safety';
import { acquireLock, releaseLock } from '../utils/distributed-lock';
import { egressAgent, egressState } from '../utils/egress-proxy';
import type { Actor } from './access';
import { communityAudit } from './audit';
import { CONTENT_LIMITS } from './content';
import { isContactLink } from './contact-text';
import { siteOf, webUrl } from './links';
import { mediaView, type MediaView } from './media';
import { getSettings } from './settings';
import { shorten } from './text';
import { storePicture } from './uploads';

/**
 * A link's preview card: its title, description and picture (PLAN.md D13, 8).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When staff add a link, we open its page once and its picture once, after
 * each site's robots.txt. This isn't crawling: nothing else is ever opened,
 * one preview runs at a time across all our servers, and each staff member
 * has a limit. A site that refuses us isn't tried another way: staff can
 * write the title themselves.
 *
 * It uses the job crawler's name, so it keeps the crawler's published rules
 * (the /bot page), with the same code. It follows robots.txt, waits its turn
 * with each site (longer for a Crawl-delay), and leaves alone a site that
 * has blocked the crawler or asked it to wait. Each site's robots.txt and
 * turns are shared with the crawler. It leaves from the crawler's own server
 * too (utils/egress-proxy.ts), never from ours: /bot says which address our
 * requests come from. A site never asked before counts among the day's new
 * websites, and each request is in the crawler's log.
 *
 * The address is one that someone typed, so it must never reach our own
 * network. Every address, and every redirect (3 at most), goes through the
 * checks for outgoing webhooks (services/webhooks/url-safety.ts): HTTPS on
 * its usual port, public addresses only. The proxy looks the name up itself
 * and refuses any address that isn't public; without a proxy (a development
 * machine) the connection goes to the address that was checked.
 */

const MAX_REDIRECTS = 3;
const PAGE_BYTES = 512 * 1024;
const PICTURE_BYTES = 5 * 1024 * 1024;
const ROBOTS_BYTES = 512 * 1024;
/** For each request, from start to finish */
const TIMEOUT_MS = 8_000;
/** The longest wait for our turn with a site */
const MAX_WAIT_MS = 5_000;
const MAX_RETRY_AFTER_MS = 60 * 60_000;
const LOCK = 'community:link-preview';
const LOCK_SECONDS = 60;
const LOCK_WAIT_MS = 6_000;
/** No request starts after this long, so a preview always ends before its lock does */
const PREVIEW_MS = 40_000;
/** Staff wait for it: it goes whatever the engine's state (http/crawl-context.ts) */
const CRAWL: CrawlContext = { purpose: 'preview', person: true };

interface Answer {
  status: number;
  location: string | null;
  retryAfter: string | null;
  contentType: string;
  encoding: string;
  body: Buffer;
}

/**
 * One GET through the crawler's proxy, or, with no proxy, to the address that
 * was checked. Null when it fails or takes too long.
 */
function getPinned(args: {
  url: URL;
  address: string;
  family: 4 | 6;
  accept: string;
  maxBytes: number;
  /** A page can be cut short; half a picture is no use */
  cut: boolean;
}): Promise<Answer | null> {
  const host = args.url.hostname.replace(/^\[|\]$/g, '');
  const direct = egressState().mode === 'direct';
  return new Promise((resolve) => {
    let settled = false;
    const finish = (answer: Answer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(answer);
      req.destroy();
    };
    const req = https.request(
      {
        protocol: 'https:',
        hostname: host,
        port: 443,
        path: `${args.url.pathname || '/'}${args.url.search}`,
        method: 'GET',
        agent: direct ? false : egressAgent(),
        ...(net.isIP(host) ? {} : { servername: host }),
        headers: {
          // Our own name, with the page that explains it: never a browser's
          'User-Agent': BOT_USER_AGENT,
          From: BOT_FROM,
          Accept: args.accept,
          'Accept-Encoding': 'gzip, br',
          'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
        },
        // Connect to the address that was checked, whatever DNS says now
        ...(direct
          ? {
              lookup: ((
                _hostname: string,
                options: { all?: boolean },
                callback: (...a: unknown[]) => void
              ) => {
                if (options?.all) callback(null, [{ address: args.address, family: args.family }]);
                else callback(null, args.address, args.family);
              }) as unknown as typeof dns.lookup,
            }
          : {}),
      },
      (res) => {
        const answer = (body: Buffer): Answer => ({
          status: res.statusCode ?? 0,
          location: res.headers.location ?? null,
          retryAfter: res.headers['retry-after'] ?? null,
          contentType: res.headers['content-type'] ?? '',
          encoding: (res.headers['content-encoding'] ?? '').toLowerCase(),
          body,
        });
        // Only a page's or picture's own answer is read
        if (res.statusCode !== 200) return finish(answer(Buffer.alloc(0)));
        if (!args.cut && Number(res.headers['content-length'] ?? 0) > args.maxBytes) {
          return finish(null);
        }
        const chunks: Buffer[] = [];
        let read = 0;
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          read += chunk.length;
          if (read < args.maxBytes) return;
          finish(args.cut ? answer(Buffer.concat(chunks).subarray(0, args.maxBytes)) : null);
        });
        res.on('end', () => finish(answer(Buffer.concat(chunks))));
        res.on('error', () => finish(null));
      }
    );
    const timer = setTimeout(() => finish(null), TIMEOUT_MS);
    req.on('error', () => finish(null));
    req.end();
  });
}

/** The body as it was before it was compressed, never more than `max` bytes. */
export function unpack(body: Buffer, encoding: string, max: number): Buffer | null {
  try {
    switch (encoding) {
      case '':
      case 'identity':
        return body;
      case 'gzip':
      case 'x-gzip':
        return zlib.gunzipSync(body, {
          maxOutputLength: max,
          finishFlush: zlib.constants.Z_SYNC_FLUSH,
        });
      case 'br':
        return zlib.brotliDecompressSync(body, {
          maxOutputLength: max,
          finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH,
        });
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** How long a site asked us to wait, in seconds or until a date; null if it didn't say */
export function retryAfterMs(value: string | null, now: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  const wait = Number.isFinite(seconds) ? seconds * 1_000 : Date.parse(value) - now;
  return wait > 0 ? Math.min(wait, MAX_RETRY_AFTER_MS) : null;
}

interface Ask {
  accept: string;
  maxBytes: number;
  cut: boolean;
  /** No request starts after this */
  stopAt: number;
  /** The site's Crawl-delay */
  delayMs?: number;
}

/**
 * One request to a public address, once it's our turn with that site. Null
 * when it fails, or isn't made: the address isn't public, the site has
 * blocked the crawler or asked it to wait, or our turn is too far off.
 */
async function ask(address: string, opts: Ask): Promise<{ url: URL; answer: Answer } | null> {
  const shape = checkUrlShape(address.replace(/^http:\/\//i, 'https://'));
  if (!shape.ok) return null;
  try {
    await mayAsk(shape.url.hostname, CRAWL);
  } catch {
    // The day's new websites are used up, or nothing can be written down: not asked
    return null;
  }
  const to = await resolvePublicAddress(shape.url.hostname);
  if (!to.ok) return null;

  const site = bucketFor(shape.url.hostname);
  if ((await getCooldown(site.key)) || (await circuitOpenUntil(site.key))) return null;
  // Checked first: taking a turn we won't use would slow the crawler down
  if (Date.now() >= opts.stopAt) return null;
  const wait = await reserveSlot(site.key, Math.max(site.intervalMs, opts.delayMs ?? 0));
  if (wait > MAX_WAIT_MS || Date.now() + wait >= opts.stopAt) return null;
  await sleep(wait);

  const { accept, maxBytes, cut } = opts;
  const sent = new Date();
  const answer = await getPinned({
    url: shape.url,
    address: to.address,
    family: to.family,
    accept,
    maxBytes,
    cut,
  });
  logRequest(
    {
      at: sent,
      method: 'GET',
      url: shape.url.href,
      status: answer?.status ?? 0,
      bytes: answer?.body.length ?? 0,
      ms: Date.now() - sent.getTime(),
      error: answer ? undefined : 'no answer',
    },
    CRAWL
  );
  if (!answer) return null;
  if (answer.status === 429 || answer.status === 503) {
    const asked = retryAfterMs(answer.retryAfter, Date.now());
    if (asked) {
      await setCooldown(
        site.key,
        Date.now() + asked,
        `HTTP ${answer.status} to a link preview, Retry-After`
      );
    }
  }
  return { url: shape.url, answer };
}

/** Where a redirect goes, if that's an address. */
const redirectOf = ({ status, location }: Answer, from: URL): string | null =>
  status >= 300 && status < 400 && location && URL.canParse(location, from.href)
    ? new URL(location, from.href).href
    : null;

/** Reads robots.txt for `checkRobots()`, which keeps its answer for the crawler too. */
const robotsReader =
  (stopAt: number): RobotsFetcher =>
  async (address) => {
    const asked = await ask(address, {
      accept: 'text/plain,*/*;q=0.5',
      maxBytes: ROBOTS_BYTES,
      cut: true,
      stopAt,
    });
    // Not asked, or not answered in our short time, says nothing about the
    // site. As `rate_limited`, the crawler doesn't keep it as "unreachable".
    const unknown = { outcome: 'rate_limited', status: 0, url: address, body: '' };
    if (!asked) return unknown;
    const { url, answer } = asked;
    const location = redirectOf(answer, url);
    const read = { status: answer.status, url: url.href, body: '' };
    if (location) return { ...read, outcome: 'ok', location };
    if (answer.status !== 200) return { ...read, outcome: 'http_error' };
    const body = unpack(answer.body, answer.encoding, ROBOTS_BYTES * 2);
    return body ? { ...read, outcome: 'ok', body: pageText(body, answer.contentType) } : unknown;
  };

interface Opened {
  url: URL;
  contentType: string;
  body: Buffer;
}

/**
 * Open a public address, following up to 3 redirects. Each address is
 * checked like the first, and opened only if its site's robots.txt allows it.
 */
async function openPublic(start: string, opts: Ask): Promise<Opened | null> {
  let next = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const shape = checkUrlShape(next.replace(/^http:\/\//i, 'https://'));
    if (!shape.ok) return null;
    const robots = await checkRobots(shape.url.href, robotsReader(opts.stopAt));
    if (!robots.ok) return null;
    const asked = await ask(shape.url.href, { ...opts, delayMs: robots.crawlDelayMs });
    if (!asked) return null;
    const { url, answer } = asked;
    const location = redirectOf(answer, url);
    if (location) {
      next = location;
      continue;
    }
    if (answer.status !== 200) return null;
    const body = unpack(answer.body, answer.encoding, opts.maxBytes * 8);
    return body && { url, contentType: answer.contentType, body };
  }
  return null;
}

/** A page's text, in the character set it says it uses. */
export function pageText(body: Buffer, contentType: string): string {
  const start = body.toString('latin1', 0, 4_096);
  const named =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1] ??
    'utf-8';
  try {
    return new TextDecoder(named).decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

export interface PageDetails {
  title: string;
  description: string;
  site: string;
  /** Where its picture is */
  picture: string | null;
}

const oneLine = (text: string | undefined, max: number): string =>
  shorten(decodeEntities(text ?? ''), max);

/** What a page says about itself, as the apps that make link previews read it. */
export function readPage(html: string, base: URL): PageDetails {
  const $ = cheerio.load(html);
  const meta = (...names: string[]): string | undefined => {
    for (const name of names) {
      const value = $(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content');
      if (value?.trim()) return value;
    }
    return undefined;
  };
  let picture: string | null = null;
  const image = meta('og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src');
  if (image) {
    try {
      picture = new URL(image.trim(), base).href;
    } catch {
      picture = null;
    }
  }
  return {
    title: oneLine(
      meta('og:title', 'twitter:title') ?? $('title').first().text(),
      CONTENT_LIMITS.linkTitle
    ),
    description: oneLine(
      meta('og:description', 'twitter:description', 'description'),
      CONTENT_LIMITS.linkDescription
    ),
    site: oneLine(meta('og:site_name'), 100) || siteOf(base),
    picture,
  };
}

export interface LinkPreview {
  url: string;
  site: string;
  title: string;
  description: string;
  picture: MediaView | null;
  /** False when the page couldn't be read: staff write the title themselves */
  found: boolean;
}

/** Wait a moment for another preview to finish; a token once it's this one's turn. */
async function takeTurn(): Promise<string | null> {
  const until = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const token = await acquireLock(LOCK, LOCK_SECONDS);
    if (token || Date.now() > until) return token;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

export async function previewLink(raw: string, actor: Actor): Promise<LinkPreview> {
  const { posting } = await getSettings();
  if (!posting.linkPreviews) {
    throw new AppError('Link previews are switched off in Settings.', 400, 'COMMUNITY_LINK_OFF');
  }
  const url = webUrl(raw);
  if (!url) {
    throw new AppError('This isn’t a link people can open. Check it.', 400, 'COMMUNITY_BAD_LINK');
  }
  const blank: LinkPreview = {
    url: url.href,
    site: siteOf(url),
    title: '',
    description: '',
    picture: null,
    found: false,
  };
  // It opens a chat with someone, so it's a contact detail
  if (isContactLink(url.href)) {
    throw new AppError(
      'This link opens a chat with someone. Add their number under Contacts instead.',
      400,
      'COMMUNITY_CONTACT_LINK'
    );
  }

  const turn = await takeTurn();
  if (!turn) {
    throw new AppError(
      'Another link is being looked up. Please try again in a moment.',
      503,
      'COMMUNITY_LINK_BUSY'
    );
  }
  const stopAt = Date.now() + PREVIEW_MS;
  try {
    const page = await openPublic(url.href, {
      accept: 'text/html,application/xhtml+xml',
      maxBytes: PAGE_BYTES,
      cut: true,
      stopAt,
    });
    await communityAudit('COMMUNITY_LINK_PREVIEWED', {
      actor,
      entityId: null,
      details: { site: blank.site, found: page !== null },
    });
    if (!page || !/html/i.test(page.contentType)) return blank;
    const details = readPage(pageText(page.body, page.contentType), page.url);
    if (!details.title) return blank;

    let picture: MediaView | null = null;
    if (details.picture) {
      const image = await openPublic(details.picture, {
        accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif',
        maxBytes: PICTURE_BYTES,
        cut: false,
        stopAt,
      });
      const stored = image && (await storePicture(image.body, actor.id));
      picture = stored ? mediaView(stored) : null;
    }
    return {
      ...blank,
      site: details.site,
      title: details.title,
      description: details.description,
      picture,
      found: true,
    };
  } finally {
    await releaseLock(LOCK, turn).catch(() => undefined);
  }
}
