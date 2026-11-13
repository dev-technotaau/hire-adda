'use client';

/**
 * Cloudflare Web Analytics — privacy-friendly, zero-cookie page-view tracking.
 *
 * Previously we relied on the automatic edge-injected beacon (enabled in
 * the Cloudflare dashboard) but the user noticed it wasn't appearing in
 * Wappalyzer / Network panel. The auto-beacon only injects when Cloudflare
 * is proxying the request AND the "Automatic Setup" toggle is on; if the
 * site is behind a non-Cloudflare layer (e.g. canary deploys, A/B routing)
 * the beacon never lands. Embedding the manual beacon explicitly here
 * guarantees it ships on every response.
 *
 *   - Bucket: none (13 Nov 2026; analytics before): it keeps nothing on the
 *     device and identifies nobody, so it counts every visit, chosen or not,
 *     except when the browser sends Do Not Track or Global Privacy Control
 *     (components/analytics/use-tag-allowed.ts)
 *   - Loader: static.cloudflareinsights.com/beacon.min.js
 *   - Beacon: cloudflareinsights.com
 *
 * No cookies, no fingerprinting, no PII — RUM-grade Core Web Vitals +
 * top-pages telemetry only. The Cookie Policy says so ("Measurement Without
 * Cookies").
 */

import Script from 'next/script';
import { useTagAllowed } from './use-tag-allowed';

const CF_BEACON_TOKEN = process.env.NEXT_PUBLIC_CF_BEACON_TOKEN;

export default function CloudflareAnalytics({ nonce }: { nonce?: string }) {
  // No consent needed (cookieless), not a staff console or token page, and not switched off by staff
  const allowed = useTagAllowed('cloudflare', 'none');
  if (!CF_BEACON_TOKEN || !allowed) return null;

  return (
    <Script
      id="cloudflare-analytics"
      strategy="afterInteractive"
      nonce={nonce}
      src="https://static.cloudflareinsights.com/beacon.min.js"
      data-cf-beacon={`{"token": "${CF_BEACON_TOKEN}", "spa": true}`}
      defer
    />
  );
}
