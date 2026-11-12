'use client';

/**
 * Meta Pixel, with marketing consent. Its own page-change tracking is off
 * (`fbq.disablePushState`): lib/analytics/track.ts sends one PageView per
 * page, and none on the staff consoles or pages whose address carries a
 * token. Conversions carry an event id the API's Conversions API copy
 * shares, so Meta counts each once (backend tracking/meta-capi.ts).
 */

import Script from 'next/script';
import { useTagAllowed } from './use-tag-allowed';

const FB_PIXEL_ID = process.env.NEXT_PUBLIC_FB_PIXEL_ID;

export default function FacebookPixel({ nonce }: { nonce?: string }) {
  // Consent, not a staff console or token page, and not switched off by staff
  const allowed = useTagAllowed('meta', 'marketing');
  if (!FB_PIXEL_ID || !allowed) return null;

  return (
    <>
      <Script id="facebook-pixel" strategy="afterInteractive" nonce={nonce}>
        {`
                    !function(f,b,e,v,n,t,s)
                    {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
                    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
                    n.queue=[];t=b.createElement(e);t.async=!0;
                    t.src=v;s=b.getElementsByTagName(e)[0];
                    s.parentNode.insertBefore(t,s)}(window, document,'script',
                    'https://connect.facebook.net/en_US/fbevents.js');
                    fbq.disablePushState = true;
                    fbq('init', '${FB_PIXEL_ID}');
                    fbq('track', 'PageView');
                    window.__haFbFirstPath = window.location.pathname;
                `}
      </Script>
      <noscript>
        <img
          height="1"
          width="1"
          style={{ display: 'none' }}
          src={`https://www.facebook.com/tr?id=${FB_PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  );
}
