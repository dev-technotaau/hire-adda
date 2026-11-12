'use client';

/**
 * TikTok Pixel — TikTok Ads conversion + audience tracking.
 *
 * Younger candidate audience (~18-26) — high TikTok overlap. Free.
 *
 *   - Bucket: marketing
 *   - Loader: analytics.tiktok.com/i18n/pixel/events.js
 *   - Beacon: analytics.tiktok.com
 */

import Script from 'next/script';
import { useTagAllowed } from './use-tag-allowed';

const TIKTOK_PIXEL_ID = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;

export default function TikTokPixel({ nonce }: { nonce?: string }) {
  // Consent, not a staff console or token page, and not switched off by staff
  const allowed = useTagAllowed('tiktok', 'marketing');
  if (!TIKTOK_PIXEL_ID || !allowed) return null;

  return (
    <Script id="tiktok-pixel" strategy="afterInteractive" nonce={nonce}>
      {`!function (w, d, t) {
        w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
        ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];
        ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
        for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
        ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};
        ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};
        var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};
        ttq.load('${TIKTOK_PIXEL_ID}');
        ttq.page();
      }(window, document, 'ttq');`}
    </Script>
  );
}
