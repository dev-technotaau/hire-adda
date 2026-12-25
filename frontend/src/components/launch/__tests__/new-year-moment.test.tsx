/** Fireworks at midnight for whoever is here, confetti on a later first visit, and never twice */
import { act, render } from '@testing-library/react';
import NewYearMoment from '../NewYearMoment';
import { LaunchProvider } from '../season';

const mockStop = jest.fn();
const mockCelebrate = jest.fn<() => void, [string]>(() => mockStop);
jest.mock('../celebrate', () => ({ celebrate: (kind: string) => mockCelebrate(kind) }));

const visit = (time: string) => {
  jest.useFakeTimers({ now: Date.parse(`${time}+05:30`) });
  return render(
    <LaunchProvider phase="countdown">
      <NewYearMoment />
    </LaunchProvider>,
  );
};
const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const tab = (state: 'visible' | 'hidden') =>
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });

beforeEach(() => {
  localStorage.clear();
  mockCelebrate.mockClear();
  mockStop.mockClear();
  tab('visible');
});
afterEach(() => jest.useRealTimers());

it('lights the sky at midnight for someone who is on the page', async () => {
  visit('2026-12-31T23:59:57');
  await pass(2_500);
  expect(mockCelebrate).not.toHaveBeenCalled();
  await pass(1_000);
  expect(mockCelebrate).toHaveBeenCalledTimes(1);
  expect(mockCelebrate).toHaveBeenCalledWith('fireworks');
});

it('greets a first visit in January, once', async () => {
  const { unmount } = visit('2027-01-04T18:00:00');
  await pass(2_000);
  expect(mockCelebrate).toHaveBeenCalledTimes(1);
  expect(mockCelebrate).toHaveBeenCalledWith('greeting');
  unmount();
  // Leaving the page ends it
  expect(mockStop).toHaveBeenCalled();
  visit('2027-01-05T09:00:00');
  await pass(2_000);
  expect(mockCelebrate).toHaveBeenCalledTimes(1);
});

it('waits for someone whose tab is behind another one', async () => {
  tab('hidden');
  visit('2026-12-31T23:59:58');
  await pass(5_000);
  expect(mockCelebrate).not.toHaveBeenCalled();
  tab('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(2_000);
  expect(mockCelebrate).toHaveBeenCalledTimes(1);
});
