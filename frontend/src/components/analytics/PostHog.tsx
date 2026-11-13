'use client';

/**
 * PostHog — open-source product analytics + session replay + feature flags.
 *
 * Free tier: 1M events/month + 5k recordings. Self-hostable if we ever
 * need to. Complements GA4 (which is great for marketing) with deep
 * product event funnels + cohorts + replays — useful for the recruiter
 * console UX work we're doing right now.
 *
 *   - Bucket: analytics, with cookies, heatmaps and recordings. Without
 *     analytics consent (not chosen yet, or declined) it runs without cookies
 *     instead (13 Nov 2026): bucket none, see COOKIELESS_OPTIONS
 *   - Loader: <host>/static/array.js (host defaults to us.i.posthog.com
 *     but supports EU + self-hosted via NEXT_PUBLIC_POSTHOG_HOST)
 *   - Beacon: same host (`/e/` capture endpoint)
 *
 * We initialise PostHog in `manual` capture mode and let the unified
 * `analytics.track()` facade drive captures — keeps event names
 * consistent with every other provider.
 */

import Script from 'next/script';
import { useAnalyticsTagMode } from './use-tag-allowed';

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com';

/** With analytics consent */
const FULL_OPTIONS = {
  api_host: POSTHOG_HOST,
  person_profiles: 'identified_only',
  capture_pageview: false,
  capture_pageleave: true,
  autocapture: true,
  enable_heatmaps: true,
  // Clicks are kept, never the text clicked on (a name, a number)
  mask_all_text: true,
  session_recording: {
    maskAllInputs: true,
    // Personal data the page shows (lib/analytics/privacy.ts PRIVATE)
    maskTextSelector: '[data-private], [data-private] *',
  },
};

/**
 * Without analytics consent: nothing kept on the device, nobody identified
 * (`identify` does nothing with `person_profiles: 'never'`). PostHog's servers
 * count the visit by a hash of the IP address, browser and host that changes
 * every day: its "cookieless tracking", which must be on in the PostHog
 * project (Settings → Project → Web analytics → Enable cookieless tracking),
 * or these events are dropped. Only the page views and events the site sends
 * (lib/analytics/track.ts): no clicks, heatmaps, recordings or surveys.
 *
 * Someone who allows analytics on this page keeps this instance until the
 * next full page load (PostHog can't switch modes once started); they are
 * still counted, just not identified or recorded until then.
 */
const COOKIELESS_OPTIONS = {
  api_host: POSTHOG_HOST,
  cookieless_mode: 'always',
  person_profiles: 'never',
  capture_pageview: false,
  capture_pageleave: true,
  autocapture: false,
  enable_heatmaps: false,
  disable_session_recording: true,
  disable_surveys: true,
  mask_all_text: true,
};

export default function PostHog({ nonce }: { nonce?: string }) {
  // With analytics consent: cookies and recordings. Without it (not chosen
  // yet, or declined): counted without cookies. Neither on a staff console or
  // token page, when switched off by staff, or with Do Not Track / GPC and no
  // choice.
  const mode = useAnalyticsTagMode('posthog');
  if (!POSTHOG_KEY || !mode) return null;
  const full = mode === 'full';
  const options = full ? FULL_OPTIONS : COOKIELESS_OPTIONS;

  return (
    <Script id="posthog" strategy="afterInteractive" nonce={nonce}>
      {`!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loaded".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
        window.__haPosthogCookieless = ${full ? 'false' : 'true'};
        posthog.init('${POSTHOG_KEY}', ${JSON.stringify(options)});`}
    </Script>
  );
}
