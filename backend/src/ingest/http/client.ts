import fs from 'fs';
import path from 'path';
import tls from 'tls';
import { X509Certificate } from 'crypto';
import { BOT_FROM, BOT_USER_AGENT } from './identity';
import { bucketFor, getCooldown, reserveSlot, setCooldown, sleep } from './pacing';
import { circuitAllows, recordOutcome, tripCircuit } from './circuit';
import { checkRobots, robotsSitemaps } from './robots';
import { unsafeUrlReason } from './safe-host';
import { ingestHttpRequests } from '../metrics';

/**
 * The engine's outbound HTTP client (task 1.2; master §6.5)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every request the engine makes goes through here, so the rules hold for
 * every connector and medium:
 *   - a fixed bot identity (`HireAddaBot/1.0`, `From: bot@hireadda.in`);
 *   - public hosts only (safe-host.ts), robots.txt checked on every hop;
 *   - per-host pacing shared across processes, slowed by Crawl-delay and by
 *     any lower rate a super-admin sets on the operation;
 *   - retries with full-jitter backoff on network errors, 408, 429 and 5xx;
 *     Retry-After honoured — a long one parks the host (cooldown) instead of
 *     sleeping in a worker;
 *   - a host circuit breaker; a challenge page opens it at once and is never
 *     worked around (rule L1);
 *   - conditional requests (ETag, Last-Modified), timeouts and size caps.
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

/** Longest Retry-After slept in place; anything longer parks the host. */
const INLINE_RETRY_MAX_MS = 60_000;
const RETRY_AFTER_CAP_MS = 60 * 60_000;
const GLOBAL_CONCURRENCY = 16;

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

/** The certificate a host presents (a handshake only, nothing sent), or null */
function presentedCertificate(host: string, port: number): Promise<X509Certificate | null> {
  return new Promise((resolve) => {
    const socket = tls.connect({
      host,
      port,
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

async function readCapped(
  res: Response,
  maxBytes: number
): Promise<{ text: string; truncated: boolean; bytes: number; buffer?: Buffer }> {
  if (!res.body) return { text: '', truncated: false, bytes: 0 };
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

export class IngestHttpClient {
  private gate = new Semaphore(GLOBAL_CONCURRENCY);

  /** Robots-checked request with redirects followed hop by hop. */
  async request(url: string, options: IngestRequest = {}): Promise<IngestResponse> {
    const maxRedirects = options.maxRedirects ?? 3;
    let current = url;
    for (let hop = 0; ; hop++) {
      const unsafe = await unsafeUrlReason(current);
      if (unsafe) return this.refused(current, 'unsafe_host', unsafe);
      const robots = await checkRobots(current, (u) => this.raw(u, robotsOptions, 0));
      if (!robots.ok) return this.refused(current, robots.outcome, robots.reason);
      const res = await this.raw(
        current,
        { ...options, maxRedirects: 0 },
        robots.crawlDelayMs ?? 0
      );
      if (res.location && hop < maxRedirects) {
        current = new URL(res.location, current).toString();
        continue;
      }
      return res;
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
    const unsafe = await unsafeUrlReason(url);
    if (unsafe) return { ok: false, reason: unsafe };
    const robots = await checkRobots(url, (u) => this.raw(u, robotsOptions, 0));
    return robots.ok ? { ok: true } : { ok: false, reason: robots.reason ?? robots.outcome };
  }

  /** The sitemaps `url`'s host lists in its robots.txt (none on a safe-host refusal). */
  async sitemaps(url: string): Promise<string[]> {
    if (await unsafeUrlReason(url)) return [];
    return robotsSitemaps(url, (u) => this.raw(u, robotsOptions, 0));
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
   * mid-way and rate-limited for an hour after quick retries).
   */
  async download(
    url: string,
    filePath: string,
    options: {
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
    } = {}
  ): Promise<{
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
  }> {
    const unsafe = await unsafeUrlReason(url);
    if (unsafe) return { outcome: 'unsafe_host', status: 0, bytes: 0, error: unsafe };
    const robots = await checkRobots(url, (u) => this.raw(u, robotsOptions, 0));
    if (!robots.ok) return { outcome: robots.outcome, status: 0, bytes: 0, error: robots.reason };

    const host = new URL(url).hostname;
    const bucket = bucketFor(host);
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

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const maxBytes = options.maxBytes ?? 1024 * 1024 * 1024;
    let response: Response;
    try {
      response = await fetch(url, {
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
        signal: AbortSignal.timeout(options.timeoutMs ?? 90 * 60_000),
      });
    } catch (err) {
      await recordOutcome(bucket.key, false, 'network error');
      return { outcome: 'network_error', status: 0, bytes: 0, error: describe(err) };
    }
    ingestHttpRequests.inc({ host: bucket.key, code: String(response.status) });
    const etag = response.headers.get('etag');
    const lastModified = response.headers.get('last-modified');
    if (response.status === 304) {
      await recordOutcome(bucket.key, true);
      return {
        outcome: 'not_modified',
        status: 304,
        bytes: 0,
        etag: etag ?? options.etag ?? null,
        lastModified: lastModified ?? options.lastModified ?? null,
      };
    }
    if (response.status === 429 || response.status === 503) {
      const wait = retryDelayMs(response.headers, 3);
      await setCooldown(bucket.key, Date.now() + wait, `HTTP ${response.status} on a download`);
      await response.body?.cancel().catch(() => {});
      return { outcome: 'rate_limited', status: response.status, bytes: 0, retryAfterMs: wait };
    }
    if (!response.ok || !response.body) {
      await recordOutcome(bucket.key, response.status < 500, `HTTP ${response.status}`);
      await response.body?.cancel().catch(() => {});
      return { outcome: 'http_error', status: response.status, bytes: 0 };
    }
    const coding = response.headers.get('content-encoding')?.trim().toLowerCase() || null;
    const encoding = coding && coding !== 'identity' ? coding : null;
    // An encoded body's Content-Length counts what came over the wire, not the file.
    const expected = encoding ? NaN : Number(response.headers.get('content-length'));
    const expectedBytes = Number.isFinite(expected) && expected > 0 ? expected : undefined;
    if (expectedBytes && expectedBytes > maxBytes) {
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
    if (expectedBytes && bytes !== expectedBytes) {
      return {
        outcome: 'network_error',
        status: response.status,
        bytes,
        expectedBytes,
        encoding,
        error: `incomplete: ${bytes} of ${expectedBytes} bytes`,
      };
    }
    if (options.complete && !options.complete(tail)) {
      return {
        outcome: 'network_error',
        status: response.status,
        bytes,
        expectedBytes,
        encoding,
        error: `incomplete: the file ends before its closing tag${encoding ? ` (sent ${encoding})` : ''}`,
      };
    }
    await recordOutcome(bucket.key, true);
    return {
      outcome: 'ok',
      status: response.status,
      bytes,
      expectedBytes,
      etag,
      lastModified,
      encoding,
    };
  }

  private refused(url: string, outcome: IngestOutcome, error?: string): IngestResponse {
    return { outcome, status: 0, url, body: '', bytes: 0, error };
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
  private async completeChain(url: URL): Promise<boolean> {
    const host = url.hostname;
    const last = chainTried.get(host);
    if (last && Date.now() - last < CHAIN_RETRY_MS) return false;
    chainTried.set(host, Date.now());
    let cert = await presentedCertificate(host, Number(url.port) || 443);
    const found: string[] = [];
    for (let hop = 0; cert && hop < 2; hop++) {
      const address = issuerAddress(cert);
      if (!address || (await unsafeUrlReason(address))) break;
      const res = await this.raw(
        address,
        { binary: true, maxBytes: 64 * 1024, timeoutMs: 15_000, retries: 1, maxRedirects: 0 },
        0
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
   * One request (plus retries) without the robots check: robots.txt itself,
   * and each robots-approved hop.
   */
  private async raw(
    url: string,
    options: IngestRequest,
    crawlDelayMs: number
  ): Promise<IngestResponse> {
    const host = new URL(url).hostname;
    const bucket = bucketFor(host);
    const retries = options.retries ?? 2;
    const maxBytes = options.maxBytes ?? 20 * 1024 * 1024;
    const configuredInterval = options.ratePerMinute ? 60_000 / options.ratePerMinute : 0;
    const intervalMs = Math.max(bucket.intervalMs, crawlDelayMs, configuredInterval);
    let chainCompleted = false;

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
      await sleep(await reserveSlot(bucket.key, intervalMs));
      await this.gate.acquire();

      const headers: Record<string, string> = {
        'User-Agent': BOT_USER_AGENT,
        From: BOT_FROM,
        Accept: options.accept ?? '*/*',
        'Accept-Language': 'en',
        ...(options.headers ?? {}),
      };
      if (options.etag) headers['If-None-Match'] = options.etag;
      if (options.lastModified) headers['If-Modified-Since'] = options.lastModified;

      const controller = new AbortController();
      const total = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
      const headersTimer = setTimeout(() => controller.abort(), options.headersTimeoutMs ?? 30_000);
      let res: Response;
      try {
        res = await fetch(url, {
          method: options.method ?? 'GET',
          redirect: 'manual',
          headers,
          body: options.body,
          signal: controller.signal,
        });
        clearTimeout(headersTimer);
      } catch (err) {
        clearTimeout(headersTimer);
        clearTimeout(total);
        this.gate.release();
        ingestHttpRequests.inc({ host: bucket.key, code: 'network' });
        const errorCode = causeCode(err);
        // A chain the server sent incomplete: completed once, then tried again
        if (
          errorCode &&
          CHAIN_INCOMPLETE.has(errorCode) &&
          !chainCompleted &&
          url.startsWith('https:')
        ) {
          chainCompleted = true;
          if (await this.completeChain(new URL(url)).catch(() => false)) {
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
        return {
          ...this.refused(url, 'network_error', describe(err)),
          errorCode,
        };
      }

      let read: { text: string; truncated: boolean; bytes: number; buffer?: Buffer };
      try {
        read =
          res.status >= 300 && res.status < 400
            ? { text: '', truncated: false, bytes: 0 }
            : await readCapped(res, maxBytes);
      } catch (err) {
        clearTimeout(total);
        this.gate.release();
        ingestHttpRequests.inc({ host: bucket.key, code: 'cut' });
        if (attempt < retries) {
          await sleep(retryDelayMs(undefined, attempt));
          continue;
        }
        await recordOutcome(bucket.key, false, 'responses cut short');
        return this.refused(url, 'network_error', `the response was cut: ${describe(err)}`);
      }
      clearTimeout(total);
      this.gate.release();
      ingestHttpRequests.inc({ host: bucket.key, code: String(res.status) });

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
