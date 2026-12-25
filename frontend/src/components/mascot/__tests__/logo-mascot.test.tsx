/** The robot over the logo: when it moves, when nothing runs at all, and that it is the logo's robot */
import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render } from '@testing-library/react';
import { LogoMascot } from '../LogoMascot';

const show = (calm = false, winter = true) =>
  render(
    <a href="#home">
      <LogoMascot winter={winter} calm={calm} />
    </a>,
  );
const part = (name: string) => document.querySelector(`[data-moves="${name}"]`)!;
const lessMotion = (asked: boolean) =>
  jest
    .spyOn(window, 'matchMedia')
    .mockImplementation((query) => ({ matches: asked, media: query }) as MediaQueryList);

beforeEach(() => {
  jest.useFakeTimers();
  // A blink every 6 seconds
  jest.spyOn(Math, 'random').mockReturnValue(0.9);
  lessMotion(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each([
  ['public/icons/logo.svg', false],
  ['public/icons/logo-winter.svg', true],
  // The logo above the words (invoices have a copy of it), and the icon of the browser tab
  ['public/icons/logo_square.svg', false],
  ['src/app/icon0.svg', false],
])('starts as %s is drawn, shape for shape', (file, winter) => {
  const { container } = show(true, winter);
  const logo = readFileSync(join(process.cwd(), file), 'utf8');
  // Shapes only: a painted robot inside weighed over 300 KB
  expect(logo).not.toContain('<image');
  const seen = [...container.querySelectorAll('path')].filter((p) => !p.closest('[opacity="0"]'));
  expect(seen.length).toBeGreaterThan(50);
  for (const shape of seen) expect(logo).toContain(`d="${shape.getAttribute('d')}"`);
  expect(container.querySelector('[data-moves="body"]')).not.toHaveAttribute('transform');
});

it('walks while it snows, then stands, and then nothing runs but the wait for a blink', () => {
  show();
  jest.advanceTimersByTime(1_000);
  expect(part('footNear').getAttribute('transform')).toContain('translate');
  jest.advanceTimersByTime(27_000);
  for (const name of ['footNear', 'thighFar', 'body', 'case', 'tail']) {
    expect(part(name).getAttribute('transform') ?? '').toBe('');
  }
  expect(jest.getTimerCount()).toBe(1);
});

it('says hello on an ordinary day in under five seconds, once for each visit', () => {
  const { unmount } = show(false, false);
  jest.advanceTimersByTime(1_000);
  expect(part('footNear').getAttribute('transform')).toContain('translate');
  jest.advanceTimersByTime(2_000);
  expect(part('footNear').getAttribute('transform')).toBe('');
  expect(part('megaphone').getAttribute('transform')).toContain('rotate(-');
  jest.advanceTimersByTime(1_900);
  for (const name of ['head', 'megaphone', 'body']) {
    expect(part(name).getAttribute('transform')).toBe('');
  }
  unmount();
  show(false, false);
  jest.advanceTimersByTime(1_000);
  expect(part('body')).not.toHaveAttribute('transform');
});

it('waits to be pointed at where people work', () => {
  const { container } = show(true);
  jest.advanceTimersByTime(2_000);
  expect(part('body')).not.toHaveAttribute('transform');
  fireEvent.pointerEnter(container.querySelector('a')!);
  jest.advanceTimersByTime(300);
  expect(part('body').getAttribute('transform')).toContain('translate');
});

it('walks again for whoever points at the logo', () => {
  const { container } = show();
  jest.advanceTimersByTime(28_000);
  fireEvent.pointerEnter(container.querySelector('a')!);
  jest.advanceTimersByTime(300);
  expect(part('body').getAttribute('transform')).toContain('translate');
  fireEvent.pointerLeave(container.querySelector('a')!);
  jest.advanceTimersByTime(6_000);
  expect(part('body').getAttribute('transform')).toBe('');
});

it('stays as it is drawn for someone who asked for less motion', () => {
  lessMotion(true);
  show();
  expect(jest.getTimerCount()).toBe(0);
});

it('stands as it stood when a tab left in the background comes back', () => {
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  show();
  jest.advanceTimersByTime(28_000);
  hidden.mockReturnValue(true);
  jest.advanceTimersByTime(3_600_000);
  hidden.mockReturnValue(false);
  let most = 0;
  for (let i = 0; i < 200; i++) {
    jest.advanceTimersByTime(50);
    const turned = /rotate\((-?[\d.]+)/.exec(part('antennaL').getAttribute('transform') ?? '');
    most = Math.max(most, Math.abs(Number(turned?.[1] ?? 0)));
  }
  expect(most).toBeLessThan(20);
});

it('leaves nothing running behind', () => {
  const { unmount } = show();
  jest.advanceTimersByTime(3_000);
  unmount();
  expect(jest.getTimerCount()).toBe(0);
});
