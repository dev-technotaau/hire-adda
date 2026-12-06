/**
 * Smooth scrolling runs while the main pointer is a mouse or trackpad
 * (MOUSE_POINTER in lib/lenis-state.ts), a laptop with a touch screen
 * included, and starts or stops when that changes.
 */
import { act, render } from '@testing-library/react';
import { MOUSE_POINTER } from '@/lib/lenis-state';
import SmoothScroll from '../SmoothScroll';

// Lenis only loads as an ES module, which these tests can't run
const mockMade: Array<{ destroy: jest.Mock; raf: jest.Mock }> = [];
jest.mock('lenis', () => ({
  __esModule: true,
  default: class {
    rootElement = document.documentElement;
    isScrolling = false;
    isStopped = false;
    isLocked = false;
    destroy = jest.fn();
    raf = jest.fn();
    resize = jest.fn();
    scrollTo = jest.fn();
    stop = jest.fn();
    start = jest.fn();
    updateClassName = jest.fn();
    constructor() {
      mockMade.push(this);
    }
  },
}));

let mouse = false;
const listeners = new Set<() => void>();
const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  mockMade.length = 0;
  mouse = false;
  listeners.clear();
  window.matchMedia = ((query: string) => ({
    matches: query === MOUSE_POINTER && mouse,
    media: query,
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
});

afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

/** The main pointer changes, as a 2-in-1 going in or out of tablet mode */
const pointerIs = (isMouse: boolean) =>
  act(() => {
    mouse = isMouse;
    listeners.forEach((fn) => fn());
  });

const page = () => render(<SmoothScroll>page</SmoothScroll>);

it('glides for a mouse or trackpad, a laptop with a touch screen included', () => {
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 10, configurable: true });
  mouse = true;
  page();
  expect(mockMade).toHaveLength(1);
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 0, configurable: true });
});

it('leaves a touch screen to the browser', () => {
  page();
  expect(mockMade).toHaveLength(0);
});

it('starts and stops when the main pointer changes, frame loop and all', () => {
  const cancel = jest.spyOn(window, 'cancelAnimationFrame');
  page();
  pointerIs(true);
  expect(mockMade).toHaveLength(1);
  pointerIs(false);
  expect(mockMade[0].destroy).toHaveBeenCalled();
  expect(cancel).toHaveBeenCalled();
  pointerIs(true);
  expect(mockMade).toHaveLength(2);
  cancel.mockRestore();
});
