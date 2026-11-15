import { randomUUID } from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import {
  BACKEND_URL,
  BFF_SECRET,
  COOKIE_NAMES,
  accessTokenCookieOptions,
  deviceIdCookieOptions,
  refreshTokenCookieOptions,
  sessionCookieOptions,
} from './config';
import { TRACKING_HEADER, trackingHeaderValue } from './tracking-header';
import { visitorIpOf } from './visitor-ip';

// Strict v4-UUID match, as for the guest search session: a malformed value
// is replaced, never forwarded.
const DEVICE_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * This browser's device ID (`ha_device`), minted on the first auth call.
 * Next merges a cookie set here into whatever response the route handler
 * returns, so every BFF auth route carries it without its own code. Null
 * outside a route handler, where cookies can't be written.
 */
async function deviceId(): Promise<string | null> {
  try {
    const store = await cookies();
    const existing = store.get(COOKIE_NAMES.DEVICE_ID)?.value;
    if (existing && DEVICE_ID_REGEX.test(existing)) return existing;
    const minted = randomUUID();
    store.set(COOKIE_NAMES.DEVICE_ID, minted, deviceIdCookieOptions());
    return minted;
  } catch {
    return null;
  }
}

// Hard timeout per attempt — undici's default headersTimeout is 5 min,
// which lets a stale socket hang the BFF route forever. 30 s is well
// above any legitimate backend latency (login peaks ~2 s under load)
// and surfaces failures fast so the retry path can kick in.
const BACKEND_FETCH_TIMEOUT_MS = 30_000;

// Error codes that indicate a transient connection-level fault — most
// commonly a stale keep-alive socket whose other end has gone away
// since the last use. One retry is enough to drop the dead socket and
// open a fresh one against the same nginx upstream.
const RETRYABLE_FETCH_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'UND_ERR_SOCKET',
]);

function isRetryableFetchError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: string; cause?: { code?: string; errors?: unknown[] } };
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  if (e.code && RETRYABLE_FETCH_CODES.has(e.code)) return true;
  if (e.cause?.code && RETRYABLE_FETCH_CODES.has(e.cause.code)) return true;
  // undici surfaces multi-attempt failures as AggregateError under `cause`;
  // any of the inner errors matching is enough to retry.
  if (Array.isArray(e.cause?.errors)) {
    for (const inner of e.cause.errors) {
      const code = (inner as { code?: string })?.code;
      if (code && RETRYABLE_FETCH_CODES.has(code)) return true;
    }
  }
  return false;
}

/**
 * Wrapper around fetch that adds a hard timeout and one retry on
 * connection-level errors. Without this, a stale keep-alive socket in
 * the Node.js dispatcher pool can cause an indefinite hang or surface
 * as a 5xx to the browser after minutes — observed in prod when
 * upstream nginx state shifted under long-lived FE pods.
 */
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(BACKEND_FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt === 0 && isRetryableFetchError(err)) {
        // Small backoff so we don't retry into the same flap immediately.
        await new Promise((resolve) => setTimeout(resolve, 100));
        continue;
      }
      throw err;
    }
  }
  // Unreachable — the loop either returns or throws.
  throw new Error('fetchWithRetry: exhausted attempts');
}

/**
 * Make an authenticated request to the backend, attaching the BFF secret
 * and forwarding relevant client headers.
 */
export async function backendFetch(
  path: string,
  init: RequestInit & { request?: NextRequest } = {},
): Promise<Response> {
  const { request, ...fetchInit } = init;
  const url = `${BACKEND_URL}${path}`;

  const headers = new Headers(fetchInit.headers);
  headers.set('Content-Type', 'application/json');

  // BFF secret bypasses CSRF on the backend
  if (BFF_SECRET) {
    headers.set('x-bff-secret', BFF_SECRET);
  }

  // Forward client info for device tracking / rate limiting
  if (request) {
    const forwarded = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip');
    if (forwarded) headers.set('x-forwarded-for', forwarded);
    // The in-cluster nginx's rate limit is per visitor by this (visitor-ip.ts)
    const visitor = visitorIpOf(request.headers);
    if (visitor) headers.set('x-real-ip', visitor);

    const ua = request.headers.get('user-agent');
    if (ua) headers.set('user-agent', ua);

    // Where the visitor is (Cloudflare), for sign-in entries in the audit trail;
    // the region and rough position too (with Cloudflare's "Add visitor
    // location headers" transform on), for the visitor analytics' map
    // (backend tracking/visits/classify.ts geoOf; never an IP address)
    for (const name of [
      'cf-ipcountry',
      'cf-ipcity',
      'cf-region',
      'cf-iplatitude',
      'cf-iplongitude',
    ]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }

    // Conversion tracking: the visit's consent, ids and source, so a sign-up
    // or sign-in the backend records carries them (backend/src/tracking)
    const tracking = trackingHeaderValue(request);
    if (tracking) headers.set(TRACKING_HEADER, tracking);
  }

  // The backend tells the account owner about sign-ins from new devices. A
  // backend older than this header ignores it, so a frontend that rolls out
  // first is harmless.
  const device = await deviceId();
  if (device) headers.set('x-device-id', device);

  return fetchWithRetry(url, {
    ...fetchInit,
    headers,
    cache: 'no-store',
  });
}

/**
 * Make an authenticated backend request using the access token from cookies.
 * Returns the raw Response.
 */
export async function authenticatedBackendFetch(
  path: string,
  init: RequestInit & { request?: NextRequest } = {},
): Promise<Response> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;

  const { request, ...fetchInit } = init;
  const headers = new Headers(fetchInit.headers);

  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  return backendFetch(path, { ...fetchInit, headers, request });
}

/**
 * Set auth cookies on a NextResponse.
 */
export function setAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string,
  rememberMe = true,
  sessionId?: string,
): NextResponse {
  response.cookies.set(
    COOKIE_NAMES.ACCESS_TOKEN,
    accessToken,
    accessTokenCookieOptions(rememberMe),
  );
  response.cookies.set(
    COOKIE_NAMES.REFRESH_TOKEN,
    refreshToken,
    refreshTokenCookieOptions(rememberMe),
  );
  response.cookies.set(COOKIE_NAMES.AUTH_SESSION, '1', sessionCookieOptions(rememberMe));
  response.cookies.set(
    COOKIE_NAMES.REMEMBER_ME,
    rememberMe ? '1' : '0',
    sessionCookieOptions(rememberMe),
  );
  if (sessionId) {
    response.cookies.set(COOKIE_NAMES.SESSION_ID, sessionId, sessionCookieOptions(rememberMe));
  }
  return response;
}

/**
 * Clear auth cookies on a NextResponse.
 */
export function clearAuthCookies(response: NextResponse): NextResponse {
  response.cookies.delete(COOKIE_NAMES.ACCESS_TOKEN);
  response.cookies.delete(COOKIE_NAMES.REFRESH_TOKEN);
  response.cookies.delete(COOKIE_NAMES.AUTH_SESSION);
  response.cookies.delete(COOKIE_NAMES.REMEMBER_ME);
  response.cookies.delete(COOKIE_NAMES.SESSION_ID);
  return response;
}

/**
 * Read tokens from request cookies.
 */
export async function getTokensFromCookies() {
  const cookieStore = await cookies();
  return {
    accessToken: cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || null,
    refreshToken: cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value || null,
    rememberMe: cookieStore.get(COOKIE_NAMES.REMEMBER_ME)?.value === '1',
  };
}

/**
 * Create a JSON error response.
 */
export function errorResponse(message: string, status: number): NextResponse {
  return NextResponse.json({ status: 'error', message }, { status });
}
