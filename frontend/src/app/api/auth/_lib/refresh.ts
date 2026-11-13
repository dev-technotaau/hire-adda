import { cookies, headers } from 'next/headers';
import { BACKEND_URL, BFF_SECRET, COOKIE_NAMES } from './config';
import { visitorIpOf } from './visitor-ip';

type Tokens = { accessToken: string; refreshToken: string };

/*
 * This module is shared by EVERY user's requests on the server, so nothing it
 * holds may reach a request that didn't present the matching refresh token.
 * Both maps are keyed by the refresh token a refresh was made from. (They
 * used to be single module-wide values: a request with no or another user's
 * cookie was handed whoever refreshed last, and signed in as them.)
 */

/** Refreshes in flight, so concurrent 401 retries from one browser refresh once. */
const inFlight = new Map<string, Promise<Tokens | null>>();

/**
 * Recent results. After a token rotation the old refresh token is revoked;
 * requests from the same browser that arrive slightly later still carry it,
 * so they reuse the tokens it was just traded for instead of failing. Kept
 * only as long as the backend answers a used token the same way (its
 * REFRESH_REUSE_GRACE_SECONDS): after that, a used token coming back means a
 * copied session, which the backend ends.
 */
const recent = new Map<string, { tokens: Tokens; at: number }>();
const CACHE_TTL_MS = 60_000;

/**
 * Attempt a silent token refresh server-side for the caller's own refresh
 * cookie. Returns new tokens on success or null on failure (including when
 * the caller has no refresh cookie).
 */
export async function attemptServerRefresh(): Promise<Tokens | null> {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value;
  if (!refreshToken) return null;

  const cached = recent.get(refreshToken);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.tokens;

  const pending = inFlight.get(refreshToken);
  if (pending) return pending;

  pruneRecent();
  const promise = doRefresh(refreshToken)
    .then((tokens) => {
      if (tokens) recent.set(refreshToken, { tokens, at: Date.now() });
      return tokens;
    })
    .finally(() => {
      inFlight.delete(refreshToken);
    });
  inFlight.set(refreshToken, promise);
  return promise;
}

/** Forget a session's cached refresh (call on logout with its refresh token). */
export function clearRefreshCache(refreshToken?: string | null) {
  if (refreshToken) recent.delete(refreshToken);
}

function pruneRecent() {
  const now = Date.now();
  for (const [key, entry] of recent) {
    if (now - entry.at >= CACHE_TTL_MS) recent.delete(key);
  }
}

async function doRefresh(refreshToken: string): Promise<Tokens | null> {
  try {
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (BFF_SECRET) {
      requestHeaders['x-bff-secret'] = BFF_SECRET;
    }
    // The visitor's address and browser, as the other BFF calls forward them.
    const incoming = await headers();
    const forwarded = incoming.get('x-forwarded-for') || incoming.get('x-real-ip');
    if (forwarded) requestHeaders['x-forwarded-for'] = forwarded;
    // The in-cluster nginx's rate limit is per visitor by this (visitor-ip.ts)
    const visitor = visitorIpOf(incoming);
    if (visitor) requestHeaders['x-real-ip'] = visitor;
    const userAgent = incoming.get('user-agent');
    if (userAgent) requestHeaders['user-agent'] = userAgent;
    for (const name of ['cf-ipcountry', 'cf-ipcity']) {
      const value = incoming.get(name);
      if (value) requestHeaders[name] = value;
    }

    const res = await fetch(`${BACKEND_URL}/auth/refresh-token`, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });

    if (!res.ok) return null;

    const data = await res.json();
    const newAccessToken = data?.data?.accessToken;
    const newRefreshToken = data?.data?.refreshToken;

    if (!newAccessToken || !newRefreshToken) return null;

    return { accessToken: newAccessToken, refreshToken: newRefreshToken };
  } catch {
    return null;
  }
}
