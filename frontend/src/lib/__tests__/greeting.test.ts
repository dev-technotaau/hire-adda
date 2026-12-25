/** The dashboards' greeting */
import { getGreeting } from '../utils';

const at = (...time: [number, number, number, number]) =>
  jest.useFakeTimers({ now: new Date(...time) });
afterEach(() => jest.useRealTimers());

it('goes by the hour', () => {
  at(2026, 11, 27, 9);
  expect(getGreeting('Asha')).toBe('Good morning, Asha');
  at(2026, 11, 27, 18);
  expect(getGreeting()).toBe('Good evening');
});

it('wishes a happy New Year for the first week of each year', () => {
  at(2027, 0, 1, 0);
  expect(getGreeting('Asha')).toBe('Happy New Year, Asha');
  at(2028, 0, 7, 23);
  expect(getGreeting('Asha')).toBe('Happy New Year, Asha');
  at(2027, 0, 8, 9);
  expect(getGreeting('Asha')).toBe('Good morning, Asha');
});
