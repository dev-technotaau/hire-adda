/**
 * BFF route for `/api/job-shares`: a job link shared, a shared link opened,
 * or a sign-in after one (lib/job-share.ts → backend
 * services/job-share.service.ts). A signed-in person's auth cookies go
 * through `authenticatedBackendFetch`, with the browser's address and user
 * agent (the server tells guests apart by those, never by a cookie).
 *
 * Sent with navigator.sendBeacon, so it never answers anything the page
 * reads: 202, whatever happened upstream.
 */
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { authenticatedBackendFetch } from '@/app/api/auth/_lib/proxy-helpers';

const BACKEND_PATH = '/public/job-shares';
/** One report of a few hundred bytes; anything bigger isn't ours */
const MAX_BODY_BYTES = 4 * 1024;

export async function POST(request: NextRequest) {
  try {
    const bodyText = await request.text();
    if (bodyText && bodyText.length <= MAX_BODY_BYTES) {
      await authenticatedBackendFetch(BACKEND_PATH, {
        method: 'POST',
        request,
        body: bodyText,
      });
    }
  } catch (err) {
    console.error('[BFF] job-shares record failed', err);
  }
  return new NextResponse(null, { status: 202 });
}
