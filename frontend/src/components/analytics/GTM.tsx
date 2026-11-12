'use client';

/**
 * Google Tag Manager, with analytics consent. Consent Mode v2 is set up
 * before the container loads (everything denied, then the visitor's choice),
 * so the container's own Google tags respect it. The events pushed to the
 * dataLayer and what they carry are listed at /super-admin/conversions →
 * Tags & settings; a conversion the API already sends to GA4 carries
 * `ha_counted_by_server: true`, which GA4 tags in the container should skip.
 */

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useConsent } from '@/lib/analytics/consent';
import { isNoTrackPath } from '@/lib/analytics/no-track-path';
import { useTrackingConfig } from '@/lib/analytics/tracking-config';
import { googleConsentState } from '@/lib/analytics/track';

const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;
const DENIED_BY_DEFAULT = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  functionality_storage: 'granted',
  security_storage: 'granted',
  wait_for_update: 500,
};

/** Consent, not a staff console or token page, and not switched off by staff */
function useGtmAllowed() {
  const consent = useConsent();
  const pathname = usePathname();
  const config = useTrackingConfig();
  const allowed =
    Boolean(GTM_ID) &&
    consent.analytics &&
    !isNoTrackPath(pathname) &&
    config !== undefined &&
    !config?.disabledTags.includes('gtm');
  return { allowed, consent };
}

export function GTMHead({ nonce }: { nonce?: string }) {
  const { allowed, consent } = useGtmAllowed();
  if (!allowed) return null;

  return (
    <Script id="gtm-head" strategy="afterInteractive" nonce={nonce}>
      {`
                window.dataLayer = window.dataLayer || [];
                (function(){
                  function gtag(){dataLayer.push(arguments);}
                  if (!window.__haConsentDefault) {
                    window.__haConsentDefault = true;
                    gtag('consent', 'default', ${JSON.stringify(DENIED_BY_DEFAULT)});
                  }
                  gtag('consent', 'update', ${JSON.stringify(googleConsentState(consent))});
                })();
                (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
                new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
                j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
                'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
                })(window,document,'script','dataLayer','${GTM_ID}');
            `}
    </Script>
  );
}

export function GTMBody() {
  const { allowed } = useGtmAllowed();
  if (!allowed) return null;

  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
        height="0"
        width="0"
        style={{ display: 'none', visibility: 'hidden' }}
      />
    </noscript>
  );
}
