/**
 * When Next starts going to another address
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Next says so itself (`onRouterTransitionStart`, instrumentation-client.ts):
 * for a <Link>, router.push() and router.replace(), Back and Forward, and only
 * when it really goes. A click can't tell: <Link> cancels every click it
 * takes, and so does a button inside one whose click goes nowhere.
 *
 * It's passed on as a window event, as instrumentation-client.ts is loaded on
 * its own, before the app.
 */

const EVENT = 'ha:navigation-start';

/**
 * For instrumentation-client.ts. `href` may be relative ("?tab=jobs").
 *
 * Next calls it inside its own React transition, where a state update waits
 * until the new page is ready, so listeners hear of it just after.
 */
export function announceNavigationStart(href: string): void {
  const url = new URL(href, window.location.href).href;
  queueMicrotask(() => {
    window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: url }));
  });
}

/** Hear of each one, with its full address. Returns the function that stops it. */
export function onNavigationStart(listener: (url: string) => void): () => void {
  const onEvent = (e: Event) => listener((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, onEvent);
  return () => window.removeEventListener(EVENT, onEvent);
}
