/** The logo: a still picture that is whole by itself, and the robot that comes to life over it */
import { act, render, screen } from '@testing-library/react';
import { turnOffAnimations } from '@/hooks/use-still';
import Logo from '../Logo';

const motion = (ok: boolean) =>
  jest.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: query.includes('no-preference') === ok,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
const show = async (what = <Logo robot="show" />) => {
  const view = render(what);
  // The robot arrives a moment later
  await act(async () => void (await import('@/components/mascot/LogoMascot')));
  return view;
};
const robot = () => document.querySelector('[data-moves="head"]');
const picture = () => screen.getByAltText('HireAdda');
const device = (what: 'deviceMemory' | 'connection', value: unknown) =>
  Object.defineProperty(navigator, what, { value, configurable: true });

beforeEach(() => {
  localStorage.clear();
  jest.useFakeTimers();
  motion(true);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'deviceMemory');
  Reflect.deleteProperty(navigator, 'connection');
});

// First, while no other test has fetched the robot
it.each([
  ['wants less motion', () => motion(false)],
  ['turned the animations off', () => turnOffAnimations()],
  ['saves data', () => device('connection', { saveData: true })],
  ['has a phone with little memory', () => device('deviceMemory', 2)],
])('leaves the picture whole for someone who %s', async (_, has) => {
  has();
  await show();
  expect(robot()).not.toBeInTheDocument();
  expect(picture().className).not.toContain('clip-path');
});

it('is a picture and a link home, and stays still unless its robot is asked for', async () => {
  await show(<Logo />);
  expect(picture()).toHaveAttribute('src', '/icons/logo.svg');
  expect(screen.getByRole('link', { name: 'HireAdda' })).toHaveAttribute('href', '/');
  expect(robot()).not.toBeInTheDocument();
  expect(picture().className).not.toContain('clip-path');
});

it.each(['show', 'calm'] as const)(
  'brings its robot to life over the still one: %s',
  async (how) => {
    await show(<Logo robot={how} href="/candidate" />);
    expect(robot()!.closest('a')).toBe(picture().closest('a'));
    // The still one gives way, and the link is still called by the logo's name
    expect(picture().className).toContain('clip-path');
    expect(screen.getByRole('link', { name: 'HireAdda' })).toHaveAttribute('href', '/candidate');
    // In its everyday clothes
    expect(document.querySelector('[data-moves="tail"]')).not.toBeInTheDocument();
  },
);
