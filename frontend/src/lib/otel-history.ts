/**
 * Whether the browser lets `history`'s methods be wrapped, as OpenTelemetry's
 * user-interaction instrumentation does when it starts (it redefines
 * replaceState, pushState, back, forward and go on `history`).
 *
 * Some in-app browsers and extensions lock them (a non-configurable own
 * property). Wrapping then throws "TypeError: Cannot redefine property:
 * replaceState" (Sentry, /jobs/:slug, 14 Nov 2026), and because the tracing
 * starts in instrumentation-client.ts, before Next.js hydrates the page, that
 * throw left the page without React: nothing on it worked. Kept apart from
 * lib/otel-browser.ts so it is testable without loading OpenTelemetry.
 */
export const WRAPPED_HISTORY_METHODS = [
  'replaceState',
  'pushState',
  'back',
  'forward',
  'go',
] as const;

export function historyIsWrappable(
  h: object | null | undefined = typeof history === 'undefined' ? null : history,
): boolean {
  if (!h) return false;
  try {
    return WRAPPED_HISTORY_METHODS.every((name) => {
      if (typeof (h as Record<string, unknown>)[name] !== 'function') return false;
      const own = Object.getOwnPropertyDescriptor(h, name);
      // An own property can be redefined only while configurable; an inherited
      // one becomes an own property, which needs the object to be extensible
      return own ? own.configurable === true : Object.isExtensible(h);
    });
  } catch {
    return false;
  }
}
