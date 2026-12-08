/**
 * useCountUp (hooks/use-count-up.ts): the real number first, so a page's HTML
 * carries it; the count from 0 plays only for a number that starts out of
 * sight, and drops to 0 only there.
 */
import { act, render, screen } from '@testing-library/react';
import { useCountUp } from '../use-count-up';

type Entry = { isIntersecting: boolean };
let report: ((entries: Entry[]) => void) | null = null;
let created = 0;
const disconnect = jest.fn();

class CapturingObserver {
  constructor(callback: (entries: Entry[]) => void) {
    report = callback;
    created += 1;
  }
  observe = jest.fn();
  unobserve = jest.fn();
  disconnect = disconnect;
}

let frames: FrameRequestCallback[] = [];
const realObserver = window.IntersectionObserver;
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  report = null;
  created = 0;
  frames = [];
  disconnect.mockClear();
  Object.defineProperty(window, 'IntersectionObserver', {
    writable: true,
    value: CapturingObserver,
  });
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  Object.defineProperty(window, 'IntersectionObserver', { writable: true, value: realObserver });
  window.matchMedia = realMatchMedia;
});

/** Runs the frames waiting, at time `now` */
const frameAt = (now: number) =>
  act(() => {
    const waiting = frames;
    frames = [];
    waiting.forEach((cb) => cb(now));
  });

function Counter({ target }: { target: number }) {
  const { value, ref } = useCountUp<HTMLDivElement>(target, { duration: 100 });
  return (
    <div ref={ref} data-testid="count">
      {value}
    </div>
  );
}

const shown = () => screen.getByTestId('count').textContent;

it('shows the real number before anything is observed', () => {
  render(<Counter target={12_600} />);
  expect(shown()).toBe('12600');
});

it('counts up from 0 a number that starts out of sight', () => {
  render(<Counter target={1000} />);
  act(() => report?.([{ isIntersecting: false }]));
  expect(shown()).toBe('0');
  // Still out of sight: nothing moves
  act(() => report?.([{ isIntersecting: false }]));
  expect(frames).toHaveLength(0);

  act(() => report?.([{ isIntersecting: true }]));
  expect(disconnect).toHaveBeenCalled();
  frameAt(1000);
  expect(shown()).toBe('0');
  frameAt(1050);
  // easeOutCubic at half time: 87.5%
  expect(shown()).toBe('875');
  frameAt(1100);
  expect(shown()).toBe('1000');
  expect(frames).toHaveLength(0);
});

it('keeps the number of one on screen from the start, without counting', () => {
  render(<Counter target={850} />);
  act(() => report?.([{ isIntersecting: true }]));
  expect(shown()).toBe('850');
  expect(disconnect).toHaveBeenCalled();
  expect(frames).toHaveLength(0);
});

it('never counts under reduced motion', () => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })) as unknown as typeof window.matchMedia;
  render(<Counter target={850} />);
  expect(created).toBe(0);
  expect(shown()).toBe('850');
});

it('observes nothing for 0', () => {
  render(<Counter target={0} />);
  expect(created).toBe(0);
  expect(shown()).toBe('0');
});

it('shows a new number as it is, and counts it only once', () => {
  const { rerender } = render(<Counter target={100} />);
  act(() => report?.([{ isIntersecting: true }]));
  expect(shown()).toBe('100');
  rerender(<Counter target={250} />);
  expect(shown()).toBe('250');
  const before = created;
  rerender(<Counter target={250} />);
  expect(created).toBe(before);
});

it('stops a count that is running when it goes away', () => {
  const { unmount } = render(<Counter target={1000} />);
  act(() => report?.([{ isIntersecting: false }]));
  act(() => report?.([{ isIntersecting: true }]));
  frameAt(1000);
  unmount();
  expect(window.cancelAnimationFrame).toHaveBeenCalled();
});
