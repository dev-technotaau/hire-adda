/**
 * Browser add-ons that replace window.addEventListener
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Some browser add-ons and in-app browsers put their own function in place of
 * window.addEventListener (and removeEventListener) before the page's scripts
 * run, to see the listeners a page adds. Some of those throw on calls they
 * don't expect. Sentry, 1 Dec 2026: one called "addEL_hook" read tagName of
 * null as Next's router added its pageshow listener on the candidate sign-up
 * page. A throw there reaches Next's top error boundary, so the visitor got
 * "This page couldn't load" in place of the page, on every load.
 *
 * guardInjectedListenerMethods keeps the add-on's function. When it throws,
 * the page's listener is added (or removed) the browser's own way and the
 * page carries on. When the methods are still the browser's own, it changes
 * nothing, so only browsers with such an add-on are touched. It runs first
 * thing in instrumentation-client.ts, before Sentry adds its own listeners;
 * an add-on that steps in after that isn't covered.
 */

export type ListenerMethod = 'addEventListener' | 'removeEventListener';

const METHODS: readonly ListenerMethod[] = ['addEventListener', 'removeEventListener'];

type AnyMethod = (this: unknown, ...args: unknown[]) => unknown;

/**
 * The method the window inherits: the browser's own, inside what Sentry and
 * zone.js wrap around it on the prototype. Looked up at each call, as Sentry
 * wraps it only after the guard is in place.
 */
function inheritedMethod(win: object, name: ListenerMethod): AnyMethod | undefined {
  const proto: unknown = Object.getPrototypeOf(win);
  const method: unknown = proto ? Reflect.get(proto as object, name, win) : undefined;
  return typeof method === 'function' ? (method as AnyMethod) : undefined;
}

/** For a tidy-up that may find nothing to do */
function quietly(method: AnyMethod, target: unknown, args: unknown[]): void {
  try {
    Reflect.apply(method, target, args);
  } catch {
    // nothing there to tidy
  }
}

/**
 * Never throws. `onThrow` hears of each throw of an add-on's method that was
 * then done the browser's way.
 */
export function guardInjectedListenerMethods(
  win: object,
  onThrow?: (error: unknown, method: ListenerMethod) => void,
): void {
  for (const name of METHODS) {
    try {
      // Only a function put on the window itself: the browser's own is inherited
      const own = Object.getOwnPropertyDescriptor(win, name);
      if (!own || typeof own.value !== 'function' || !(own.writable || own.configurable)) {
        continue;
      }
      const addOns = own.value as AnyMethod;
      // While the add-on's function runs. An add-on that puts itself back on
      // top of this one calls it from inside its own: that call goes to the
      // browser's, or the two would call each other for ever
      let inAddOns = false;

      const guarded = function (this: unknown, ...args: unknown[]): unknown {
        // A bare addEventListener(…) call has no `this`: it means the window
        const target = this ?? win;
        const inherited = inheritedMethod(win, name);
        const browsers = inherited !== addOns ? inherited : undefined;
        if (inAddOns && browsers) return Reflect.apply(browsers, target, args);

        let threw = false;
        let thrown: unknown;
        let result: unknown;
        inAddOns = true;
        try {
          result = Reflect.apply(addOns, this, args);
        } catch (error) {
          threw = true;
          thrown = error;
        } finally {
          inAddOns = false;
        }

        if (!browsers) {
          if (threw) throw thrown;
          return result;
        }
        if (name === 'addEventListener') {
          if (!threw) return result;
          // Whatever the add-on added before it threw goes first: the browser's
          // way wraps the listener (Sentry, zone.js), so it would be there twice
          const remove = inheritedMethod(win, 'removeEventListener');
          if (remove) quietly(remove, target, args);
          result = Reflect.apply(browsers, target, args);
        } else if (threw) {
          result = Reflect.apply(browsers, target, args);
        } else {
          // The browser's way too, which finds what the add-on's can't: a
          // listener added the browser's way when its addEventListener threw.
          // Removing what's gone does nothing.
          quietly(browsers, target, args);
        }

        if (threw) {
          try {
            onThrow?.(thrown, name);
          } catch {
            // telling of it never stops the page
          }
        }
        return result;
      };

      Object.defineProperty(win, name, { ...own, value: guarded });
    } catch {
      // Never stop the page over this: it carries on as it was
    }
  }
}
