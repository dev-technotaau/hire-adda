/** When the public header stops being clear: once the page has moved under it, whatever the launch bar above it does */
import { act, renderHook } from '@testing-library/react';
import { usePageScrolled } from '../use-page-scrolled';

const HEIGHT = 64;
/** The bar as the browser places it: it stays on the screen, or on a low one scrolls away */
function bar(stays: boolean) {
  const el = document.createElement('div');
  el.className = 'launch-bar';
  Object.defineProperty(el, 'clientHeight', { value: HEIGHT });
  el.getBoundingClientRect = () =>
    ({ bottom: stays ? HEIGHT : HEIGHT - window.scrollY }) as DOMRect;
  document.body.append(el);
}
const scrollTo = (y: number) =>
  act(() => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
    window.dispatchEvent(new Event('scroll'));
  });

beforeEach(() => scrollTo(0));
afterEach(() => document.body.replaceChildren());

it.each<[string, () => void, number]>([
  ['without a bar', () => {}, 0],
  ['under a bar that stays', () => bar(true), 0],
  ['under a bar that scrolls away first', () => bar(false), HEIGHT],
])('starts with the page passing under the header, %s', (_, place, gone) => {
  place();
  let drawn = 0;
  const { result } = renderHook(() => {
    drawn++;
    return usePageScrolled();
  });
  expect(result.current).toBe(false);
  scrollTo(gone + 10);
  expect(result.current).toBe(false);
  scrollTo(gone + 11);
  expect(result.current).toBe(true);
  // Not drawn again for every scroll
  const before = drawn;
  for (const y of [200, 400, 800, 1600]) scrollTo(gone + y);
  expect(drawn).toBe(before);
  scrollTo(0);
  expect(result.current).toBe(false);
});

it('knows of a page that opens further down', () => {
  scrollTo(900);
  expect(renderHook(() => usePageScrolled()).result.current).toBe(true);
});
