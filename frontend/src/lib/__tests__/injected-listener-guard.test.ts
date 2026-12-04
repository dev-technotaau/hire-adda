import { guardInjectedListenerMethods, type ListenerMethod } from '../injected-listener-guard';

/** A stand-in for window: its listener methods are inherited, as in a browser */
const newWindow = () => new EventTarget();

/** An add-on's function put on the window itself, as `top.addEventListener = …` does */
function putAddOn(win: EventTarget, method: ListenerMethod, fn: (...args: unknown[]) => unknown) {
  (win as unknown as Record<ListenerMethod, unknown>)[method] = fn;
}

/** Throws as the add-on in Sentry did (1 Dec 2026): it reads tagName of null */
function throwingAddOn(): unknown {
  const element = null as unknown as Element;
  return element.tagName;
}

/**
 * A window whose inherited methods wrap each listener, as Sentry's and
 * zone.js's do; its remove also takes off a listener added without the
 * wrapper, as theirs do
 */
class WrappingWindow extends EventTarget {
  private readonly wrappers = new WeakMap<EventListenerOrEventListenerObject, EventListener>();

  private wrapperOf(listener: EventListenerOrEventListenerObject): EventListener {
    let wrapper = this.wrappers.get(listener);
    if (!wrapper) {
      wrapper = (event: Event) =>
        typeof listener === 'function' ? listener(event) : listener.handleEvent(event);
      this.wrappers.set(listener, wrapper);
    }
    return wrapper;
  }

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions | boolean,
  ): void {
    if (listener) super.addEventListener(type, this.wrapperOf(listener), options);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: EventListenerOptions | boolean,
  ): void {
    if (!listener) return;
    super.removeEventListener(type, this.wrapperOf(listener), options);
    super.removeEventListener(type, listener, options);
  }
}

describe('guardInjectedListenerMethods', () => {
  it("leaves a window whose methods are still the browser's own as it is", () => {
    const win = newWindow();
    const before = win.addEventListener;

    guardInjectedListenerMethods(win);

    expect(win.addEventListener).toBe(before);
    expect(Object.prototype.hasOwnProperty.call(win, 'addEventListener')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(win, 'removeEventListener')).toBe(false);
  });

  it("still adds the page's listener when an add-on's addEventListener throws", () => {
    const win = newWindow();
    putAddOn(win, 'addEventListener', throwingAddOn);
    const onThrow = jest.fn();
    guardInjectedListenerMethods(win, onThrow);

    const heard = jest.fn();
    expect(() => win.addEventListener('pageshow', heard)).not.toThrow();
    win.dispatchEvent(new Event('pageshow'));

    expect(heard).toHaveBeenCalledTimes(1);
    expect(onThrow).toHaveBeenCalledTimes(1);
    expect(onThrow).toHaveBeenCalledWith(expect.any(TypeError), 'addEventListener');
  });

  it('keeps an add-on that works: it is called, and the listener is added once', () => {
    const win = newWindow();
    const addOn = jest.fn(function (this: EventTarget, ...args: unknown[]) {
      return EventTarget.prototype.addEventListener.apply(
        this,
        args as Parameters<EventTarget['addEventListener']>,
      );
    });
    putAddOn(win, 'addEventListener', addOn);
    const onThrow = jest.fn();
    guardInjectedListenerMethods(win, onThrow);

    const heard = jest.fn();
    win.addEventListener('ping', heard);
    win.dispatchEvent(new Event('ping'));

    expect(addOn).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(onThrow).not.toHaveBeenCalled();
  });

  it("still removes the page's listener when an add-on's removeEventListener throws", () => {
    const win = newWindow();
    putAddOn(win, 'removeEventListener', throwingAddOn);
    const onThrow = jest.fn();
    guardInjectedListenerMethods(win, onThrow);

    const heard = jest.fn();
    win.addEventListener('ping', heard);
    win.removeEventListener('ping', heard);
    win.dispatchEvent(new Event('ping'));

    expect(heard).not.toHaveBeenCalled();
    expect(onThrow).toHaveBeenCalledWith(expect.any(TypeError), 'removeEventListener');
  });

  it('adds the listener once when the add-on added it before it threw', () => {
    const win = new WrappingWindow();
    putAddOn(win, 'addEventListener', function (this: EventTarget, ...args: unknown[]) {
      // the browser's own, as an add-on keeps it, and then the throw
      EventTarget.prototype.addEventListener.apply(
        this,
        args as Parameters<EventTarget['addEventListener']>,
      );
      return throwingAddOn();
    });
    guardInjectedListenerMethods(win);

    const heard = jest.fn();
    win.addEventListener('ping', heard);
    win.dispatchEvent(new Event('ping'));

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("removes a listener the add-on's own removeEventListener can't see", () => {
    const win = new WrappingWindow();
    putAddOn(win, 'addEventListener', throwingAddOn);
    // Its remove works, but only the browser's own way, past the wrappers
    putAddOn(win, 'removeEventListener', function (this: EventTarget, ...args: unknown[]) {
      return EventTarget.prototype.removeEventListener.apply(
        this,
        args as Parameters<EventTarget['removeEventListener']>,
      );
    });
    guardInjectedListenerMethods(win);

    const heard = jest.fn();
    win.addEventListener('ping', heard);
    win.removeEventListener('ping', heard);
    win.dispatchEvent(new Event('ping'));

    expect(heard).not.toHaveBeenCalled();
  });

  it('does not go round for ever when the add-on puts itself back on top of the guard', () => {
    const win = newWindow();
    // An add-on that calls whatever it found in place, and puts itself back when replaced
    let found = EventTarget.prototype.addEventListener as unknown as (
      ...args: unknown[]
    ) => unknown;
    const addOn = jest.fn(function (this: unknown, ...args: unknown[]) {
      return found.apply(this, args);
    });
    putAddOn(win, 'addEventListener', addOn);
    guardInjectedListenerMethods(win);
    found = (win as unknown as Record<ListenerMethod, (...args: unknown[]) => unknown>)
      .addEventListener;
    putAddOn(win, 'addEventListener', addOn);

    const heard = jest.fn();
    win.addEventListener('ping', heard);
    win.dispatchEvent(new Event('ping'));

    expect(heard).toHaveBeenCalledTimes(1);
    expect(addOn).toHaveBeenCalledTimes(2);
  });

  it('takes a call without a `this` (a bare addEventListener(…)) as one on the window', () => {
    const win = newWindow();
    putAddOn(win, 'addEventListener', throwingAddOn);
    guardInjectedListenerMethods(win);

    const heard = jest.fn();
    win.addEventListener.call(undefined, 'ping', heard);
    win.dispatchEvent(new Event('ping'));

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('still throws when the browser refuses the call too', () => {
    const win = newWindow();
    putAddOn(win, 'addEventListener', throwingAddOn);
    const onThrow = jest.fn();
    guardInjectedListenerMethods(win, onThrow);

    // Not an EventTarget: the browser's own method throws as well
    expect(() => win.addEventListener.call({} as EventTarget, 'ping', jest.fn())).toThrow();
    expect(onThrow).not.toHaveBeenCalled();
  });

  it('carries on when telling of a throw fails', () => {
    const win = newWindow();
    putAddOn(win, 'addEventListener', throwingAddOn);
    guardInjectedListenerMethods(win, () => {
      throw new Error('reporting is down');
    });

    const heard = jest.fn();
    expect(() => win.addEventListener('ping', heard)).not.toThrow();
    win.dispatchEvent(new Event('ping'));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('never throws itself, and leaves alone a method it cannot replace', () => {
    const hostile = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error('no looking');
        },
      },
    );
    expect(() => guardInjectedListenerMethods(hostile)).not.toThrow();

    const win = newWindow();
    const fixed = jest.fn();
    Object.defineProperty(win, 'addEventListener', {
      value: fixed,
      writable: false,
      configurable: false,
    });
    expect(() => guardInjectedListenerMethods(win)).not.toThrow();
    expect(win.addEventListener).toBe(fixed);
  });
});
