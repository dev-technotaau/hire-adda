import fs from 'fs';
import path from 'path';
import tls from 'tls';
import type net from 'net';
import { X509Certificate } from 'crypto';
import { egressFetch, egressState, openTunnel } from '../../utils/egress-proxy';
import { BOT_FROM, BOT_USER_AGENT } from './identity';
import { bucketFor, getCooldown, reserveSlot, setCooldown, sleep } from './pacing';
import { circuitAllows, recordOutcome, tripCircuit } from './circuit';
import { crawlContext, type CrawlContext } from './crawl-context';
import { cutOffBy, mayAsk, noteAnswer, stillMayAsk, whileAllowed } from './guard';
import { CrawlHeldError, isHeld } from './held';
import { logRequest } from './request-log';
import { checkRobots, robotsSitemaps } from './robots';
import { hostVerdict, urlShapeReason } from './safe-host';
import { ingestHttpRequests } from '../metrics';

/**
 * The engine's outbound HTTP client (task 1.2; master §6.5)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every request the engine makes goes through here, so the rules hold for
 * every connector and medium:
 *   - it leaves from the crawler's own server, by its proxy, never from the
 *     VPS (utils/egress-proxy.ts); with no proxy it doesn't leave at all;
 *   - the engine's state and the daily limits are asked before anything goes
 *     out, and the state again at the last moment (guard.ts). Work they hold
 *     back ends with a CrawlHeldError: nothing was asked, so nothing was learned;
 *   - a fixed bot identity (`HireAddaBot/1.0`, `From: bot@hireadda.in`);
 *   - public hosts only (safe-host.ts), robots.txt checked on every hop;
 *   - per-host pacing shared across processes, slowed by Crawl-delay and by
 *     any lower rate a super-admin sets on the operation;
 *   - retries with full-jitter backoff on network errors, 408, 429 and 5xx;
 *     Retry-After honoured — a long one parks the host (cooldown) instead of
 *     sleeping in a worker;
 *   - a host circuit breaker; a challenge page opens it at once and is never
 *     worked around (rule L1);
 *   - conditional requests (ETag, Last-Modified), timeouts and size caps;
 *   - a line in the crawler's own log for every request (request-log.ts).
 */

export type IngestOutcome =
  | 'ok'
  | 'not_modified'
  | 'http_error'
  | 'network_error'
  | 'robots_disallowed'
  | 'robots_unreachable'
  | 'challenge'
  | 'circuit_open'
  | 'rate_limited'
  | 'too_large'
  | 'unsafe_host';

export interface IngestRequest {
  method?: 'GET' | 'POST';
  accept?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Conditional GET */
  etag?: string | null;
  lastModified?: string | null;
  /** Default 20 MB (a board); feeds raise it */
  maxBytes?: number;
  /** Whole request, default 60 s (a board) */
  timeoutMs?: number;
  /** Until the response headers arrive, default 30 s */
  headersTimeoutMs?: number;
  /** Followed hop by hop, each robots-checked; 0 returns the 3xx. Default 3 */
  maxRedirects?: number;
  /** Retries after the first attempt. Default 2 */
  retries?: number;
  /** A super-admin's per-host rate for this operation (requests a minute) */
  ratePerMinute?: number | null;
  /** Keep the raw bytes in `data` (an image); `body` is still the text */
  binary?: boolean;
}

export interface IngestResponse {
  outcome: IngestOutcome;
  status: number;
  /** The URL finally fetched, after redirects */
  url: string;
  body: string;
  /** The raw bytes, when the request asked for `binary` */
  data?: Buffer;
  bytes: number;
  headers?: Headers;
  etag?: string | null;
  lastModified?: string | null;
  /** The redirect target when maxRedirects was 0 */
  location?: string;
  /** How long the host asked us to wait, for rate_limited and circuit_open */
  retryAfterMs?: number;
  error?: string;
  errorCode?: string;
}

export interface DownloadOptions {
  timeoutMs?: number;
  maxBytes?: number;
  complete?: (tail: string) => boolean;
  /** Ask for gzip or brotli (decoded as it is written); needs `complete` */
  compressed?: boolean;
  /** Conditional GET: a 304 comes back as not_modified, with no file */
  etag?: string | null;
  lastModified?: string | null;
  ratePerMinute?: number | null;
  /** Extra request headers (a feed's auth) */
  headers?: Record<string, string>;
}

export interface DownloadResult {
  outcome: IngestOutcome;
  status: number;
  bytes: number;
  expectedBytes?: number;
  retryAfterMs?: number;
  error?: string;
  etag?: string | null;
  lastModified?: string | null;
  /** How the server sent it: "gzip", "br", or null for as it is */
  encoding?: string | null;
}

/** Longest Retry-After slept in place; anything longer parks the host. */
const INLINE_RETRY_MAX_MS = 60_000;
const RETRY_AFTER_CAP_MS = 60 * 60_000;
const GLOBAL_CONCURRENCY = 16;
const DOWNLOAD_REDIRECTS = 5;
/** A proxy that restarts (a security update) is back in seconds: waited for, twice. */
const PROXY_RETRY_MS = [2_000, 6_000];

/** The innermost `code` of an error chain (undici wraps socket errors in `cause`). */
function causeCode(err: unknown): string | undefined {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 6; depth++) {
    const code = (cur as { code?: unknown }).code;
    const next = (cur as { cause?: unknown }).cause;
    if (!next && typeof code === 'string') return code;
    if (!next) break;
    cur = next;
  }
  const top = (err as { code?: unknown })?.code;
  return typeof top === 'string' ? top : undefined;
}

/** What the innermost error of a chain says. */
function causeMessage(err: unknown): string {
  let cur = err as { message?: string; cause?: unknown };
  for (let depth = 0; cur?.cause && depth < 6; depth++) cur = cur.cause as typeof cur;
  return cur?.message ?? String(err);
}

function isChallenge(status: number, headers: Headers, body: string): boolean {
  if (headers.get('cf-mitigated') === 'challenge') return true;
  if (status !== 403 && status !== 503 && status !== 429) return false;
  return /(Just a moment\.\.\.|Attention Required! \| Cloudflare|cf-browser-verification|captcha-delivery|px-captcha|_Incapsula_Resource|Access Denied<\/title>)/i.test(
    body.slice(0, 20_000)
  );
}

/** Retry-After in ms (seconds or an HTTP date), capped; or a full-jitter backoff. */
function retryDelayMs(headers: Headers | undefined, attempt: number): number {
  const raw = headers?.get('retry-after');
  if (raw) {
    const secs = Number(raw);
    if (Number.isFinite(secs)) return Math.min(Math.max(secs, 0) * 1000, RETRY_AFTER_CAP_MS);
    const at = Date.parse(raw);
    if (Number.isFinite(at)) return Math.min(Math.max(at - Date.now(), 0), RETRY_AFTER_CAP_MS);
  }
  return Math.random() * 2000 * 2 ** attempt;
}

/**
 * Certificate errors of a server that sends its own certificate without the
 * intermediate one linking it to a trusted root. Browsers fetch the missing one
 * from the address the certificate names (Authority Information Access); so
 * does the engine (completeChain). 2 of 8 certificate failures in a sample of
 * unreachable employer websites, 19 Nov 2026 (cafecoffeeday.com).
 */
const CHAIN_INCOMPLETE = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
]);
/** A host's chain is completed at most this often (per process) */
const CHAIN_RETRY_MS = 6 * 60 * 60_000;
const chainTried = new Map<string, number>();
const intermediatesAdded = new Set<string>();

/**
 * The certificate a host presents (a handshake only, nothing sent), or null:
 * through the proxy like everything else.
 */
async function presentedCertificate(host: string, port: number): Promise<X509Certificate | null> {
  const tunnel =
    egressState().mode === 'direct' ? undefined : await openTunnel(host, port).catch(() => null);
  if (tunnel === null) return null;
  return new Promise((resolve) => {
    const socket = tls.connect({
      ...(tunnel ? { socket: tunnel as net.Socket } : { host, port }),
      servername: host,
      // Read, never trusted: only to learn where its issuer's certificate is.
      rejectUnauthorized: false,
      timeout: 15_000,
    });
    const done = (cert: X509Certificate | null) => {
      socket.destroy();
      resolve(cert);
    };
    socket.once('secureConnect', () => done(socket.getPeerX509Certificate() ?? null));
    socket.once('error', () => done(null));
    socket.once('timeout', () => done(null));
  });
}

/** The "CA Issuers" address in a certificate's Authority Information Access */
function issuerAddress(cert: X509Certificate): string | null {
  const line = cert.infoAccess
    ?.split('\n')
    .find((l) => l.startsWith('CA Issuers - URI:'))
    ?.slice('CA Issuers - URI:'.length)
    .trim();
  return line && /^https?:\/\//i.test(line) ? line : null;
}

/**
 * The address to ask for: discovery never uses plain http (owner decision,
 * 23 Nov 2026), so an http address is asked over https.
 */
function addressFor(url: string, context: CrawlContext): string {
  return context.purpose === 'discovery' ? url.replace(/^http:\/\//i, 'https://') : url;
}

/** A source's own headers (its credentials) go to its own host only, never where it redirects to. */
function sameHost(from: string, to: string): boolean {
  if (from === to) return true;
  const a = new URL(from);
  const b = new URL(to);
  return a.hostname === b.hostname && (b.protocol === 'https:' || a.protocol === b.protocol);
}

/** A redirect's target, or null when it names none that can be read. */
function redirectTarget(location: string, from: string): string | null {
  try {
    return new URL(location, from).toString();
  } catch {
    return null;
  }
}

class Semaphore {
  private waiting: Array<() => void> = [];
  constructor(private permits: number) {}
  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.permits++;
  }
}

interface ReadBody {
  text: string;
  truncated: boolean;
  bytes: number;
  buffer?: Buffer;
}
const NO_BODY: ReadBody = { text: '', truncated: false, bytes: 0 };

async function readCapped(res: Response, maxBytes: number): Promise<ReadBody> {
  if (!res.body) return NO_BODY;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => {});
      return { text: '', truncated: true, bytes };
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks);
  return { text: buffer.toString('utf8'), truncated: false, bytes, buffer };
}

/** An attempt that brought no whole answer: it never came, or it was cut. */
class AttemptError extends Error {
  constructor(
    readonly phase: 'network' | 'cut',
    readonly failure: unknown
  ) {
    super(describe(failure));
  }
}

export class IngestHttpClient {
  private gate = new Semaphore(GLOBAL_CONCURRENCY);

  /**
   * Robots-checked request with redirects followed hop by hop. Throws only a
   * CrawlHeldError: the engine, a limit or the proxy held it back.
   */
  async request(url: string, options: IngestRequest = {}): Promise<IngestResponse> {
    const context = crawlContext();
    const maxRedirects = options.maxRedirects ?? 3;
    const first = addressFor(url, context);
    let current = first;
    for (let hop = 0; ; hop++) {
      const refusal = await this.refusal(current, context);
      if (refusal) return refusal;
      const robots = await checkRobots(current, (u) => this.robotsTxt(u, context));
      if (!robots.ok) return this.refused(current, robots.outcome, robots.reason);
      const res = await this.raw(
        current,
        {
          ...options,
          headers: sameHost(first, current) ? options.headers : undefined,
          maxRedirects: 0,
        },
        robots.crawlDelayMs ?? 0,
        context
      );
      const target = res.location ? redirectTarget(res.location, current) : null;
      if (!target || hop >= maxRedirects) return res;
      const next = addressFor(target, context);
      // Sent back to plain http, which isn't asked: the same page again and again
      if (next === current) return res;
      current = next;
    }
  }

  /** GET a JSON document. `data` is undefined when the body isn't JSON. */
  async getJson<T = unknown>(
    url: string,
    options: IngestRequest = {}
  ): Promise<{ res: IngestResponse; data?: T }> {
    const res = await this.request(url, { accept: 'application/json', ...options });
    if (res.outcome !== 'ok') return { res };
    try {
      return { res, data: JSON.parse(res.body) as T };
    } catch {
      return {
        res: { ...res, outcome: 'http_error', error: 'the response is not valid JSON' },
      };
    }
  }

  /** Whether robots.txt and the safe-host rule let the engine fetch `url`. */
  async allowed(url: string): Promise<{ ok: boolean; reason?: string }> {
    const context = crawlContext();
    const refusal = await this.refusal(url, context);
    if (refusal) return { ok: false, reason: refusal.error };
    const robots = await checkRobots(url, (u) => this.robotsTxt(u, context));
    return robots.ok ? { ok: true } : { ok: false, reason: robots.reason ?? robots.outcome };
  }

  /** The sitemaps `url`'s host lists in its robots.txt (none on a safe-host refusal). */
  async sitemaps(url: string): Promise<string[]> {
    const context = crawlContext();
    const address = addressFor(url, context);
    if (await this.refusal(address, context)) return [];
    return robotsSitemaps(address, (u) => this.robotsTxt(u, context));
  }

  /**
   * Download a large file (a whole-feed snapshot) to disk on its own
   * connection and check it is all there: the bytes against Content-Length,
   * and the caller's `complete` check on the file's tail. Uncompressed unless
   * the caller asks for `compressed`: then the server may send it gzip or
   * brotli, it is decoded on the way to disk, and only the `complete` check
   * can tell a cut transfer (Content-Length counts the compressed bytes, and a
   * cut compressed stream ends without an error). Each attempt writes its own
   * file; nothing is retried inline (the census found the Workable feed cut
   * mid-way and rate-limited for an hour after quick retries). Redirects are
   * followed one at a time, each checked as a request's are.
   */
  async download(
    url: string,
    filePath: string,
    options: DownloadOptions = {}
  ): Promise<DownloadResult> {
    const context = crawlContext();
    let current = url;
    for (let hop = 0; ; hop++) {
      const got = await this.downloadHop(
        current,
        filePath,
        { ...options, headers: sameHost(url, current) ? options.headers : undefined },
        context
      );
      if (!('location' in got)) return got;
      const target = redirectTarget(got.location, current);
      if (!target || hop >= DOWNLOAD_REDIRECTS) {
        return { outcome: 'http_error', status: got.status, bytes: 0, error: 'redirected too far' };
      }
      current = target;
    }
  }

  /** One address of a download: the file, why not, or where it says to go. */
  private async downloadHop(
    url: string,
    filePath: string,
    options: DownloadOptions,
    context: CrawlContext
  ): Promise<DownloadResult | { location: string; status: number }> {
    const refusal = await this.refusal(url, context);
    if (refusal) return { outcome: refusal.outcome, status: 0, bytes: 0, error: refusal.error };
    const robots = await checkRobots(url, (u) => this.robotsTxt(u, context));
    if (!robots.ok) return { outcome: robots.outcome, status: 0, bytes: 0, error: robots.reason };

    const bucket = bucketFor(new URL(url).hostname);
    const cooldown = await getCooldown(bucket.key);
    if (cooldown) {
      return {
        outcome: 'rate_limited',
        status: 0,
        bytes: 0,
        retryAfterMs: cooldown.until - Date.now(),
        error: cooldown.reason,
      };
    }
    const circuit = await circuitAllows(bucket.key);
    if (!circuit.allowed) {
      return {
        outcome: 'circuit_open',
        status: 0,
        bytes: 0,
        retryAfterMs: (circuit.openUntil ?? Date.now()) - Date.now(),
        error: circuit.reason,
      };
    }
    const configured = options.ratePerMinute ? 60_000 / options.ratePerMinute : 0;
    await sleep(
      await reserveSlot(
        bucket.key,
        Math.max(bucket.intervalMs, robots.crawlDelayMs ?? 0, configured)
      )
    );
    await stillMayAsk(context);

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const controller = new AbortController();
    const endWatch = whileAllowed(controller, context);
    const timer = setTimeout(
      () => controller.abort(new Error('the download took too long')),
      options.timeoutMs ?? 90 * 60_000
    );
    const sent = new Date();
    /** What the request log says of this download, whichever way it ends */
    const noted = (status: number, bytes: number, error?: string) => {
      logRequest(
        { at: sent, method: 'GET', url, status, bytes, ms: Date.now() - sent.getTime(), error },
        context
      );
    };
    try {
      let response: Response;
      try {
        response = await egressFetch(url, {
          redirect: 'manual',
          headers: {
            'User-Agent': BOT_USER_AGENT,
            From: BOT_FROM,
            Accept: '*/*',
            // fetch decodes gzip and brotli itself, so the stream below is the file.
            'Accept-Encoding': options.compressed ? 'gzip, br' : 'identity',
            ...(options.headers ?? {}),
            ...(options.etag ? { 'If-None-Match': options.etag } : {}),
            ...(options.lastModified ? { 'If-Modified-Since': options.lastModified } : {}),
          },
          signal: controller.signal,
        });
      } catch (err) {
        const code = causeCode(err);
        if (code === 'EPROXYDOWN') throw new CrawlHeldError('proxy', causeMessage(err));
        const held = cutOffBy(controller);
        noted(0, 0, held ? 'stopped' : (code ?? causeMessage(err)));
        if (held) throw held;
        await recordOutcome(bucket.key, false, 'network error');
        return { outcome: 'network_error', status: 0, bytes: 0, error: describe(err) };
      }
      ingestHttpRequests.inc({ host: bucket.key, code: String(response.status) });
      await noteAnswer(response.status, context);
      const etag = response.headers.get('etag');
      const lastModified = response.headers.get('last-modified');
      if (response.status === 304) {
        noted(304, 0);
        await recordOutcome(bucket.key, true);
        return {
          outcome: 'not_modified',
          status: 304,
          bytes: 0,
          etag: etag ?? options.etag ?? null,
          lastModified: lastModified ?? options.lastModified ?? null,
        };
      }
      if (response.status >= 300 && response.status < 400) {
        noted(response.status, 0);
        await response.body?.cancel().catch(() => {});
        const location = response.headers.get('location');
        return location
          ? { location, status: response.status }
          : { outcome: 'http_error', status: response.status, bytes: 0 };
      }
      if (response.status === 429 || response.status === 503) {
        noted(response.status, 0);
        const wait = retryDelayMs(response.headers, 3);
        await setCooldown(bucket.key, Date.now() + wait, `HTTP ${response.status} on a download`);
        await response.body?.cancel().catch(() => {});
        return { outcome: 'rate_limited', status: response.status, bytes: 0, retryAfterMs: wait };
      }
      if (!response.ok || !response.body) {
        noted(response.status, 0);
        await recordOutcome(bucket.key, response.status < 500, `HTTP ${response.status}`);
        await response.body?.cancel().catch(() => {});
        return { outcome: 'http_error', status: response.status, bytes: 0 };
      }
      const maxBytes = options.maxBytes ?? 1024 * 1024 * 1024;
      const coding = response.headers.get('content-encoding')?.trim().toLowerCase() || null;
      const encoding = coding && coding !== 'identity' ? coding : null;
      // An encoded body's Content-Length counts what came over the wire, not the file.
      const expected = encoding ? NaN : Number(response.headers.get('content-length'));
      const expectedBytes = Number.isFinite(expected) && expected > 0 ? expected : undefined;
      if (expectedBytes && expectedBytes > maxBytes) {
        noted(response.status, 0, 'too large');
        await response.body.cancel().catch(() => {});
        return { outcome: 'too_large', status: response.status, bytes: 0, expectedBytes };
      }
      const out = fs.createWriteStream(filePath);
      let bytes = 0;
      let tail = '';
      try {
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          bytes += chunk.byteLength;
          if (bytes > maxBytes) throw new Error(`larger than ${maxBytes} bytes`);
          if (!out.write(chunk)) await new Promise<void>((resolve) => out.once('drain', resolve));
          tail = (tail + Buffer.from(chunk).toString('utf8')).slice(-4096);
        }
        await new Promise<void>((resolve, reject) =>
          out.end((err?: Error | null) => (err ? reject(err) : resolve()))
        );
      } catch (err) {
        out.destroy();
        const held = cutOffBy(controller);
        noted(response.status, bytes, held ? 'stopped' : 'cut');
        if (held) throw held;
        await recordOutcome(bucket.key, false, 'download cut');
        return {
          outcome: bytes > maxBytes ? 'too_large' : 'network_error',
          status: response.status,
          bytes,
          expectedBytes,
          encoding,
          error: describe(err),
        };
      }
      noted(response.status, bytes);
      const whole = { status: response.status, bytes, expectedBytes, encoding };
      if (expectedBytes && bytes !== expectedBytes) {
        return {
          ...whole,
          outcome: 'network_error',
          error: `incomplete: ${bytes} of ${expectedBytes} bytes`,
        };
      }
      if (options.complete && !options.complete(tail)) {
        return {
          ...whole,
          outcome: 'network_error',
          error: `incomplete: the file ends before its closing tag${encoding ? ` (sent ${encoding})` : ''}`,
        };
      }
      await recordOutcome(bucket.key, true);
      return { ...whole, outcome: 'ok', etag, lastModified };
    } finally {
      clearTimeout(timer);
      endWatch();
    }
  }

  private refused(url: string, outcome: IngestOutcome, error?: string): IngestResponse {
    return { outcome, status: 0, url, body: '', bytes: 0, error };
  }

  /**
   * What stands in the way of asking an address, before anything goes out: how
   * it looks, the engine and its limits (these throw), then its lookup. Null
   * when it may be asked.
   */
  private async refusal(url: string, context: CrawlContext): Promise<IngestResponse | null> {
    const shape = urlShapeReason(url);
    if (shape) return this.refused(url, 'unsafe_host', shape);
    const { hostname } = new URL(url);
    await mayAsk(hostname, context);
    const { unsafe, unresolved } = await hostVerdict(url);
    if (unsafe) return this.refused(url, 'unsafe_host', unsafe);
    if (unresolved) {
      return {
        ...this.refused(url, 'network_error', `getaddrinfo ${unresolved} ${hostname}`),
        errorCode: unresolved,
      };
    }
    return null;
  }

  /** robots.txt itself, for robots.ts: checked like any address, wherever it redirects to. */
  private async robotsTxt(url: string, context: CrawlContext): Promise<IngestResponse> {
    return (await this.refusal(url, context)) ?? this.raw(url, robotsOptions, 0, context);
  }

  /**
   * Complete a host's certificate chain (CHAIN_INCOMPLETE): fetch the issuer
   * certificate its own names, and the next one up when that is needed too,
   * and add each to the trusted store as an intermediate. Nothing becomes
   * trusted that wasn't: a self-signed certificate is never added, each must
   * have signed the one below it, and a chain must still end at a root already
   * trusted (no partial chains). True when one was added: the request is worth
   * one more try.
   */
  private async completeChain(
    url: URL,
    slot: () => Promise<number>,
    context: CrawlContext
  ): Promise<boolean> {
    const host = url.hostname;
    const last = chainTried.get(host);
    if (last && Date.now() - last < CHAIN_RETRY_MS) return false;
    chainTried.set(host, Date.now());
    await sleep(await slot());
    await stillMayAsk(context);
    const port = Number(url.port) || 443;
    const sent = new Date();
    let cert = await presentedCertificate(host, port);
    logRequest(
      {
        at: sent,
        method: 'TLS',
        url: url.origin,
        status: 0,
        bytes: 0,
        ms: Date.now() - sent.getTime(),
        error: 'certificate only',
      },
      context
    );
    const found: string[] = [];
    for (let hop = 0; cert && hop < 2; hop++) {
      const address = issuerAddress(cert);
      if (!address || (await this.refusal(address, context))) break;
      const res = await this.raw(
        address,
        { binary: true, maxBytes: 64 * 1024, timeoutMs: 15_000, retries: 1, maxRedirects: 0 },
        0,
        context
      );
      if (res.outcome !== 'ok' || !res.data) break;
      let issuer: X509Certificate;
      try {
        issuer = new X509Certificate(res.data);
      } catch {
        break; // a PKCS#7 bundle or not a certificate
      }
      const signed = cert.checkIssued(issuer) && cert.verify(issuer.publicKey);
      const selfSigned = issuer.checkIssued(issuer);
      if (!signed || !issuer.ca || selfSigned) break;
      if (!intermediatesAdded.has(issuer.fingerprint256)) found.push(issuer.toString());
      intermediatesAdded.add(issuer.fingerprint256);
      cert = issuer;
    }
    if (found.length === 0) return false;
    tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...found]);
    return true;
  }

  /**
   * One attempt: sent when a place is free and the engine still allows it, its
   * answer read whole and written down. Throws AttemptError when no whole
   * answer came, CrawlHeldError when the engine or the proxy held it back.
   */
  private async attempt(
    url: string,
    options: IngestRequest,
    maxBytes: number,
    bucket: string,
    context: CrawlContext
  ): Promise<{ res: Response; read: ReadBody }> {
    await this.gate.acquire();
    const controller = new AbortController();
    let endWatch = () => {};
    let total: NodeJS.Timeout | undefined;
    let waitForHeaders: NodeJS.Timeout | undefined;
    try {
      // Its turn has come, perhaps after a long wait: a stop meanwhile holds it here
      await stillMayAsk(context);
      endWatch = whileAllowed(controller, context);
      const headers: Record<string, string> = {
        'User-Agent': BOT_USER_AGENT,
        From: BOT_FROM,
        Accept: options.accept ?? '*/*',
        'Accept-Language': 'en',
        ...(options.headers ?? {}),
      };
      if (options.etag) headers['If-None-Match'] = options.etag;
      if (options.lastModified) headers['If-Modified-Since'] = options.lastModified;

      const method = options.method ?? 'GET';
      const sent = new Date();
      const noted = (status: number, bytes: number, error?: string) => {
        logRequest(
          { at: sent, method, url, status, bytes, ms: Date.now() - sent.getTime(), error },
          context
        );
      };
      total = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
      waitForHeaders = setTimeout(() => controller.abort(), options.headersTimeoutMs ?? 30_000);
      let res: Response;
      try {
        res = await egressFetch(url, {
          method,
          redirect: 'manual',
          headers,
          body: options.body,
          signal: controller.signal,
        });
      } catch (err) {
        const code = causeCode(err);
        // It never reached the site: the proxy's trouble, and not a request to write down
        if (code === 'EPROXYDOWN') throw new CrawlHeldError('proxy', causeMessage(err));
        const held = cutOffBy(controller);
        noted(0, 0, held ? 'stopped' : (code ?? causeMessage(err)));
        if (held) throw held;
        ingestHttpRequests.inc({ host: bucket, code: 'network' });
        throw new AttemptError('network', err);
      } finally {
        clearTimeout(waitForHeaders);
      }

      let read = NO_BODY;
      try {
        if (res.status >= 300 && res.status < 400) await res.body?.cancel().catch(() => {});
        else read = await readCapped(res, maxBytes);
      } catch (err) {
        const held = cutOffBy(controller);
        noted(res.status, 0, held ? 'stopped' : 'cut');
        if (held) throw held;
        ingestHttpRequests.inc({ host: bucket, code: 'cut' });
        throw new AttemptError('cut', err);
      }
      noted(res.status, read.bytes);
      ingestHttpRequests.inc({ host: bucket, code: String(res.status) });
      await noteAnswer(res.status, context);
      return { res, read };
    } finally {
      clearTimeout(waitForHeaders);
      clearTimeout(total);
      endWatch();
      this.gate.release();
    }
  }

  /**
   * One request (plus retries) without the robots check: robots.txt itself,
   * and each robots-approved hop.
   */
  private async raw(
    url: string,
    options: IngestRequest,
    crawlDelayMs: number,
    context: CrawlContext
  ): Promise<IngestResponse> {
    const host = new URL(url).hostname;
    const bucket = bucketFor(host);
    const retries = options.retries ?? 2;
    const maxBytes = options.maxBytes ?? 20 * 1024 * 1024;
    const configuredInterval = options.ratePerMinute ? 60_000 / options.ratePerMinute : 0;
    const intervalMs = Math.max(bucket.intervalMs, crawlDelayMs, configuredInterval);
    const slot = () => reserveSlot(bucket.key, intervalMs);
    let chainCompleted = false;
    let proxyWaits = 0;

    for (let attempt = 0; ; attempt++) {
      const cooldown = await getCooldown(bucket.key);
      if (cooldown) {
        return {
          ...this.refused(url, 'rate_limited', cooldown.reason),
          retryAfterMs: cooldown.until - Date.now(),
        };
      }
      const circuit = await circuitAllows(bucket.key);
      if (!circuit.allowed) {
        return {
          ...this.refused(url, 'circuit_open', circuit.reason ?? 'the host circuit is open'),
          retryAfterMs: Math.max(0, (circuit.openUntil ?? Date.now()) - Date.now()),
        };
      }
      await sleep(await slot());

      let res: Response;
      let read: ReadBody;
      try {
        ({ res, read } = await this.attempt(url, options, maxBytes, bucket.key, context));
      } catch (err) {
        if (isHeld(err)) {
          if (err.reason !== 'proxy' || proxyWaits >= PROXY_RETRY_MS.length) throw err;
          // Nothing reached the site, so it costs none of its tries
          await sleep(PROXY_RETRY_MS[proxyWaits++]!);
          attempt--;
          continue;
        }
        if (!(err instanceof AttemptError)) throw err;
        if (err.phase === 'cut') {
          if (attempt < retries) {
            await sleep(retryDelayMs(undefined, attempt));
            continue;
          }
          await recordOutcome(bucket.key, false, 'responses cut short');
          return this.refused(url, 'network_error', `the response was cut: ${err.message}`);
        }
        const errorCode = causeCode(err.failure);
        // The proxy doesn't connect there: the address, not the site, is at fault
        if (errorCode === 'EPROXYREFUSED') {
          return { ...this.refused(url, 'unsafe_host', causeMessage(err.failure)), errorCode };
        }
        // A chain the server sent incomplete: completed once, then tried again
        if (
          errorCode &&
          CHAIN_INCOMPLETE.has(errorCode) &&
          !chainCompleted &&
          url.startsWith('https:')
        ) {
          chainCompleted = true;
          const completed = await this.completeChain(new URL(url), slot, context).catch(
            (e: unknown) => {
              if (isHeld(e)) throw e;
              return false;
            }
          );
          if (completed) {
            attempt--;
            continue;
          }
        }
        // DNS and certificate failures won't fix themselves in seconds.
        const permanent =
          errorCode === 'ENOTFOUND' || /CERT|SIGNATURE|SELF_SIGNED|ERR_TLS/.test(errorCode ?? '');
        if (attempt < retries && !permanent) {
          await sleep(retryDelayMs(undefined, attempt));
          continue;
        }
        await recordOutcome(bucket.key, false, 'network errors');
        return { ...this.refused(url, 'network_error', err.message), errorCode };
      }

      if (read.truncated) {
        return {
          ...this.refused(url, 'too_large', `larger than ${maxBytes} bytes`),
          status: res.status,
          bytes: read.bytes,
        };
      }

      if (isChallenge(res.status, res.headers, read.text)) {
        // Rule L1: a challenge is a refusal. Never retried, never worked around.
        const openUntil = await tripCircuit(
          bucket.key,
          `challenge page (HTTP ${res.status})`,
          bucket.challengePauseMs
        );
        return {
          ...this.refused(url, 'challenge', `challenge page from ${host}`),
          status: res.status,
          retryAfterMs: Math.max(0, openUntil - Date.now()),
        };
      }

      const etag = res.headers.get('etag');
      const lastModified = res.headers.get('last-modified');

      if (res.status === 304) {
        await recordOutcome(bucket.key, true);
        return {
          outcome: 'not_modified',
          status: 304,
          url,
          body: '',
          bytes: 0,
          headers: res.headers,
          etag: etag ?? options.etag ?? null,
          lastModified: lastModified ?? options.lastModified ?? null,
        };
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location') ?? undefined;
        return {
          outcome: location ? 'ok' : 'http_error',
          status: res.status,
          url,
          body: '',
          bytes: 0,
          headers: res.headers,
          location,
        };
      }

      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (retryable) {
        const wait = retryDelayMs(res.headers, attempt);
        if (wait > INLINE_RETRY_MAX_MS) {
          // Park the host rather than hold a worker: a later run picks it up.
          await setCooldown(bucket.key, Date.now() + wait, `HTTP ${res.status}, Retry-After`);
          return {
            ...this.refused(url, 'rate_limited', `HTTP ${res.status}`),
            status: res.status,
            retryAfterMs: wait,
            headers: res.headers,
          };
        }
        if (attempt < retries) {
          await sleep(wait);
          continue;
        }
        await recordOutcome(bucket.key, false, `HTTP ${res.status}`);
        return {
          outcome: res.status === 429 ? 'rate_limited' : 'http_error',
          status: res.status,
          url,
          body: read.text,
          bytes: read.bytes,
          headers: res.headers,
          retryAfterMs: res.status === 429 ? wait : undefined,
        };
      }

      const ok = res.status >= 200 && res.status < 300;
      // A 404 or 410 is the resource's answer, not the host failing.
      await recordOutcome(
        bucket.key,
        ok || res.status === 404 || res.status === 410,
        `HTTP ${res.status}`
      );
      return {
        outcome: ok ? 'ok' : 'http_error',
        status: res.status,
        url,
        body: read.text,
        data: options.binary ? read.buffer : undefined,
        bytes: read.bytes,
        headers: res.headers,
        etag,
        lastModified,
      };
    }
  }
}

const robotsOptions: IngestRequest = {
  maxBytes: 512 * 1024,
  retries: 1,
  timeoutMs: 20_000,
  maxRedirects: 0,
};

function describe(err: unknown): string {
  const code = causeCode(err);
  const base = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return code ? `${base} (${code})` : base;
}

/** The one client every connector, medium and checker uses. */
export const ingestHttp = new IngestHttpClient();
