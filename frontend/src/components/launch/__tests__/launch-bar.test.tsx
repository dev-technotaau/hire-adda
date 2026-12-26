/** The launch bar: its clock, the switch at midnight, closing it, and where its button leads */
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server.edge';
import { useAuthStore } from '@/store/auth.store';
import { LAUNCH_CLOSED_KEY, type LaunchPhase } from '@/lib/launch';
import LaunchBar from '../LaunchBar';
import { LaunchProvider } from '../season';

jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: jest.fn() }) }));

const html = document.documentElement;
const setNow = (time: string) => jest.useFakeTimers({ now: Date.parse(`${time}+05:30`) });
const page = (phase: LaunchPhase = 'countdown') => (
  <LaunchProvider phase={phase}>
    <LaunchBar />
  </LaunchProvider>
);
/** The clock's digits, unit by unit */
const clock = () =>
  [...document.querySelectorAll('.launch-digit')]
    .map((d) => d.textContent)
    .join('')
    .replace(/(..)(?=.)/g, '$1:');
/** As a new page load starts */
const newLoad = () => html.removeAttribute('data-launch-bar');

beforeEach(() => {
  localStorage.clear();
  newLoad();
  useAuthStore.setState({ user: null });
});
afterEach(() => jest.useRealTimers());

it('counts down, a second at a time', () => {
  setNow('2026-12-26T10:47:39');
  render(page());
  expect(clock()).toBe('05:13:12:21');
  act(() => jest.advanceTimersByTime(1_000));
  expect(clock()).toBe('05:13:12:20');
  act(() => jest.advanceTimersByTime(21_000));
  expect(clock()).toBe('05:13:11:59');
  expect(screen.getByText('Early access is open')).toBeInTheDocument();
});

it('stays while the page scrolls: its drawings rest, its clock runs on', () => {
  setNow('2026-12-26T10:47:39');
  render(page());
  const bar = screen.getByRole('region', { name: 'Hire Adda launch' });
  const scrollTo = (y: number) =>
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    });
  expect(bar).not.toHaveAttribute('data-resting');
  scrollTo(600);
  expect(bar).toHaveAttribute('data-resting');
  act(() => jest.advanceTimersByTime(1_000));
  expect(clock()).toBe('05:13:12:20');
  // A digit that rolls in would stand unseen on its first frame, paused with the drawings
  const styles = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
  expect(styles).toMatch(/\.launch-bar\[data-resting\] \.launch-digit \* \{\s*animation: none;/);
  scrollTo(0);
  expect(bar).not.toHaveAttribute('data-resting');
});

it('turns into "Hire Adda is live!" by itself at midnight in India', () => {
  setNow('2026-12-31T23:59:58');
  render(page());
  act(() => jest.advanceTimersByTime(1_000));
  expect(clock()).toBe('00:00:00:01');
  expect(screen.queryByText('Hire Adda is live!')).not.toBeInTheDocument();
  act(() => jest.advanceTimersByTime(1_000));
  expect(screen.getByText('Hire Adda is live!')).toBeInTheDocument();
  expect(screen.queryByText('Early access is open')).not.toBeInTheDocument();
  // Nothing left to count
  expect(jest.getTimerCount()).toBe(0);
});

it('shows no seconds on phones, and says so in words for the last minute', () => {
  setNow('2026-12-31T23:59:00');
  render(page());
  const secs = screen.getByText('Secs').parentElement!.parentElement!;
  expect(secs).toHaveClass('max-sm:hidden');
  expect(screen.queryByText('under a minute')).not.toBeInTheDocument();
  act(() => jest.advanceTimersByTime(1_000));
  expect(screen.getByText('under a minute')).toHaveClass('sm:hidden');
});

it('leads visitors to sign up, and someone signed in to their dashboard', () => {
  setNow('2026-12-26T10:00:00');
  const { rerender } = render(page());
  expect(screen.getByRole('link', { name: 'Sign up free' })).toHaveAttribute(
    'href',
    '/auth/register',
  );
  act(() => useAuthStore.setState({ user: { role: 'EMPLOYER' } as never }));
  rerender(page());
  expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/employer');
});

it('tells screen readers the date instead of a clock that never stops', () => {
  setNow('2026-12-26T10:00:00');
  render(page());
  expect(screen.getByText(/officially launches on 1 January 2027/)).toBeInTheDocument();
  expect(document.querySelector('.launch-digit')!.closest('[aria-hidden="true"]')).not.toBeNull();
});

describe('closing it', () => {
  const close = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close the launch announcement' }));
    act(() => jest.advanceTimersByTime(300));
  };

  it('keeps it closed on this page, the next ones and later visits', () => {
    setNow('2026-12-26T10:00:00');
    const { container, unmount } = render(page());
    close();
    expect(container).toBeEmptyDOMElement();
    expect(localStorage.getItem(LAUNCH_CLOSED_KEY)).toBe('countdown');
    unmount();
    newLoad();
    expect(render(page()).container).toBeEmptyDOMElement();
  });

  it('comes back once to say Hire Adda is live, on the next visit', () => {
    setNow('2026-12-31T23:00:00');
    render(page());
    close();
    // Not into the page they are reading at midnight: the styles keep it out
    expect(html).toHaveAttribute('data-launch-bar', 'off');

    newLoad();
    setNow('2027-01-01T09:00:00');
    render(page('live'));
    expect(screen.getByText('Hire Adda is live!')).toBeInTheDocument();
    close();
    expect(screen.queryByText('Hire Adda is live!')).not.toBeInTheDocument();
    expect(localStorage.getItem(LAUNCH_CLOSED_KEY)).toBe('live');
  });
});

it('is gone from February on', () => {
  setNow('2027-02-01T00:00:00');
  expect(render(page('over')).container).toBeEmptyDOMElement();
});

describe('a page drawn on the server', () => {
  /** What the server sends: no clock of its own, so a kept copy of the page is never wrong */
  const drawn = (phase: LaunchPhase): string => renderToString(page(phase));
  let root: Root | undefined;
  afterEach(() => act(() => root?.unmount()));

  const takeOver = async (phase: LaunchPhase) => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    box.innerHTML = drawn(phase);
    const empty = [...box.querySelectorAll('.launch-digit')].every(
      (d) => d.childNodes.length === 0,
    );
    const mismatch = jest.fn();
    await act(async () => {
      root = hydrateRoot(box, page(phase), { onRecoverableError: mismatch });
    });
    return { box, empty, mismatch };
  };

  it('has empty digits, which the browser fills without redrawing the page', async () => {
    setNow('2026-12-26T10:47:39');
    const { empty, mismatch } = await takeOver('countdown');
    expect(empty).toBe(true);
    expect(mismatch).not.toHaveBeenCalled();
    expect(clock()).toBe('05:13:12:21');
    // The digits appear; they don't roll in on every page load
    expect(document.querySelector('.community-roll-in')).toBeNull();
    act(() => jest.advanceTimersByTime(1_000));
    expect(document.querySelectorAll('.community-roll-in')).toHaveLength(1);
  });

  it('kept from before midnight turns live as soon as the page starts', async () => {
    setNow('2027-01-01T00:20:00');
    const { box, mismatch } = await takeOver('countdown');
    expect(mismatch).not.toHaveBeenCalled();
    expect(box).toHaveTextContent('Hire Adda is live!');
  });
});

describe('its New Year’s night', () => {
  /** The drawings arrive a moment after the bar */
  const arrive = () => act(async () => void (await import('../NewYear')));

  it('comes after the bar, and says nothing to a screen reader', async () => {
    setNow('2026-12-26T10:00:00');
    const { container } = render(page());
    const words = () =>
      [...container.querySelectorAll('p, a, button')].map((e) => e.textContent).join('|');
    const before = words();
    await arrive();
    expect(container.querySelectorAll('svg[viewBox="0 0 64 62"]')).toHaveLength(1);
    expect(words()).toBe(before);
    for (const drawing of container.querySelectorAll('svg')) {
      expect(drawing.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('never takes a tap meant for the button under it', async () => {
    setNow('2026-12-26T10:00:00');
    const { container } = render(page());
    await arrive();
    const snow = container
      .querySelector('a')!
      .parentElement!.querySelector('svg[viewBox="0 0 100 12"]');
    expect(snow).toHaveClass('pointer-events-none');
  });
});

// Last: what it closes stays closed until the page is loaded again
it('closes for this page load in a browser that keeps nothing', () => {
  setNow('2027-01-02T10:00:00');
  const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const { container } = render(page('live'));
  fireEvent.click(screen.getByRole('button', { name: 'Close the launch announcement' }));
  act(() => jest.advanceTimersByTime(300));
  expect(container).toBeEmptyDOMElement();
  blocked.mockRestore();
});
