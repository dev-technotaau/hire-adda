// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from '@sentry/nextjs';
// Before the tracing: zone.js reads its switches as it loads (lib/zone-flags.ts)
import './lib/zone-flags';
import { initBrowserOtel } from './lib/otel-browser';
import { isHeatmapPreview } from './lib/analytics/no-track-path';
import { announceNavigationStart } from './lib/navigation-start';
import { guardInjectedListenerMethods, type ListenerMethod } from './lib/injected-listener-guard';
import { guardDomMoves, type DomMove } from './lib/dom-move-guard';
import { loadFailureKind } from './lib/load-failure';

// A browser add-on's own window.addEventListener that throws no longer stops the
// page: the page's listener is added the browser's way (Sentry, 1 Dec 2026:
// "addEL_hook" left the candidate sign-up page on "This page couldn't load").
// First of all, so Sentry's own listeners below are covered too. Sentry hears of
// it once a page, as a warning (lib/injected-listener-guard.ts).
let addOnThrowTold = false;
function tellOfAddOnThrow(error: unknown, method: ListenerMethod): void {
  if (addOnThrowTold || !Sentry.getClient()) return;
  addOnThrowTold = true;
  Sentry.captureMessage(
    `A browser add-on's window.${method} threw, so the page used the browser's own`,
    {
      level: 'warning',
      fingerprint: ['injected-listener-method'],
      extra: {
        addOnError: error instanceof Error ? (error.stack ?? error.message) : String(error),
      },
    },
  );
}
guardInjectedListenerMethods(window, tellOfAddOnThrow);

// Text that page translation (or an add-on) rewrote no longer crashes the page
// when React updates it: the moved node is handled where it now is (Sentry
// HIRE-ADDA-WEB-16, 7 Dec 2026; lib/dom-move-guard.ts). Sentry hears of it once a
// page, as a warning, with whether Chrome had marked the page translated.
let domMoveTold = false;
function tellOfDomMove(method: DomMove): void {
  if (domMoveTold || !Sentry.getClient()) return;
  domMoveTold = true;
  const html = document.documentElement;
  Sentry.captureMessage('React updated a node something else had moved, and the page carried on', {
    level: 'warning',
    fingerprint: ['dom-move-guard'],
    extra: {
      method,
      translated:
        html.classList.contains('translated-ltr') || html.classList.contains('translated-rtl'),
      pageLang: html.lang,
    },
  });
}
try {
  guardDomMoves(tellOfDomMove);
} catch {
  // the page carries on unguarded
}

// The visitor console's heatmap preview frames the live page (?ha_heatmap=1) only to
// draw clicks over it. That frame is no visit: it sends Sentry nothing (errors, traces,
// replays) and starts no browser tracing. isHeatmapPreview never throws.
const heatmapPreview = isHeatmapPreview();

// Never allowed to throw, as the tracing below: Next.js runs this file before it
// hydrates the page, so a throw here leaves the page without React
try {
  Sentry.init({
    dsn: 'https://ddac50f607355da437c26072b71f9ab1@o4510877481304064.ingest.us.sentry.io/4510877498277888',

    // Off in the heatmap preview; a disabled client sets up none of the integrations below
    enabled: !heatmapPreview,

    // A page that didn't finish loading (a dropped connection, or a part a new
    // release replaced) is no fault in the code: one warning for each kind, not
    // a new error each time, wherever it was caught (lib/load-failure.ts)
    beforeSend(event, hint) {
      const kind = loadFailureKind(hint.originalException);
      if (kind) {
        event.level = 'warning';
        event.fingerprint = [`load-failure-${kind}`];
      }
      return event;
    },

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
} catch (error) {
  // The page carries on without error reports; the console says why
  console.warn('[sentry] Error reports are off for this page:', (error as Error)?.message);
}

// Initialize OpenTelemetry for browser-side distributed tracing. Never allowed
// to throw: Next.js runs this file before it hydrates the page, so a throw
// here leaves the page without React (lib/otel-browser.ts catches its own)
try {
  if (!heatmapPreview) initBrowserOtel();
} catch {
  // the page carries on untraced
}

// Next calls this as it starts going to another address: for Sentry's tracing,
// and for the loading bar (components/common/TopLoadingBar.tsx)
export const onRouterTransitionStart: typeof Sentry.captureRouterTransitionStart = (
  href,
  navigationType,
) => {
  Sentry.captureRouterTransitionStart(href, navigationType);
  announceNavigationStart(href);
};
