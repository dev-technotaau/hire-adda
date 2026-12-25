/**
 * A moving drawing keeps still while it's off screen
 * (hooks/use-pause-offscreen.ts): the attribute globals.css pauses it with.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, render } from '@testing-library/react';

type Entry = { target: Element; isIntersecting: boolean };
let report: (entries: Entry[]) => void = () => undefined;
const observed = new Set<Element>();

class CapturingObserver {
  constructor(callback: (entries: Entry[]) => void) {
    report = callback;
  }
  observe = (el: Element) => observed.add(el);
  unobserve = (el: Element) => observed.delete(el);
  disconnect = () => observed.clear();
}

beforeAll(() => {
  Object.defineProperty(window, 'IntersectionObserver', {
    writable: true,
    value: CapturingObserver,
  });
});

it('marks a drawing while it is off screen, and lets it go when it is gone', async () => {
  // Imported after the observer is in place: one is shared by every drawing
  const { JobAlertsArt, BellArt } = await import('@/components/job-search/cta/Illustrations');
  const { container, unmount } = render(
    <>
      <JobAlertsArt className="first" />
      <BellArt className="second" />
    </>,
  );
  const [first, second] = [...container.querySelectorAll('svg')];
  expect(observed).toEqual(new Set([first, second]));
  expect(first).not.toHaveAttribute('data-offscreen');

  act(() =>
    report([
      { target: first, isIntersecting: false },
      { target: second, isIntersecting: true },
    ]),
  );
  expect(first).toHaveAttribute('data-offscreen');
  expect(second).not.toHaveAttribute('data-offscreen');

  act(() => report([{ target: first, isIntersecting: true }]));
  expect(first).not.toHaveAttribute('data-offscreen');

  unmount();
  expect(observed.size).toBe(0);
});

it('is held still by a rule that a style module can’t undo', () => {
  // The `animation` of a *.module.css is read after globals.css and sets it going again
  const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
  expect(css).toMatch(/\[data-offscreen\] \* \{\s*animation-play-state: paused !important;/);
});
