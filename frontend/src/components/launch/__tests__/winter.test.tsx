/** The winter on public and sign-in pages: when, what it covers, and the button that turns it off and on */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import AuthLayout from '@/components/layout/AuthLayout';
import type { LaunchPhase } from '@/lib/launch';
import { LaunchProvider } from '../season';
import { PageSnow, SeasonLogo, WinterCap, WinterMorning } from '../Winter';

const show = async (what: ReactNode, phase: LaunchPhase = 'countdown') => {
  const view = render(<LaunchProvider phase={phase}>{what}</LaunchProvider>);
  // The drawings and the robot arrive a moment later
  await act(async () => {
    await Promise.all([import('../NewYear'), import('@/components/mascot/LogoMascot')]);
  });
  return view;
};
const season = (time: string) => jest.useFakeTimers({ now: Date.parse(`${time}+05:30`) });
const flakes = () => document.querySelector('.pageSnow');
const robot = () => document.querySelector('[data-moves="head"]');
const muffler = () => document.querySelector('[data-moves="tail"]');

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-still-season');
  season('2026-12-26T10:00:00');
  // Nobody asked for less motion
  jest.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: query.includes('no-preference'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the season', () => {
  it('dresses the logo and its robot, who has only its everyday clothes from February on', async () => {
    const { unmount } = await show(<SeasonLogo robot="show" />);
    expect(screen.getByAltText('HireAdda')).toHaveAttribute('src', '/icons/logo-winter.svg');
    expect(muffler()).toBeInTheDocument();
    unmount();
    season('2027-02-01T00:00:00');
    await show(<SeasonLogo robot="show" />, 'over');
    expect(screen.getByAltText('HireAdda')).toHaveAttribute('src', '/icons/logo.svg');
    expect(robot()).toBeInTheDocument();
    expect(muffler()).not.toBeInTheDocument();
  });

  it('leaves the staff portal’s logo in its everyday clothes', async () => {
    await show(<SeasonLogo robot="calm" plain />);
    expect(screen.getByAltText('HireAdda')).toHaveAttribute('src', '/icons/logo.svg');
    expect(robot()).toBeInTheDocument();
    expect(muffler()).not.toBeInTheDocument();
  });

  it('ends for the snow, the caps and the morning too', async () => {
    season('2027-02-01T00:00:00');
    const { container } = await show(
      <>
        <PageSnow underHeader />
        <WinterCap />
        <WinterMorning />
      </>,
      'over',
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the morning above the footer', () => {
  it('keeps its room before the drawing arrives, and wishes everyone in words', async () => {
    const { container } = render(
      <LaunchProvider phase="countdown">
        <WinterMorning />
      </LaunchProvider>,
    );
    const height = () => container.querySelector('section')!.className.match(/h-\[\d+px\]/g);
    const before = height();
    await act(async () => void (await import('../NewYear')));
    expect(height()).toEqual(before);
    expect(screen.getByText(/Happy New Year/)).toHaveTextContent('Happy New Year 2027');
  });
});

describe('snow over a page', () => {
  it('is turned off by its button, and so is all that moves, until it is turned on again', async () => {
    const page = (
      <>
        <SeasonLogo robot="show" />
        <PageSnow underHeader />
      </>
    );
    const { unmount } = await show(page);
    expect(flakes()).toBeInTheDocument();
    expect(robot()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off the animations' }));
    expect(flakes()).not.toBeInTheDocument();
    expect(robot()).not.toBeInTheDocument();
    // The drawings on the page stand from now on (NewYear.module.css)
    expect(document.documentElement).toHaveAttribute('data-still-season');
    // On the next visit too, and the button is there to change their mind
    unmount();
    const next = await show(page);
    expect(flakes()).not.toBeInTheDocument();
    expect(robot()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on the animations' }));
    expect(flakes()).toBeInTheDocument();
    expect(robot()).toBeInTheDocument();
    expect(document.documentElement).not.toHaveAttribute('data-still-season');
    next.unmount();
    await show(page);
    expect(flakes()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn off the animations' })).toBeInTheDocument();
  });

  it('is turned on again in a browser that keeps nothing', async () => {
    const refuse = () => {
      throw new DOMException('Access is denied', 'SecurityError');
    };
    for (const what of ['getItem', 'setItem', 'removeItem'] as const) {
      jest.spyOn(Storage.prototype, what).mockImplementation(refuse);
    }
    await show(<PageSnow underHeader />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off the animations' }));
    expect(flakes()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on the animations' }));
    expect(flakes()).toBeInTheDocument();
  });

  it('stays away from a phone with little memory', async () => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 2, configurable: true });
    await show(
      <>
        <SeasonLogo robot="show" />
        <PageSnow underHeader />
      </>,
    );
    expect(flakes()).not.toBeInTheDocument();
    expect(robot()).not.toBeInTheDocument();
    // Nothing to turn on there
    expect(screen.queryByRole('button', { name: /animations/ })).not.toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'deviceMemory');
  });

  it('melts away by itself; its button stays, for the bar and the morning still move', async () => {
    await show(<PageSnow underHeader />);
    // The fade in, on the box inside, ends first: that isn't the end of the snow
    fireEvent.animationEnd(flakes()!.firstElementChild!);
    expect(flakes()).toBeInTheDocument();
    fireEvent.animationEnd(flakes()!);
    expect(flakes()).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Turn off the animations' });
    fireEvent.click(button);
    expect(document.documentElement).toHaveAttribute('data-still-season');
    expect(button).toHaveAccessibleName('Turn on the animations');
    // On again is all of it: this page gets its snow once more
    fireEvent.click(button);
    expect(flakes()).toBeInTheDocument();
  });

  it('never takes a tap from the page under it', async () => {
    await show(<PageSnow underHeader />);
    expect(flakes()!.closest('.pointer-events-none')).not.toBeNull();
  });

  it('falls behind the form on a sign-in page', async () => {
    await show(
      <AuthLayout>
        <form aria-label="Sign in" />
      </AuthLayout>,
    );
    const snow = flakes()!.closest('.pointer-events-none')!;
    expect(snow.className).not.toMatch(/(^|\s)z-/);
    expect(screen.getByRole('main')).toHaveClass('relative', 'z-10');
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('form'));
  });
});

it('puts snow on a button without a word to a screen reader', async () => {
  const { container } = await show(<WinterCap />);
  expect(container.querySelector('svg')!.closest('[aria-hidden="true"]')).not.toBeNull();
});
