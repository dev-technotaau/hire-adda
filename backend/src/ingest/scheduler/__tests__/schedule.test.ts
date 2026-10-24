/**
 * Operation schedules (ingest/scheduler/schedule.ts): five-field cron read in
 * IST, run windows that may wrap midnight, "pause until", and the global
 * quiet hours (free-routes §3.13, task 1.25). IST is a fixed +05:30.
 */
import { IngestScheduleType } from '@prisma/client';
import {
  nextCronTime,
  nextRunAfter,
  nextWindowStart,
  outsideQuietHours,
  parseCron,
  withinWindow,
} from '../schedule';

/** A UTC instant from an IST wall-clock time on 22 Oct 2026. */
const ist = (hhmm: string, day = 22) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 9, day, h, m) - 330 * 60_000);
};

const op = (over: Partial<Parameters<typeof nextRunAfter>[0]> = {}) => ({
  scheduleType: IngestScheduleType.INTERVAL,
  intervalMinutes: 60,
  cronExpression: null,
  windowStart: null,
  windowEnd: null,
  pausedUntil: null,
  ...over,
});

describe('parseCron', () => {
  it('reads steps, ranges, lists and names', () => {
    const spec = parseCron('*/15 9-17 1,15 jan-mar mon-fri');
    expect([...spec.minute.values]).toEqual([0, 15, 30, 45]);
    expect([...spec.hour.values]).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect([...spec.dayOfMonth.values]).toEqual([1, 15]);
    expect([...spec.month.values]).toEqual([1, 2, 3]);
    expect([...spec.dayOfWeek.values]).toEqual([1, 2, 3, 4, 5]);
  });

  it('treats 7 as Sunday alone, also at the end of a range', () => {
    expect([...parseCron('0 9 * * 7').dayOfWeek.values]).toEqual([0]);
    expect([...parseCron('0 9 * * 5-7').dayOfWeek.values].sort()).toEqual([0, 5, 6]);
    expect([...parseCron('0 9 * * *').dayOfWeek.values].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('marks only the fields that were restricted', () => {
    const spec = parseCron('30 2 * * *');
    expect(spec.minute.restricted).toBe(true);
    expect(spec.dayOfMonth.restricted).toBe(false);
    expect(spec.dayOfWeek.restricted).toBe(false);
  });

  it.each(['* * * *', '60 * * * *', '* 24 * * *', '*/0 * * * *', 'x * * * *', '5-1 * * * *'])(
    'rejects %s',
    (expression) => {
      expect(() => parseCron(expression)).toThrow();
    }
  );
});

describe('nextCronTime', () => {
  it('finds the next match in IST, strictly after the given time', () => {
    const spec = parseCron('30 2 * * *');
    expect(nextCronTime(spec, ist('05:30')).toISOString()).toBe(ist('02:30', 23).toISOString());
    expect(nextCronTime(spec, ist('02:30', 23)).toISOString()).toBe(ist('02:30', 24).toISOString());
  });

  it('honours the weekday (22 Oct 2026 is a Thursday)', () => {
    const spec = parseCron('0 9 * * mon');
    expect(nextCronTime(spec, ist('10:00')).toISOString()).toBe(ist('09:00', 26).toISOString());
  });

  it('matches either day field when both are restricted', () => {
    // The 1st of the month or any Friday: Friday 23 Oct comes first.
    const spec = parseCron('0 6 1 * fri');
    expect(nextCronTime(spec, ist('07:00')).toISOString()).toBe(ist('06:00', 23).toISOString());
  });
});

describe('run windows', () => {
  it('checks a same-day window', () => {
    expect(withinWindow('01:00', '06:00', ist('02:30'))).toBe(true);
    expect(withinWindow('01:00', '06:00', ist('06:00'))).toBe(false);
    expect(withinWindow('01:00', '06:00', ist('12:00'))).toBe(false);
  });

  it('checks a window that wraps midnight', () => {
    expect(withinWindow('23:00', '06:00', ist('23:30'))).toBe(true);
    expect(withinWindow('23:00', '06:00', ist('05:59'))).toBe(true);
    expect(withinWindow('23:00', '06:00', ist('12:00'))).toBe(false);
  });

  it('treats a missing window as always open', () => {
    expect(withinWindow(null, null, ist('12:00'))).toBe(true);
    expect(withinWindow('01:00', null, ist('12:00'))).toBe(true);
  });

  it('moves a time outside the window to the window start', () => {
    expect(nextWindowStart('01:00', '06:00', ist('12:00')).toISOString()).toBe(
      ist('01:00', 23).toISOString()
    );
    const inside = ist('02:00');
    expect(nextWindowStart('01:00', '06:00', inside)).toBe(inside);
  });
});

describe('nextRunAfter', () => {
  it('adds the interval', () => {
    expect(nextRunAfter(op({ intervalMinutes: 30 }), ist('10:00')).toISOString()).toBe(
      ist('10:30').toISOString()
    );
  });

  it('never schedules sooner than a minute', () => {
    expect(nextRunAfter(op({ intervalMinutes: 0 }), ist('10:00')).toISOString()).toBe(
      ist('10:01').toISOString()
    );
  });

  it('uses the cron expression, and an hour when it is invalid', () => {
    const cron = op({ scheduleType: IngestScheduleType.CRON, cronExpression: '0 */6 * * *' });
    expect(nextRunAfter(cron, ist('10:00')).toISOString()).toBe(ist('12:00').toISOString());
    const broken = op({ scheduleType: IngestScheduleType.CRON, cronExpression: 'nonsense' });
    expect(nextRunAfter(broken, ist('10:00')).toISOString()).toBe(ist('11:00').toISOString());
  });

  it('waits for "pause until", then for the window', () => {
    const paused = op({ pausedUntil: ist('18:00') });
    expect(nextRunAfter(paused, ist('10:00')).toISOString()).toBe(ist('18:00').toISOString());
    const windowed = op({ windowStart: '01:00', windowEnd: '06:00' });
    expect(nextRunAfter(windowed, ist('10:00')).toISOString()).toBe(ist('01:00', 23).toISOString());
  });
});

describe('outsideQuietHours', () => {
  const quiet = { enabled: true, start: '23:00', end: '06:00' };

  it('blocks scheduled starts inside the quiet hours only', () => {
    expect(outsideQuietHours(quiet, ist('02:00'))).toBe(false);
    expect(outsideQuietHours(quiet, ist('12:00'))).toBe(true);
  });

  it('allows everything when quiet hours are off', () => {
    expect(outsideQuietHours({ ...quiet, enabled: false }, ist('02:00'))).toBe(true);
  });
});
