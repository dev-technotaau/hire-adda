/**
 * zone.js switches, set before zone.js loads. It comes with browser tracing
 * (lib/otel-browser.ts → @opentelemetry/context-zone) and replaces browser
 * classes as soon as it loads, so this file must be imported before
 * lib/otel-browser.ts (instrumentation-client.ts does).
 *
 * Left alone: IntersectionObserver, MutationObserver and FileReader. zone.js
 * rebuilds each by copying the methods it can enumerate from the original;
 * where a browser's own version has non-enumerable methods (some in-app
 * browsers and extensions supply their own), the copy has none. Next.js's
 * links then fail on mount with "_.observe is not a function" (Sentry, Nov
 * 2026) and the page shows its error screen. Tracing loses nothing: those
 * rebuilt classes only carried zone.js's context into the observers' and
 * FileReader's callbacks, which nothing traces.
 */
export const ZONE_PATCHES_OFF = ['IntersectionObserver', 'MutationObserver', 'FileReader'] as const;

const scope = globalThis as unknown as Record<string, unknown>;
for (const name of ZONE_PATCHES_OFF) scope[`__Zone_disable_${name}`] = true;
