/** The launch bar and the wishes above the footer without their drawings: an extra, never a condition */
import { act, render, screen } from '@testing-library/react';
import LaunchBar from '../LaunchBar';
import { LaunchProvider } from '../season';
import { WinterMorning } from '../Winter';

jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: jest.fn() }) }));
const mockFetched = jest.fn();
// The file with the drawings can't be fetched: offline, or a release in between
jest.mock('../NewYear', () => {
  mockFetched();
  throw new Error('ChunkLoadError');
});

const draw = async () => {
  jest.useFakeTimers({ now: Date.parse('2026-12-26T10:00:00+05:30') });
  render(
    <LaunchProvider phase="countdown">
      <LaunchBar />
      <WinterMorning />
    </LaunchProvider>,
  );
  await act(() => jest.advanceTimersByTimeAsync(50));
};
const whole = () => {
  expect(screen.getByText('Early access is open')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Sign up free' })).toBeInTheDocument();
  expect(document.querySelectorAll('.launch-digit')[1]).toHaveTextContent('5');
  // In words that everyone sees, the year too
  expect(screen.getByText('Happy New Year')).toHaveTextContent('Happy New Year 2027');
  expect(screen.getByText('2027')).not.toHaveClass('sr-only');
};
afterEach(() => jest.useRealTimers());

it('doesn’t fetch them for someone who saves data', async () => {
  Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  await draw();
  expect(mockFetched).not.toHaveBeenCalled();
  whole();
  Reflect.deleteProperty(navigator, 'connection');
});

it('is whole when they can’t be fetched', async () => {
  await draw();
  expect(mockFetched).toHaveBeenCalled();
  whole();
});
