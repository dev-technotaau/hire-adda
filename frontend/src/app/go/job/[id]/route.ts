import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  BACKEND_URL,
  BFF_SECRET,
  COOKIE_NAMES,
  accessTokenCookieOptions,
  refreshTokenCookieOptions,
  sessionCookieOptions,
} from '@/app/api/auth/_lib/config';
import { attemptServerRefresh } from '@/app/api/auth/_lib/refresh';
import { APPLY_LEAD_COOKIE } from '@/lib/apply-lead';
import { ROUTES } from '@/constants/routes';

/**
 * /go/job/{id}: "Apply" on an external job (external-jobs-free-routes-scope.md §3.9)
 *
 * The backend logs the click and decides: on to the employer's apply link,
 * or one of our pages when the job has closed, is being checked, needs a
 * sign-in, or can't be sent on. The employer's link never appears in our
 * pages. Link previews and prefetches are never sent on (aggregator links
 * are paid per click). Disallowed in robots.txt, and never cached.
 *
 * A guest's apply-form details (lib/apply-lead.ts) arrive in a short-lived
 * cookie and go on to the backend in the `x-apply-lead` header, to be kept
 * with the click; the cookie is cleared once the guest is sent on.
 */
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SURFACE = /^[a-z_]{1,40}$/;

type Decision =
  | { action: 'redirect'; url: string }
  | { action: 'closed' | 'paused' | 'login' | 'job_page'; job: { id: string } }
  | { action: 'prefetch' }
  | { action: 'not_found' };

/** Expired, or about to be: refresh before asking (the backend treats it as a guest otherwise). */
function expiringSoon(token: string): boolean {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as {
      exp?: number;
    };
    return typeof payload.exp === 'number' && payload.exp * 1000 < Date.now() + 10_000;
  } catch {
    return true;
  }
}

function finish(res: NextResponse): NextResponse {
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return res;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return finish(NextResponse.redirect(new URL('/jobs', request.url), 302));
  const rawSurface = request.nextUrl.searchParams.get('surface') ?? 'other';
  const surface = SURFACE.test(rawSurface) ? rawSurface : 'other';
  const confirm = request.nextUrl.searchParams.get('confirm') === '1';
  const statusPage = (outcome: string) => {
    const url = new URL(`/go/job/${id}/status`, request.url);
    url.searchParams.set('outcome', outcome);
    url.searchParams.set('surface', surface);
    return finish(NextResponse.redirect(url, 302));
  };

  // A signed-in candidate's click counts as theirs ("applied elsewhere"):
  // refresh an expired access token first, as the API proxy would.
  const cookieStore = await cookies();
  let accessToken = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value ?? null;
  let refreshed: Awaited<ReturnType<typeof attemptServerRefresh>> = null;
  if (
    (!accessToken || expiringSoon(accessToken)) &&
    cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value
  ) {
    refreshed = await attemptServerRefresh();
    if (refreshed) accessToken = refreshed.accessToken;
  }

  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (BFF_SECRET) headers.set('x-bff-secret', BFF_SECRET);
  const forwarded = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip');
  if (forwarded) headers.set('x-forwarded-for', forwarded);
  for (const name of ['user-agent', 'sec-purpose', 'purpose', 'x-purpose']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // A guest's apply form: base64url JSON, checked again by the backend
  const lead = cookieStore.get(APPLY_LEAD_COOKIE)?.value;
  if (!accessToken && lead && /^[A-Za-z0-9_-]{10,2000}$/.test(lead)) {
    headers.set('x-apply-lead', lead);
  }

  let decision: Decision;
  try {
    const qs = new URLSearchParams({ surface });
    if (confirm) qs.set('confirm', '1');
    const res = await fetch(`${BACKEND_URL}/external-jobs/go/${id}?${qs.toString()}`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 429) return statusPage('busy');
    if (!res.ok) return statusPage(res.status === 404 ? 'not_found' : 'unavailable');
    decision = ((await res.json()) as { data: Decision }).data;
  } catch {
    return statusPage('unavailable');
  }

  let response: NextResponse;
  switch (decision.action) {
    case 'redirect':
      response = NextResponse.redirect(decision.url, 302);
      // Kept with this click; the next apply asks again
      if (lead) response.cookies.set(APPLY_LEAD_COOKIE, '', { path: '/go', maxAge: 0 });
      break;
    case 'prefetch':
      response = new NextResponse(null, { status: 204 });
      break;
    case 'login': {
      // Applying is a candidate's: their own sign-in, not the chooser (5 Dec 2026)
      const login = new URL(ROUTES.AUTH.LOGIN_CANDIDATE, request.url);
      login.searchParams.set('redirect', `/go/job/${id}?surface=${surface}`);
      response = NextResponse.redirect(login, 302);
      break;
    }
    case 'closed':
      return withCookies(statusPage('closed'), refreshed, cookieStore);
    case 'paused':
      return withCookies(statusPage('paused'), refreshed, cookieStore);
    case 'job_page':
      return withCookies(statusPage('unavailable'), refreshed, cookieStore);
    default:
      return withCookies(statusPage('not_found'), refreshed, cookieStore);
  }
  return withCookies(finish(response), refreshed, cookieStore);
}

/** Persist tokens a refresh just rotated (the old refresh token is revoked). */
function withCookies(
  response: NextResponse,
  tokens: { accessToken: string; refreshToken: string } | null,
  cookieStore: Awaited<ReturnType<typeof cookies>>,
): NextResponse {
  if (!tokens) return response;
  const rememberMe = cookieStore.get(COOKIE_NAMES.REMEMBER_ME)?.value === '1';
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
  return response;
}
