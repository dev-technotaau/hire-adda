import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { BACKEND_URL, BFF_SECRET, COOKIE_NAMES } from '../../auth/_lib/config';
import {
  accessTokenCookieOptions,
  refreshTokenCookieOptions,
  sessionCookieOptions,
} from '../../auth/_lib/config';
import { attemptServerRefresh } from '../../auth/_lib/refresh';
import { TRACKING_HEADER, trackingHeaderValue } from '../../auth/_lib/tracking-header';
import { visitorIpOf } from '../../auth/_lib/visitor-ip';

/**
 * Generic API proxy: /api/proxy/[...path]
 * Forwards all requests to the backend with the access token from httpOnly cookies.
 * Handles 401 with silent refresh + retry.
 */

/**
 * Statuses whose response must have no body (204 No Content, 304 Not
 * Modified…). The Response constructor throws on any body there, even an
 * empty one, so passing the backend's empty 204 body through turned every
 * successful 204 into a 500: archiving a coupon or plan, deleting a billing
 * address or payment method, cancelling a downgrade, curated-list edits.
 */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

/**
 * The backend response's body to pass on: none for a null-body status. A file
 * (it has a Content-Disposition) is streamed through, so a large one, a ZIP
 * of CVs for instance, is never held whole in this process.
 */
async function passThroughBody(res: Response): Promise<ArrayBuffer | ReadableStream | null> {
  if (NULL_BODY_STATUSES.has(res.status)) return null;
  if (res.headers.get('content-disposition') && res.body) return res.body;
  return res.arrayBuffer();
}

/** What an answer that is not a file may load or run, if a browser ever opens it: nothing */
const NOTHING_LOADS = "default-src 'none'; frame-ancestors 'none'";

/**
 * The backend response's headers that are safe to pass on: its type, request
 * id, retry hint and caching; a download's own file name and the byte-range
 * answer of a media request (without accept-ranges/content-range a browser
 * cannot tell a 206 is a slice of something larger, and refuses to seek).
 * The policy is set here (proxy.ts sets none on these paths): a file keeps
 * its own (the API sends private files from this origin with a sandbox,
 * backend/src/utils/send-document.ts), and anything else lets nothing load.
 */
function passThroughHeaders(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of [
    'content-type',
    'x-request-id',
    'retry-after',
    'cache-control',
    'content-disposition',
    'accept-ranges',
    'content-range',
  ]) {
    const value = res.headers.get(name);
    if (value) out[name] = value;
  }
  const filePolicy = out['content-disposition'] ? res.headers.get('content-security-policy') : null;
  out['content-security-policy'] = filePolicy || NOTHING_LOADS;
  return out;
}

/**
 * Whether `target`, once the URL parser has resolved its dot segments, still
 * points inside `root` (same origin, and the root's path or below it).
 */
function resolvesUnder(target: string, root: string): boolean {
  try {
    const resolved = new URL(target);
    const base = new URL(root);
    if (resolved.origin !== base.origin) return false;
    const prefix = base.pathname.replace(/\/+$/, '');
    return resolved.pathname === prefix || resolved.pathname.startsWith(`${prefix}/`);
  } catch {
    return false;
  }
}

async function proxyRequest(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const backendPath = `/${path.join('/')}`;
  const searchParams = request.nextUrl.searchParams.toString();
  // Health endpoints live at root, not under /api/v1
  const isHealth = backendPath.startsWith('/health');
  const baseUrl = isHealth ? BACKEND_URL.replace(/\/api\/v\d+$/, '') : BACKEND_URL;
  const url = `${baseUrl}${backendPath}${searchParams ? `?${searchParams}` : ''}`;
  // No traversal. Segments are joined verbatim, so `..` could walk out of the
  // root this request is for (`/health/../metrics` reaches the backend root).
  // Checked on the URL as fetch will read it: the parser resolves `.` and `..`
  // in every spelling (`%2e%2e` too), while a segment that merely contains two
  // dots (a moderation keyword such as "wait..what") resolves to itself and
  // passes. A bare `.` or `..` segment has no legitimate use and is refused
  // outright. (Hardening from the WhatsApp Cloud Module.)
  if (
    path.some((seg) => seg === '.' || seg === '..') ||
    !resolvesUnder(url, isHealth ? `${baseUrl}/health` : baseUrl)
  ) {
    return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
  }

  const cookieStore = await cookies();
  const accessToken = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;
  const rememberMe = cookieStore.get(COOKIE_NAMES.REMEMBER_ME)?.value === '1';

  // Build headers. Only the headers below are passed on — and never
  // `x-bff-caller`: with the secret it marks a server-side render (no guest
  // cap, lib/server-api.ts), which a browser must not be able to claim.
  const headers = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (BFF_SECRET) headers.set('x-bff-secret', BFF_SECRET);

  // Forward client headers
  const forwarded = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip');
  if (forwarded) headers.set('x-forwarded-for', forwarded);
  // The in-cluster nginx's rate limit is per visitor by this (visitor-ip.ts)
  const visitor = visitorIpOf(request.headers);
  if (visitor) headers.set('x-real-ip', visitor);
  const ua = request.headers.get('user-agent');
  if (ua) headers.set('user-agent', ua);
  const fingerprint = request.headers.get('x-device-fingerprint');
  if (fingerprint) headers.set('x-device-fingerprint', fingerprint);
  // Where the visitor is (Cloudflare's visitor-location headers), for the
  // audit trail's country and city (backend audit/context.ts).
  for (const name of ['cf-ipcountry', 'cf-ipcity']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  // App-specific custom headers the backend's middleware reads.
  // Without explicit forwarding the proxy silently drops them and the
  // backend rejects with "Missing/invalid X" errors that look like
  // client-side bugs:
  //   - Idempotency-Key — required by /billing/orders + /billing/quotes
  //     (backend `requireIdempotencyKey()` middleware → 400 IDEMPOTENCY_KEY_REQUIRED)
  //   - cf-turnstile-response — Turnstile CAPTCHA token used by
  //     /billing/quotes etc. (backend `verifyTurnstile` middleware)
  //   - x-csrf-token — backend CSRF middleware (currently bypassed
  //     for proxy calls via x-bff-secret, but forwarded for
  //     defence-in-depth if the bypass is ever scoped down)
  const idempotencyKey = request.headers.get('idempotency-key');
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
  const turnstile = request.headers.get('cf-turnstile-response');
  if (turnstile) headers.set('cf-turnstile-response', turnstile);
  const csrfToken = request.headers.get('x-csrf-token');
  if (csrfToken) headers.set('x-csrf-token', csrfToken);
  // Conversion tracking: the visit's consent, ids and source, built from the
  // browser's cookies, so a conversion the backend records (a job posted, a
  // payment, an application) carries them (backend/src/tracking)
  const tracking = trackingHeaderValue(request);
  if (tracking) headers.set(TRACKING_HEADER, tracking);
  // Range: the WhatsApp media proxy answers 206 partials so <video>/<audio> can
  // seek. Dropped here, the backend never sees the range, always replies 200,
  // and every scrubber drag became a fresh download of the whole file.
  const range = request.headers.get('range');
  if (range) headers.set('range', range);

  // Get request body
  let body: BodyInit | undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    body = await request.arrayBuffer();
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: request.method,
      headers,
      body,
      cache: 'no-store',
    });
  } catch {
    // Network error (ECONNREFUSED/ECONNRESET during pod restart) — retry once after delay
    await new Promise((resolve) => setTimeout(resolve, 1500));
    res = await fetch(url, {
      method: request.method,
      headers,
      body,
      cache: 'no-store',
    });
  }

  // On 401, attempt silent refresh then retry once. Note we do NOT gate on the
  // access token being present: after the 7-day access-cookie window lapses the
  // browser still holds a valid 30-day refresh cookie, and `attemptServerRefresh`
  // is a no-op (returns null) when there is no refresh token — so this is safe
  // for genuinely-anonymous calls while recovering sessions whose access cookie
  // has expired.
  if (res.status === 401) {
    const tokens = await attemptServerRefresh();
    if (tokens) {
      headers.set('Authorization', `Bearer ${tokens.accessToken}`);
      res = await fetch(url, {
        method: request.method,
        headers,
        body,
        cache: 'no-store',
      });

      // Always persist refreshed tokens in cookies, even if the retry failed.
      // The old refresh token was already revoked during rotation — if we don't
      // set the new cookies here, the browser keeps the revoked token and the
      // user is permanently locked out on the next request.
      const responseBody = await passThroughBody(res);
      const response = new NextResponse(responseBody, {
        status: res.status,
        // The same headers as any other answer (a download keeps its name)
        headers: { 'content-type': 'application/json', ...passThroughHeaders(res) },
      });

      response.cookies.set(
        COOKIE_NAMES.ACCESS_TOKEN,
        tokens.accessToken,
        accessTokenCookieOptions(rememberMe),
      );
      response.cookies.set(
        COOKIE_NAMES.REFRESH_TOKEN,
        tokens.refreshToken,
        refreshTokenCookieOptions(rememberMe),
      );
      response.cookies.set(COOKIE_NAMES.AUTH_SESSION, '1', sessionCookieOptions(rememberMe));
      // Re-arm the remember-me flag too (login sets it once; without this it
      // counts down from login and, on expiry, downgrades every auth cookie to
      // a session cookie → logout on the next browser close despite an active,
      // daily-used session). Slide it in lockstep with the tokens.
      response.cookies.set(
        COOKIE_NAMES.REMEMBER_ME,
        rememberMe ? '1' : '0',
        sessionCookieOptions(rememberMe),
      );

      return response;
    }

    // Refresh failed — DO NOT clear cookies here.
    // In serverless (Vercel), concurrent requests may race: one instance refreshes
    // successfully (setting new cookies) while another fails (token revoked by first).
    // If the failing instance clears cookies, it overwrites the successful one's
    // Set-Cookie headers, causing an unwanted logout.
    // Stale cookies are harmless: the middleware now allows login-page access with
    // expired tokens, and the client-side 401 handler triggers explicit logout.
  }

  // Stream the backend response through, with its safe headers
  const responseBody = await passThroughBody(res);
  return new NextResponse(responseBody, {
    status: res.status,
    headers: passThroughHeaders(res),
  });
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
