/**
 * zone.js, loaded after lib/zone-flags.ts (as instrumentation-client.ts
 * does), leaves IntersectionObserver, MutationObserver and FileReader alone.
 * Without the switches it rebuilds IntersectionObserver from the methods it
 * can enumerate, and a browser whose own version has none enumerable (some
 * in-app browsers and extensions) gets one without `observe`: Next.js's links
 * failed with "_.observe is not a function" (Sentry, Nov 2026).
 */
import { ZONE_PATCHES_OFF } from './zone-flags';

/** An IntersectionObserver as some in-app browsers supply it: a class, its methods not enumerable */
class LockedIntersectionObserver {
  observed: Element[] = [];
  constructor(public callback: () => void) {}
  observe(el: Element) {
    this.observed.push(el);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

describe('zone.js after lib/zone-flags.ts', () => {
  const scope = globalThis as unknown as Record<string, unknown>;
  const OriginalMutationObserver = scope.MutationObserver;
  const OriginalFileReader = scope.FileReader;
  scope.IntersectionObserver = LockedIntersectionObserver;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded after the switches, as the page does
  require('zone.js');

  it('sets a switch zone.js reads for each class it must leave alone', () => {
    for (const name of ZONE_PATCHES_OFF) expect(scope[`__Zone_disable_${name}`]).toBe(true);
  });

  it('still loads zone.js', () => {
    expect(typeof scope.Zone).toBe('function');
  });

  it('leaves IntersectionObserver as the browser has it, observe and all', () => {
    expect(scope.IntersectionObserver).toBe(LockedIntersectionObserver);
    const io = new (scope.IntersectionObserver as typeof LockedIntersectionObserver)(() => {});
    expect(typeof io.observe).toBe('function');
    const el = document.createElement('a');
    io.observe(el);
    expect(io.observed).toEqual([el]);
  });

  it('leaves MutationObserver and FileReader as they were', () => {
    expect(scope.MutationObserver).toBe(OriginalMutationObserver);
    expect(scope.FileReader).toBe(OriginalFileReader);
  });
});
