/**
 * BFF route for `/api/search-events`: the search pages' reports for search
 * insights (a page of results shown, a result opened). A guest's existing
 * `ha_search_session` cookie goes to the backend as the `x-guest-session`
 * header; a signed-in user's auth cookies go through
 * `authenticatedBackendFetch`.
 *
 * This route never creates that cookie: the search history owns it
 * (`/api/search-history` mints it), and a second minter racing it could
 * swap a guest's session under their saved searches. A guest without one
 * yet is still counted, just not as a returning person.
 *
 * Sent with navigator.sendBeacon, so it never answers anything the page
 * reads: 202, whatever happened upstream.
 */
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { authenticatedBackendFetch } from '@/app/api/auth/_lib/proxy-helpers';
import { GUEST_SESSION_HEADER, readGuestSession } from '@/app/api/search-history/_lib/session';

const BACKEND_PATH = '/public/search-events';
/** Twenty events of a few hundred bytes each; anything bigger isn't ours */
const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: NextRequest) {
  const sessionId = readGuestSession(request);
  try {
    const bodyText = await request.text();
    if (bodyText && bodyText.length <= MAX_BODY_BYTES) {
      await authenticatedBackendFetch(BACKEND_PATH, {
        method: 'POST',
        request,
        // backendFetch forwards the browser's user agent: robots aren't counted
        headers: sessionId ? { [GUEST_SESSION_HEADER]: sessionId } : {},
        body: bodyText,
      });
    }
  } catch (err) {
    console.error('[BFF] search-events record failed', err);
  }
  return new NextResponse(null, { status: 202 });
}
