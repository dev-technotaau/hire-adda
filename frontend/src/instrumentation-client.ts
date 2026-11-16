// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from '@sentry/nextjs';
// Before the tracing: zone.js reads its switches as it loads (lib/zone-flags.ts)
import './lib/zone-flags';
import { initBrowserOtel } from './lib/otel-browser';
import { isHeatmapPreview } from './lib/analytics/no-track-path';

// The visitor console's heatmap preview frames the live page (?ha_heatmap=1) only to
// draw clicks over it. That frame is no visit: it sends Sentry nothing (errors, traces,
// replays) and starts no browser tracing. isHeatmapPreview never throws.
const heatmapPreview = isHeatmapPreview();

Sentry.init({
  dsn: 'https://ddac50f607355da437c26072b71f9ab1@o4510877481304064.ingest.us.sentry.io/4510877498277888',

  // Off in the heatmap preview; a disabled client sets up none of the integrations below
  enabled: !heatmapPreview,

  // Integrations — explicitly enable BrowserTracing so Sentry's
  // Performance / Insights tab gets Web Vitals percentiles + slowest
  // transactions out of the box. `enableInp` captures Interaction-to-
  // Next-Paint (the Core Web Vital that replaced FID in March 2024).
  // `enableLongAnimationFrame` emits the new LoAF entries so we can see
  // which animation frames were blocked. `enableHTTPTimings` exposes
  // DNS / TCP / TTFB breakdowns inside Sentry's request spans.
  integrations: [
    Sentry.browserTracingIntegration({
      enableInp: true,
      enableLongAnimationFrame: true,
      enableHTTPTimings: true,
    }),
    Sentry.replayIntegration(),
  ],

  // Sample 10% of traces in production, 100% in development
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1,
  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Define how likely Replay events are sampled.
  // This sets the sample rate to be 10%. You may want this to be 100% while
  // in development and sample at a lower rate in production
  replaysSessionSampleRate: 0.1,

  // Define how likely Replay events are sampled when an error occurs.
  replaysOnErrorSampleRate: 1.0,

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});

// Initialize OpenTelemetry for browser-side distributed tracing. Never allowed
// to throw: Next.js runs this file before it hydrates the page, so a throw
// here leaves the page without React (lib/otel-browser.ts catches its own)
try {
  if (!heatmapPreview) initBrowserOtel();
} catch {
  // the page carries on untraced
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
