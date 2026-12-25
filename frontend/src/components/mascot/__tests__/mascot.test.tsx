/** The robot as a page steers it: what it is told to do, what it wears, and which way it faces */
import { act, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import LostRobot from '../LostRobot';
import LostRobotScene from '../LostRobotScene';
import Mascot, { type Scene } from '../Mascot';

const part = (name: string) => document.querySelector(`[data-moves="${name}"]`)!;
const moved = (name: string) => part(name).getAttribute('transform') ?? '';
const shows = (name: string) =>
  Number(document.querySelector(`[data-shows="${name}"]`)!.getAttribute('opacity'));
const pass = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  // A blink every 6 seconds
  jest.spyOn(Math, 'random').mockReturnValue(0.9);
  jest
    .spyOn(window, 'matchMedia')
    .mockImplementation((query) => ({ matches: false, media: query }) as MediaQueryList);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('does what the page says, from where it stands', () => {
  const { rerender } = render(<Mascot />);
  pass(2_000);
  expect(moved('footNear')).toBe('');
  rerender(<Mascot act="hurry" />);
  pass(250);
  expect(moved('footNear')).not.toBe('');
  rerender(<Mascot act="announce" />);
  pass(750);
  expect(moved('footNear')).toBe('');
  expect(moved('megaphone')).toContain('rotate(-');
  rerender(<Mascot act="rest" />);
  pass(5_000);
  expect(moved('megaphone')).toBe('');
});

it('plays its opening first, then what the page says', () => {
  const opening: Scene = [
    ['rest', 0.5],
    ['walk', 1],
  ];
  render(<Mascot opening={opening} act="announce" />);
  pass(900);
  expect(moved('footFar')).not.toBe('');
  pass(1_300);
  expect(moved('footFar')).toBe('');
  expect(shows('wide')).toBe(1);
  expect(moved('megaphone')).toContain('rotate(-');
});

it('dresses for the winter only when it is winter', () => {
  const winter = renderToStaticMarkup(<Mascot winter />);
  const usual = renderToStaticMarkup(<Mascot />);
  expect(winter).toContain('data-moves="tail"');
  expect(usual).not.toContain('data-moves="tail"');
  // Its case, tie and megaphone are the same all year
  for (const shape of usual.match(/ d="[^"]+"/g)!.slice(0, 6)) expect(winter).toContain(shape);
});

it('faces left when turned, and still looks at the mouse', () => {
  const { container } = render(<Mascot turned />);
  expect(container.querySelector('svg')).toHaveClass('-scale-x-100');
  act(() => {
    window.dispatchEvent(
      Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: 900, clientY: 0 }),
    );
  });
  pass(1_500);
  // To the right on the screen is behind it: its own left
  expect(moved('eyes')).toContain('translate(-');
});

describe('lost in the fog', () => {
  it('is in the page’s own HTML, for the offline page, and says nothing', () => {
    const html = renderToStaticMarkup(<LostRobotScene />);
    expect(html).toContain('data-moves="head"');
    expect(html.startsWith('<div aria-hidden="true"')).toBe(true);
  });

  it('is fetched only where it is shown, and its room is kept until then', () => {
    // The not-found page goes along with every page: it must not bring the robot
    const html = renderToStaticMarkup(<LostRobot size="list" />);
    expect(html).not.toContain('data-moves');
    expect(html).toContain('h-36');
  });

  it('looks to both sides for a while, then stands still', () => {
    jest.setSystemTime(Date.parse('2027-05-01T10:00:00+05:30'));
    render(<LostRobotScene />);
    const eyes: string[] = [];
    for (let i = 0; i < 60; i++) {
      pass(100);
      eyes.push(moved('eyes'));
    }
    expect(eyes.some((at) => at.startsWith('translate(-'))).toBe(true);
    expect(eyes.some((at) => /^translate\([1-9]/.test(at))).toBe(true);
    pass(11_500);
    // Only the wait for a blink: no clock either, once the winter is over
    expect(jest.getTimerCount()).toBe(1);
  });
});
