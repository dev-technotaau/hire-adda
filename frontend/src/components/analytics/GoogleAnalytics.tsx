'use client';

/**
 * Google's tag (gtag.js): GA4 with analytics consent, and Google Ads with
 * marketing consent (the account and conversion labels staff set at
 * /super-admin/conversions → Tags & settings; the conversions themselves go
 * from lib/analytics/track.ts).
 *
 * Website call conversions: with a call conversion set, Google's tag shows a
 * Google forwarding number in place of that number on the page, and counts
 * the calls it receives.
 *
 * Consent Mode v2: everything starts denied and is updated to the visitor's
 * choice before any tag config, and again whenever the choice changes
 * (lib/analytics/track.ts `consentChanged`).
 *
 * The first page view's address is the safe one (no tokens, emails or phone
 * numbers; lib/analytics/attribution.ts `safeLocation`), and keeps the
 * campaign the visitor arrived from when consent came after they moved on.
 * Later page views go from the facade (`pageView`).
 */

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useConsent } from '@/lib/analytics/consent';
import { isNoTrackPath } from '@/lib/analytics/no-track-path';
import { useTrackingConfig } from '@/lib/analytics/tracking-config';
import { landingLocationForGa, safeLocation } from '@/lib/analytics/attribution';
import { googleConsentState } from '@/lib/analytics/track';

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;
const DENIED_BY_DEFAULT = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  functionality_storage: 'granted',
  security_storage: 'granted',
  wait_for_update: 500,
};

export default function GoogleAnalytics({ nonce }: { nonce?: string }) {
  const consent = useConsent();
  const pathname = usePathname();
  const config = useTrackingConfig();

  if (config === undefined || isNoTrackPath(pathname)) return null;
  const gaOn = Boolean(GA_ID) && consent.analytics && !config?.disabledTags.includes('ga4');
  const ads = consent.marketing ? (config?.googleAds ?? null) : null;
  if (!gaOn && !ads) return null;

  const loaderId = gaOn ? (GA_ID as string) : (ads as { id: string }).id;
  const firstLocation =
    typeof window !== 'undefined' ? (landingLocationForGa() ?? safeLocation()) : '';

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${loaderId}`}
        strategy="afterInteractive"
        nonce={nonce}
      />
      <Script id="google-analytics" strategy="afterInteractive" nonce={nonce}>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          window.gtag = window.gtag || gtag;
          if (!window.__haConsentDefault) {
            window.__haConsentDefault = true;
            gtag('consent', 'default', ${JSON.stringify(DENIED_BY_DEFAULT)});
          }
          gtag('consent', 'update', ${JSON.stringify(googleConsentState(consent))});
          gtag('js', new Date());
          ${
            gaOn
              ? `var haGaConfig = ${JSON.stringify(firstLocation ? { page_location: firstLocation } : {})};
          // Debug mode (?ha_debug=1, lib/analytics/track.ts): GA4's DebugView shows this tab
          try {
            if (/[?&]ha_debug=1/.test(location.search) || sessionStorage.getItem('ha_track_debug') === '1') {
              haGaConfig.debug_mode = true;
            }
          } catch (e) {}
          gtag('config', '${GA_ID}', haGaConfig);
          window.__haGaFirstPath = window.location.pathname;`
              : ''
          }
          ${ads ? `gtag('config', '${ads.id}', ${JSON.stringify(ads.enhanced ? { allow_enhanced_conversions: true } : {})});` : ''}
          ${
            ads?.call
              ? `gtag('config', ${JSON.stringify(`${ads.id}/${ads.call.label}`)}, ${JSON.stringify({ phone_conversion_number: ads.call.phoneNumber })});`
              : ''
          }
        `}
      </Script>
    </>
  );
}
