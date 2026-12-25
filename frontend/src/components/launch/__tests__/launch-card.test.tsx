/** The launch on a dashboard: the days left, the one thing it asks, and closing it */
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { phaseAt } from '@/lib/launch';
import LaunchCard from '../LaunchCard';
import { LaunchProvider } from '../season';

function MockRobot() {
  return <i data-testid="robot" />;
}
jest.mock('next/dynamic', () => () => MockRobot);

const ASKS: ComponentProps<typeof LaunchCard> = {
  countdown: { text: 'Finish your profile now.', label: 'Finish your profile', href: '/profile' },
  live: { text: 'Post your first job of 2027.', label: 'Post a job', href: '/post' },
};
const show = (time: string, asks = ASKS) => {
  const now = Date.parse(`${time}+05:30`);
  jest.useFakeTimers({ now });
  return render(
    <LaunchProvider phase={phaseAt(now)}>
      <LaunchCard {...asks} />
    </LaunchProvider>,
  );
};
beforeEach(() => localStorage.clear());
afterEach(() => jest.useRealTimers());

it('says how many days are left, and what to do with them', () => {
  show('2026-12-27T10:00:00');
  expect(screen.getByRole('region')).toHaveTextContent('5days to go');
  expect(screen.getByRole('heading')).toHaveTextContent('Our launch is on 1 January 2027');
  expect(screen.getByRole('link', { name: 'Finish your profile' })).toHaveAttribute(
    'href',
    '/profile',
  );
});

it('knows New Year’s Eve, and the New Year', () => {
  const { unmount } = show('2026-12-31T20:00:00');
  expect(screen.getByRole('heading')).toHaveTextContent('We launch tonight at midnight');
  unmount();
  show('2027-01-03T10:00:00');
  expect(screen.getByRole('heading')).toHaveTextContent('We’re live. Happy New Year!');
  expect(screen.getByRole('link', { name: 'Post a job' })).toBeInTheDocument();
  expect(screen.getByTestId('robot')).toBeInTheDocument();
});

it('isn’t there with nothing to ask, or after January', () => {
  const { container, unmount } = show('2026-12-27T10:00:00', { countdown: null, live: null });
  expect(container).toBeEmptyDOMElement();
  unmount();
  expect(show('2027-02-01T00:00:00').container).toBeEmptyDOMElement();
});

it('stays closed, but closing it before the launch leaves the one in January', () => {
  const { container, unmount } = show('2026-12-27T10:00:00');
  fireEvent.click(screen.getByRole('button', { name: /^Close/ }));
  expect(container).toBeEmptyDOMElement();
  unmount();
  const again = show('2026-12-28T10:00:00');
  expect(again.container).toBeEmptyDOMElement();
  again.unmount();
  show('2027-01-01T10:00:00');
  expect(screen.getByRole('region')).toBeInTheDocument();
});
