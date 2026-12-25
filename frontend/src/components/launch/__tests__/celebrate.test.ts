/** What bursts over the page, for how long, and that it can be stopped */
import confetti from 'canvas-confetti';
import { celebrate } from '../celebrate';

jest.mock('canvas-confetti', () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), { reset: jest.fn() }),
}));
const mockBurst = confetti as unknown as jest.Mock & { reset: jest.Mock };

beforeEach(() => {
  jest.useFakeTimers();
  mockBurst.mockClear();
  mockBurst.reset.mockClear();
});
afterEach(() => jest.useRealTimers());

it('greets from both sides in half a second', () => {
  celebrate('greeting');
  jest.advanceTimersByTime(500);
  expect(mockBurst).toHaveBeenCalledTimes(4);
  jest.advanceTimersByTime(10_000);
  expect(mockBurst).toHaveBeenCalledTimes(4);
});

it('lights fireworks for eight seconds, closer together towards the end', () => {
  celebrate('fireworks');
  jest.advanceTimersByTime(4_000);
  const early = mockBurst.mock.calls.length;
  jest.advanceTimersByTime(4_000);
  expect(mockBurst.mock.calls.length - early).toBeGreaterThan(early);
  const all = mockBurst.mock.calls.length;
  jest.advanceTimersByTime(10_000);
  expect(mockBurst).toHaveBeenCalledTimes(all);
});

it('keeps still for someone who asked for less motion', () => {
  celebrate('fireworks');
  jest.advanceTimersByTime(8_000);
  for (const [options] of mockBurst.mock.calls) {
    expect(options).toMatchObject({ disableForReducedMotion: true });
  }
});

it('stops when its page is left', () => {
  const stop = celebrate('fireworks');
  jest.advanceTimersByTime(1_000);
  const before = mockBurst.mock.calls.length;
  stop();
  jest.advanceTimersByTime(10_000);
  expect(mockBurst).toHaveBeenCalledTimes(before);
  expect(mockBurst.reset).toHaveBeenCalled();
});
