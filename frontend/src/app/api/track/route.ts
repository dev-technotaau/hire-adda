/**
 * BFF route for `/api/track`: Hire Adda's own conversion tracking
 * (lib/analytics/first-party.ts; backend/src/tracking).
 *
 * POST: a page's batch of funnel steps, form events, clicks and conversions,
 * and its page views and heatmap clicks (lib/analytics/page-tracker.ts),
 * sent with navigator.sendBeacon. Passed to the backend with the visitor's
 * auth cookies (a signed-in person's events are theirs), user agent (robots
 * aren't counted) and tracking header (consent, ids, source). Always 202,
 * whatever happened upstream: a beacon never reads its answer.
 *
 * GET: what the browser's tags need from the tag settings (Google Ads
 * conversion labels, LinkedIn and X conversion ids, which tags are switched
 * off). The same for everyone, so kept here for a minute.
 */
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { authenticatedBackendFetch, backendFetch } from '@/app/api/auth/_lib/proxy-helpers';

/**
 * Thirty events of a few hundred bytes each, ten page views and sixty heatmap
 * clicks (visitor analytics, 16 Nov 2026); anything bigger isn't ours
 */
const MAX_BODY_BYTES = 64 * 1024;
const CONFIG_TTL_MS = 60_000;

// The same for every visitor (module state is shared across users: nothing personal here)
let config: { at: number; body: unknown } | null = null;

export async function POST(request: NextRequest) {
  try {
    const bodyText = await request.text();
    if (bodyText && bodyText.length <= MAX_BODY_BYTES) {
      await authenticatedBackendFetch('/public/track', {
        method: 'POST',
        request,
        body: bodyText,
      });
    }
  } catch (err) {
    console.error('[BFF] track failed', err);
  }
  return new NextResponse(null, { status: 202 });
}

export async function GET(request: NextRequest) {
  if (config && Date.now() - config.at < CONFIG_TTL_MS) {
    return NextResponse.json(config.body, { headers: { 'Cache-Control': 'private, max-age=60' } });
  }
  try {
    const res = await backendFetch('/public/tracking-config', { method: 'GET', request });
    if (res.ok) {
      const json = (await res.json()) as { data?: unknown };
      config = { at: Date.now(), body: json.data ?? null };
      return NextResponse.json(config.body, {
        headers: { 'Cache-Control': 'private, max-age=60' },
      });
    }
  } catch (err) {
    console.error('[BFF] tracking config failed', err);
  }
  // The backend is away: the tags work with what they have
  return NextResponse.json(config?.body ?? null, { headers: { 'Cache-Control': 'no-store' } });
}
