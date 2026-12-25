/** The launch: the moment, the clock, and the script that gives the clock its digits before the page's own code */
import {
  clockOf,
  daysToLaunch,
  digitVariable,
  LAUNCH_AT,
  LAUNCH_BAR_ENDS,
  LAUNCH_CLOSED_KEY,
  LAUNCH_HEAD_SCRIPT,
  phaseAt,
  secondsLeftAt,
} from '../launch';

const at = (time: string) => Date.parse(`${time}+05:30`);

it('is 1 January 2027 at midnight in India, wherever the visitor is', () => {
  expect(new Date(LAUNCH_AT).toISOString()).toBe('2026-12-31T18:30:00.000Z');
  expect(phaseAt(at('2026-12-31T23:59:59'))).toBe('countdown');
  expect(phaseAt(at('2027-01-01T00:00:00'))).toBe('live');
});

it('goes by itself at the end of January', () => {
  expect(phaseAt(LAUNCH_BAR_ENDS - 1)).toBe('live');
  expect(phaseAt(LAUNCH_BAR_ENDS)).toBe('over');
  expect(new Date(LAUNCH_BAR_ENDS).toISOString()).toBe('2027-01-31T18:30:00.000Z');
});

it('counts days, hours, minutes and seconds', () => {
  const clock = (time: string) => clockOf(secondsLeftAt(at(time))).join(':');
  expect(clock('2026-12-26T10:47:39')).toBe('05:13:12:21');
  expect(clock('2026-12-31T00:00:00')).toBe('01:00:00:00');
  expect(clock('2026-12-31T23:59:59')).toBe('00:00:00:01');
  // Half a second before midnight still reads 1, never 0: "live" comes next
  expect(clockOf(secondsLeftAt(LAUNCH_AT - 500)).join(':')).toBe('00:00:00:01');
  expect(secondsLeftAt(LAUNCH_AT + 5_000)).toBe(0);
});

it('counts the days as people say them, by the calendar in India', () => {
  expect(daysToLaunch(at('2026-12-27T00:00:00'))).toBe(5);
  expect(daysToLaunch(at('2026-12-27T23:59:59'))).toBe(5);
  expect(daysToLaunch(at('2026-12-31T21:00:00'))).toBe(1);
  expect(daysToLaunch(at('2027-01-01T00:00:00'))).toBe(0);
  expect(daysToLaunch(at('2027-01-09T00:00:00'))).toBe(0);
});

describe('the script in <head>', () => {
  const html = document.documentElement;
  const run = (now: number) => {
    jest.useFakeTimers({ now });
    new Function(LAUNCH_HEAD_SCRIPT)();
  };
  const digits = () =>
    [0, 1, 2, 3].map((unit) =>
      [0, 1].map((place) => html.style.getPropertyValue(digitVariable(unit, place))).join(''),
    );

  beforeEach(() => {
    html.removeAttribute('style');
    html.removeAttribute('data-launch-bar');
    localStorage.clear();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each(['2026-12-25T18:00:00', '2026-12-29T09:05:07', '2026-12-31T23:59:58'])(
    'gives the digits the page itself will show (%s)',
    (time) => {
      run(at(time));
      const quoted = clockOf(secondsLeftAt(at(time))).map((two) => `"${two[0]}""${two[1]}"`);
      expect(digits()).toEqual(quoted);
      expect(html.hasAttribute('data-launch-bar')).toBe(false);
    },
  );

  it('hides a bar the visitor closed, before it is drawn', () => {
    localStorage.setItem(LAUNCH_CLOSED_KEY, 'countdown');
    run(at('2026-12-26T10:00:00'));
    expect(html.getAttribute('data-launch-bar')).toBe('off');
  });

  it('shows "live" to someone who closed the countdown', () => {
    localStorage.setItem(LAUNCH_CLOSED_KEY, 'countdown');
    run(at('2027-01-01T08:00:00'));
    expect(html.hasAttribute('data-launch-bar')).toBe(false);
  });

  it('hides the bar on a kept copy of a page once its time is over', () => {
    run(LAUNCH_BAR_ENDS + 1);
    expect(html.getAttribute('data-launch-bar')).toBe('off');
  });

  it('still gives the digits when the browser keeps nothing', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    run(at('2026-12-26T10:47:39'));
    expect(digits().join('').replace(/"/g, '')).toBe('05131221');
  });
});
