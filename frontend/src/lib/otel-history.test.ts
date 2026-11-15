/**
 * historyIsWrappable: browser tracing's click instrumentation is left out
 * where the browser has locked history's methods (Sentry, 14 Nov 2026:
 * "Cannot redefine property: replaceState" stopped job pages hydrating).
 */
import { historyIsWrappable, WRAPPED_HISTORY_METHODS } from './otel-history';

function fakeHistory(): Record<string, unknown> {
  const proto = Object.fromEntries(WRAPPED_HISTORY_METHODS.map((m) => [m, () => undefined]));
  return Object.create(proto);
}

describe('historyIsWrappable', () => {
  it('lets a normal history be wrapped (its methods inherited)', () => {
    expect(historyIsWrappable(fakeHistory())).toBe(true);
  });

  it('lets one already wrapped be wrapped again (configurable own methods)', () => {
    const h = fakeHistory();
    Object.defineProperty(h, 'replaceState', {
      value: () => undefined,
      configurable: true,
      writable: true,
    });
    expect(historyIsWrappable(h)).toBe(true);
  });

  it('refuses a history whose replaceState was locked', () => {
    const h = fakeHistory();
    // defineProperty without `configurable` makes it non-configurable, as the
    // in-app browsers that lock it do
    Object.defineProperty(h, 'replaceState', { value: () => undefined });
    expect(historyIsWrappable(h)).toBe(false);
  });

  it('refuses a frozen or non-extensible history, or one missing a method', () => {
    expect(historyIsWrappable(Object.preventExtensions(fakeHistory()))).toBe(false);
    const partial = Object.create({ replaceState: () => undefined });
    expect(historyIsWrappable(partial)).toBe(false);
    expect(historyIsWrappable(null)).toBe(false);
  });

  it('is true for the test browser’s own history', () => {
    expect(historyIsWrappable()).toBe(true);
  });
});
