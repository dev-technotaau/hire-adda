import https from 'https';
import net from 'net';
import tls from 'tls';
import type { Duplex } from 'stream';
import { Agent, Pool, buildConnector, fetch as undiciFetch, type Dispatcher } from 'undici';

/**
 * The crawler's way out (docs/external-jobs-porting/PLAN.md, 26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every request HireAddaBot makes leaves from a server of its own, never from
 * the VPS that runs Hire Adda: crawling from the VPS got it suspended twice,
 * and a third suspension is permanent. That server runs a locked-down Squid
 * proxy (infra/crawler-proxy), reached over TLS with a password.
 *
 *   https://site  a tunnel: CONNECT site:443 to the proxy, then our own TLS
 *                 with the site inside it. The proxy sees the site's name and
 *                 the bytes, never the page.
 *   http://site   asked of the proxy with the full address.
 *
 * There is no way round it. When the proxy can't be reached the request fails
 * (`ProxyDownError`), and in production a missing or broken setting closes the
 * way out altogether (`egressState`): only a development machine or a test,
 * with no proxy set, asks directly.
 *
 * The connection to the proxy trusts one certificate, the proxy's own
 * (INGEST_EGRESS_PROXY_CERT), so nobody in between can read the password.
 */

/** The name in the proxy's certificate, whatever address it is reached at. */
export const PROXY_NAME = 'crawler.hireadda.in';

/** Reaching the proxy and its TLS handshake: Mumbai to Mumbai, so far under a second. */
const REACH_PROXY_MS = 10_000;
/** From asking for a site to the proxy's answer: its lookup and its connection there (20 s). */
const REACH_SITE_MS = 30_000;
/** Our own handshake with the site, inside the tunnel. */
const SITE_TLS_MS = 20_000;
/** Failures in a row before new work waits for the proxy. */
const DOWN_AFTER = 3;
/**
 * After this long without another failure the proxy counts as usable again. The
 * ingest worker tries it every minute; an API pod only when someone asks for
 * something, so it would never learn that the proxy is back.
 */
const DOWN_FOR_MS = 3 * 60_000;

export interface EgressProxy {
  host: string;
  port: number;
  /** The Proxy-Authorization header */
  auth: string;
  /** The proxy's certificate (PEM), the only one its connection trusts */
  cert: string;
}

/** Nothing got through because of the proxy itself: not reached, or our setting or password is wrong. */
export class ProxyDownError extends Error {
  readonly code = 'EPROXYDOWN';
  constructor(message: string) {
    super(message);
    this.name = 'ProxyDownError';
  }
}

/** The proxy works, and says it couldn't or wouldn't reach the site. `code` as a direct request's. */
export class ProxyAnswerError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
    this.name = 'ProxyAnswerError';
  }
}

export type EgressState =
  | { mode: 'proxy'; proxy: EgressProxy }
  /** No proxy set, outside production: requests go straight out */
  | { mode: 'direct' }
  /** Production without a usable proxy setting: nothing leaves */
  | { mode: 'closed'; why: string };

function parseProxy(rawUrl: string, rawCert: string): EgressProxy {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('INGEST_EGRESS_PROXY_URL is not a URL');
  }
  if (url.protocol !== 'https:')
    throw new Error('INGEST_EGRESS_PROXY_URL must start with https://');
  if (!url.username || !url.password) {
    throw new Error("INGEST_EGRESS_PROXY_URL needs the proxy's user name and password");
  }
  const cert = rawCert.includes('BEGIN CERTIFICATE')
    ? rawCert
    : Buffer.from(rawCert, 'base64').toString('utf8');
  if (!cert.includes('BEGIN CERTIFICATE')) {
    throw new Error("INGEST_EGRESS_PROXY_CERT is not the proxy's certificate");
  }
  const login = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  return {
    host: url.hostname,
    port: Number(url.port) || 443,
    auth: `Basic ${Buffer.from(login).toString('base64')}`,
    cert,
  };
}

let known: { key: string; state: EgressState } | null = null;

/** How requests leave this process. Read from the environment, parsed once per value. */
export function egressState(): EgressState {
  const url = process.env.INGEST_EGRESS_PROXY_URL?.trim() ?? '';
  const cert = process.env.INGEST_EGRESS_PROXY_CERT?.trim() ?? '';
  const production = process.env.NODE_ENV === 'production';
  const key = `${production}\n${url}\n${cert}`;
  if (known?.key === key) return known.state;
  let state: EgressState;
  if (url) {
    try {
      state = { mode: 'proxy', proxy: parseProxy(url, cert) };
    } catch (err) {
      // A setting that can't be used never means "go straight out"
      state = { mode: 'closed', why: err instanceof Error ? err.message : String(err) };
    }
  } else {
    state = production
      ? { mode: 'closed', why: "The crawler's proxy isn't set up (INGEST_EGRESS_PROXY_URL)" }
      : { mode: 'direct' };
  }
  known = { key, state };
  return state;
}

// ── How the proxy is doing ──────────────────────────────────────────────

const health = {
  /** Failures in a row to reach the proxy */
  failures: 0,
  /** Failures in a row of the minute's check: a page of ours, fetched through it */
  checkFailures: 0,
  lastOkAt: null as number | null,
  lastFailure: null as string | null,
  lastFailureAt: null as number | null,
  certExpiresAt: null as number | null,
};
const traffic = { read: 0, written: 0 };

function reached(socket: tls.TLSSocket): void {
  health.failures = 0;
  health.lastOkAt = Date.now();
  const until = Date.parse(socket.getPeerX509Certificate()?.validTo ?? '');
  if (Number.isFinite(until)) health.certExpiresAt = until;
}

function failed(why: string): void {
  health.lastFailure = why;
  health.lastFailureAt = Date.now();
}

function notReached(why: string): ProxyDownError {
  health.failures++;
  failed(why);
  return new ProxyDownError(why);
}

/** What this process has seen of the proxy. */
export function proxyHealth(): Readonly<typeof health> {
  return { ...health };
}

/** Whether new work may count on the way out, and why not. */
export function egressReady(): { ok: true } | { ok: false; reason: string } {
  const state = egressState();
  if (state.mode === 'closed') return { ok: false, reason: state.why };
  const down = Math.max(health.failures, health.checkFailures) >= DOWN_AFTER;
  if (state.mode === 'proxy' && down && Date.now() - (health.lastFailureAt ?? 0) < DOWN_FOR_MS) {
    return {
      ok: false,
      reason: `The crawler's proxy can't be used: ${health.lastFailure ?? 'no answer'}`,
    };
  }
  return { ok: true };
}

/** The minute's check through the proxy went through, or why not (ingest/http/proxy-watch.ts). */
export function noteProxyCheck(problem: string | null): void {
  if (problem) {
    health.checkFailures++;
    failed(problem);
  } else {
    health.checkFailures = 0;
  }
}

/** Bytes between us and the proxy since last asked (what connections that ended carried). */
export function takeProxyTraffic(): { read: number; written: number } {
  const out = { ...traffic };
  traffic.read = 0;
  traffic.written = 0;
  return out;
}

function meter(socket: tls.TLSSocket): void {
  socket.once('close', () => {
    traffic.read += socket.bytesRead;
    traffic.written += socket.bytesWritten;
  });
}

// ── Connections ─────────────────────────────────────────────────────────

/** What the proxy's system answered when it tried to connect: Linux's error numbers */
const CONNECT_ERRORS: Partial<Record<string, string>> = {
  '101': 'ENETUNREACH',
  '104': 'ECONNRESET',
  '110': 'ETIMEDOUT',
  '111': 'ECONNREFUSED',
  '113': 'EHOSTUNREACH',
};

const PASSWORD_REFUSED = 'the proxy refused our user name or password (HTTP 407)';

/** Squid's own error pages name what went wrong (X-Squid-Error: "ERR_CONNECT_FAIL 111"). */
function answerError(target: string, status: number, squidError: string): ProxyAnswerError {
  const host = target.replace(/:\d+$/, '');
  if (/ERR_DNS_FAIL/.test(squidError)) {
    return new ProxyAnswerError(`getaddrinfo ENOTFOUND ${host} (at the proxy)`, 'ENOTFOUND');
  }
  if (status === 403) {
    return new ProxyAnswerError(`the proxy doesn't connect to ${target}`, 'EPROXYREFUSED');
  }
  if (status === 504 || /TIMEOUT/.test(squidError)) {
    return new ProxyAnswerError(`connect ETIMEDOUT ${target} (at the proxy)`, 'ETIMEDOUT');
  }
  if (/ERR_CONNECT_FAIL/.test(squidError)) {
    const code = CONNECT_ERRORS[/ (\d+)/.exec(squidError)?.[1] ?? ''] ?? 'ECONNREFUSED';
    return new ProxyAnswerError(`connect ${code} ${target} (at the proxy)`, code);
  }
  return new ProxyAnswerError(
    `the proxy couldn't reach ${target} (HTTP ${status}${squidError ? `, ${squidError}` : ''})`,
    'EPROXYANSWER'
  );
}

const headerText = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? value.join(', ') : (value ?? '');

/** One agent, so later connections to the proxy resume its TLS session. */
const toProxyAgent = new https.Agent({ keepAlive: false, maxCachedSessions: 4 });

/**
 * A connection to `host:port` through the proxy, ready for the site's own TLS.
 * Rejects with ProxyDownError or ProxyAnswerError.
 */
export function openTunnel(host: string, port = 443): Promise<Duplex> {
  const state = egressState();
  if (state.mode !== 'proxy') {
    return Promise.reject(
      new ProxyDownError(state.mode === 'closed' ? state.why : 'No proxy is set')
    );
  }
  const { proxy } = state;
  const target = `${net.isIPv6(host) ? `[${host}]` : host}:${port}`;
  return new Promise((resolve, reject) => {
    let atProxy = false;
    let settled = false;
    const finish = (err: Error | null, socket?: Duplex) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(socket!);
    };
    const req = https.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: target,
      headers: { Host: target, 'Proxy-Authorization': proxy.auth },
      agent: toProxyAgent,
      ca: proxy.cert,
      servername: PROXY_NAME,
      minVersion: 'TLSv1.2',
    });
    let timer = setTimeout(() => {
      req.destroy();
      finish(
        notReached(`no answer from ${proxy.host}:${proxy.port} in ${REACH_PROXY_MS / 1000} s`)
      );
    }, REACH_PROXY_MS);
    req.once('socket', (raw) => {
      const socket = raw as tls.TLSSocket;
      const connected = () => {
        atProxy = true;
        reached(socket);
        meter(socket);
        clearTimeout(timer);
        if (settled) return;
        timer = setTimeout(() => {
          req.destroy();
          finish(new ProxyAnswerError(`connect ETIMEDOUT ${target} (at the proxy)`, 'ETIMEDOUT'));
        }, REACH_SITE_MS);
      };
      socket.once('secureConnect', connected);
    });
    req.once('connect', (res, socket, head) => {
      if (settled) {
        // Given up on meanwhile: nobody would ever close it
        socket.destroy();
        return;
      }
      if (res.statusCode === 200) {
        if (head.length) socket.unshift(head);
        finish(null, socket);
        return;
      }
      socket.destroy();
      if (res.statusCode === 407) {
        finish(notReached(PASSWORD_REFUSED));
        return;
      }
      finish(answerError(target, res.statusCode ?? 0, headerText(res.headers['x-squid-error'])));
    });
    // An answer that isn't to a CONNECT: not the proxy we expect
    req.once('response', (res) => {
      res.resume();
      req.destroy();
      finish(notReached(`${proxy.host}:${proxy.port} didn't answer as a proxy`));
    });
    req.once('error', (err: NodeJS.ErrnoException) => {
      const why = err.code ? `${err.message} (${err.code})` : err.message;
      finish(
        atProxy
          ? new ProxyAnswerError(
              `the proxy closed the connection to ${target}: ${why}`,
              'ECONNRESET'
            )
          : notReached(why)
      );
    });
    req.end();
  });
}

const siteTls = buildConnector({ timeout: SITE_TLS_MS });

/** https: sites. One connection per site is kept a few seconds for its next request. */
const tunnels = (): Agent =>
  new Agent({
    keepAliveTimeout: 8_000,
    connect: (options: buildConnector.Options, callback: buildConnector.Callback) => {
      openTunnel(options.hostname, Number(options.port) || 443)
        .then((socket) => siteTls({ ...options, httpSocket: socket as net.Socket }, callback))
        .catch((err: Error) => callback(err, null));
    },
  });
let tunnelled = tunnels();

/**
 * `handler`, with the proxy's 407 told for what it is: `fetch` would turn it
 * into a failure that says nothing.
 */
const tellRefusal = (handler: Dispatcher.DispatchHandler): Dispatcher.DispatchHandler => ({
  onRequestStart: (...args) => handler.onRequestStart?.(...args),
  onRequestUpgrade: (...args) => handler.onRequestUpgrade?.(...args),
  onResponseStart: (controller, status, ...rest) => {
    if (status === 407) controller.abort(notReached(PASSWORD_REFUSED));
    else handler.onResponseStart?.(controller, status, ...rest);
  },
  onResponseData: (...args) => handler.onResponseData?.(...args),
  onResponseEnd: (...args) => handler.onResponseEnd?.(...args),
  onResponseError: (...args) => handler.onResponseError?.(...args),
});

let plainFor: { key: string; dispatcher: Dispatcher } | null = null;

/** http: sites, asked of the proxy with the full address and our password for it. */
function plainThroughProxy(proxy: EgressProxy): Dispatcher {
  const key = `${proxy.host}:${proxy.port}\n${proxy.auth}\n${proxy.cert}`;
  if (plainFor?.key === key) return plainFor.dispatcher;
  const origin = `https://${proxy.host}:${proxy.port}`;
  const toProxy = buildConnector({ ca: proxy.cert, timeout: REACH_PROXY_MS });
  const pool = new Pool(origin, {
    connections: 8,
    keepAliveTimeout: 8_000,
    connect: (options, callback) =>
      // undici takes the server's name from the Host header, which is the site's
      toProxy({ ...options, servername: PROXY_NAME }, (...result) => {
        const socket = result[1];
        if (socket) {
          reached(socket as tls.TLSSocket);
          meter(socket as tls.TLSSocket);
        }
        callback(...result);
      }),
  });
  const dispatcher = pool.compose((dispatch) => (opts, handler) => {
    const site = String(opts.origin);
    const headers: Record<string, string> = {};
    for (const [name, value] of headerPairs(opts.headers)) headers[name] = value;
    headers.host = new URL(site).host;
    headers['proxy-authorization'] = proxy.auth;
    return dispatch(
      { ...opts, origin, path: `${site}${opts.path}`, headers },
      tellRefusal(handler)
    );
  });
  plainFor = { key, dispatcher };
  return dispatcher;
}

function headerPairs(headers: Dispatcher.DispatchOptions['headers']): Array<[string, string]> {
  if (!headers) return [];
  if (Array.isArray(headers)) {
    const out: Array<[string, string]> = [];
    for (let i = 0; i + 1 < headers.length; i += 2) {
      out.push([String(headers[i]).toLowerCase(), String(headers[i + 1])]);
    }
    return out;
  }
  const entries =
    Symbol.iterator in headers
      ? [...(headers as Iterable<[string, string | string[] | undefined]>)]
      : Object.entries(headers);
  return entries
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => [name.toLowerCase(), headerText(value as string | string[])]);
}

/** Why a plain request through the proxy failed before it got its answer, seen from the proxy. */
function plainFailure(err: unknown): unknown {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth++) {
    const { code, message, cause } = cur as { code?: string; message?: string; cause?: unknown };
    // The pool only ever connects to the proxy: a connection that fails is the proxy's
    if (
      code &&
      /^(ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|ERR_TLS|.*CERT|.*SIGN)/.test(
        code
      )
    ) {
      return notReached(`${message ?? 'no connection'} (${code})`);
    }
    cur = cause;
  }
  return err;
}

/**
 * `fetch` for the crawler: through the proxy, or not at all. The same promise
 * and answers as `fetch`; a request the proxy couldn't make rejects as a
 * failed fetch does, with a ProxyDownError or a ProxyAnswerError as its cause.
 */
export async function egressFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
  const state = egressState();
  if (state.mode === 'direct') return fetch(url, init);
  if (state.mode === 'closed') {
    throw new TypeError('fetch failed', { cause: new ProxyDownError(state.why) });
  }
  const address = typeof url === 'string' ? new URL(url) : url;
  if (address.protocol === 'https:') {
    return (await undiciFetch(address, {
      ...(init as object),
      dispatcher: tunnelled,
    })) as unknown as Response;
  }
  let res: Response;
  try {
    res = (await undiciFetch(address, {
      ...(init as object),
      dispatcher: plainThroughProxy(state.proxy),
    })) as unknown as Response;
  } catch (err) {
    const why = plainFailure(err);
    throw why === err ? err : new TypeError('fetch failed', { cause: why });
  }
  // The proxy's own error pages, never the site's
  const squidError = res.headers.get('x-squid-error');
  if (squidError && res.status >= 400) {
    await res.body?.cancel().catch(() => {});
    throw new TypeError('fetch failed', {
      cause: answerError(address.host, res.status, squidError),
    });
  }
  health.failures = 0;
  health.lastOkAt = Date.now();
  return res;
}

/** Node's own `https.request`, through the proxy: for libraries that take an agent. */
class EgressAgent extends https.Agent {
  // Node lets an agent hand its connection over later, by the callback
  createConnection(
    options: https.RequestOptions & tls.ConnectionOptions,
    callback?: (err: Error | null, stream: Duplex) => void
  ): undefined {
    const host = options.host ?? 'localhost';
    openTunnel(host, Number(options.port) || 443)
      .then((socket) =>
        tls.connect({
          ...options,
          socket: socket as net.Socket,
          servername: options.servername || (net.isIP(host) ? undefined : host),
        } as tls.ConnectionOptions)
      )
      .then((secure) => callback?.(null, secure))
      .catch((err: Error) => callback?.(err, null as unknown as Duplex));
    return undefined;
  }
}

let agent: https.Agent | null = null;

/** The agent for Node's `https.request` through the proxy. */
export function egressAgent(): https.Agent {
  agent ??= new EgressAgent({ keepAlive: false }) as https.Agent;
  return agent;
}

/**
 * For services this process may only reach through the proxy. The ingest
 * worker's network rule allows the proxy, Google and our own servers and
 * nothing else (infra/k8s/security/network-policies/ingest-worker-policy.yaml),
 * so its file storage (R2), images (Cloudinary) and IndexNow pings go this way
 * too: a bug there can't crawl directly either. Elsewhere: undefined, straight out.
 */
export function outsideAgent(): https.Agent | undefined {
  return process.env.EGRESS_THROUGH_PROXY === 'true' ? egressAgent() : undefined;
}

/** `fetch` for those services: through the proxy in the ingest worker, plain elsewhere. */
export function outsideFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
  return process.env.EGRESS_THROUGH_PROXY === 'true' ? egressFetch(url, init) : fetch(url, init);
}

/** Tests: forget what was learned of the proxy, and drop the connections kept. */
export function resetEgressForTests(): void {
  void tunnelled.destroy();
  void plainFor?.dispatcher.destroy();
  tunnelled = tunnels();
  known = null;
  plainFor = null;
  Object.assign(health, {
    failures: 0,
    checkFailures: 0,
    lastOkAt: null,
    lastFailure: null,
    lastFailureAt: null,
    certExpiresAt: null,
  });
  traffic.read = 0;
  traffic.written = 0;
}
