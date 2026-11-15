import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, getTokensFromCookies, setAuthCookies } from '../_lib/proxy-helpers';
import { attemptServerRefresh } from '../_lib/refresh';

/**
 * GET /api/auth/socket-token — the credential for Socket.IO's handshake.
 *
 * It used to return the access cookie's own value, the full API bearer token,
 * to page JavaScript, which made the cookie's httpOnly flag decorative. Now it
 * trades the cookie, here on the server, for a two-minute ticket that opens a
 * socket and nothing else (backend utils/socket-ticket.ts); use-socket fetches
 * a fresh one when a reconnect needs it. (From the WhatsApp Cloud Module.)
 *
 * An access cookie that has expired is refreshed first, as the API proxy does,
 * and the new cookies go back with the answer: otherwise a tab left open past
 * the token's life would read as signed out and its socket would stop for good.
 */

/** The ticket for this access token: the answer, or the status to give up with. */
async function ticketFor(
  accessToken: string,
  request: NextRequest,
): Promise<{ ticket: string; expiresInSeconds: number } | { status: number }> {
  let res: Response;
  try {
    res = await backendFetch('/auth/socket-ticket', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      request,
    });
  } catch {
    return { status: 502 };
  }
  if (!res.ok) return { status: res.status === 401 || res.status === 403 ? res.status : 502 };
  const body = (await res.json().catch(() => null)) as {
    data?: { ticket?: string; expiresInSeconds?: number };
  } | null;
  const ticket = body?.data?.ticket;
  if (!ticket) return { status: 502 };
  return { ticket, expiresInSeconds: body?.data?.expiresInSeconds ?? 120 };
}

export async function GET(request: NextRequest) {
  try {
    const { accessToken, rememberMe } = await getTokensFromCookies();
    let refreshed: Awaited<ReturnType<typeof attemptServerRefresh>> = null;

    let result = accessToken ? await ticketFor(accessToken, request) : { status: 401 };
    // An expired or missing access cookie: refresh once and ask again
    if ('status' in result && result.status === 401) {
      refreshed = await attemptServerRefresh();
      if (refreshed) result = await ticketFor(refreshed.accessToken, request);
    }

    const response =
      'ticket' in result
        ? NextResponse.json(
            { socketToken: result.ticket, expiresInSeconds: result.expiresInSeconds },
            // A credential: never cached
            { headers: { 'Cache-Control': 'no-store' } },
          )
        : NextResponse.json(
            {
              status: 'error',
              message: result.status === 401 ? 'Not authenticated' : 'Could not open a session',
            },
            { status: result.status, headers: { 'Cache-Control': 'no-store' } },
          );
    // The refresh rotated the tokens: the browser must keep the new ones (the
    // old refresh token is already revoked), whatever the ticket call answered
    if (refreshed) {
      setAuthCookies(response, refreshed.accessToken, refreshed.refreshToken, rememberMe);
    }
    return response;
  } catch {
    return NextResponse.json(
      { status: 'error', message: 'Internal server error' },
      { status: 500 },
    );
  }
}
