/** The sums behind Insights (docs/community-feed/PLAN.md 6.9). */
import { average, changeOf, DAY_PARTS, daysIn, periodFor, slotsOf, usefulRate } from '../insights';

const none = { from: '', to: '' };

describe('the days shown', () => {
  it('are the last 7, 28 or 90, today included', () => {
    expect(periodFor(none, 7, '2026-12-01')).toEqual({ from: '2026-11-25', to: '2026-12-01' });
    expect(periodFor(none, 28, '2026-12-01')).toEqual({ from: '2026-11-04', to: '2026-12-01' });
    // A made-up number in the address
    expect(periodFor(none, 5000, '2026-12-01')).toEqual({ from: '2026-11-04', to: '2026-12-01' });
  });

  it('are the ones chosen, once there are two that work', () => {
    const chosen = { from: '2026-01-01', to: '2026-01-31' };
    expect(periodFor(chosen, 7)).toEqual(chosen);
    expect(daysIn(chosen)).toBe(31);
    expect(periodFor({ ...chosen, to: '' }, 7)).toBeNull();
    expect(periodFor({ from: '2026-02-01', to: '2026-01-01' }, 7)).toBeNull();
    expect(periodFor({ from: '2025-01-01', to: '2026-01-01' }, 7)).not.toBeNull();
    expect(periodFor({ from: '2024-12-31', to: '2026-01-01' }, 7)).toBeNull();
  });
});

describe('what’s compared', () => {
  it('is how much it changed, when there was something before', () => {
    expect(changeOf(15, 10)).toBe(0.5);
    expect(changeOf(0, 10)).toBe(-1);
    expect(changeOf(5, 0)).toBeNull();
  });

  it('is the share of people who found posts useful, not how many', () => {
    expect(usefulRate({ useful: 3, notUseful: 1 })).toBe(0.75);
    expect(usefulRate({ useful: 0, notUseful: 0 })).toBeNull();
  });
});

describe('the best days and times', () => {
  it('are averages, so a busy time isn’t always the best', () => {
    const time = (weekday: number, hour: number, posts: number, views: number) => ({
      weekday,
      hour,
      posts,
      views,
      contacts: 0,
    });
    const slots = slotsOf([time(1, 9, 2, 100), time(1, 11, 2, 300), time(1, 12, 1, 500)]);
    expect(average(slots.get('1:3'), 'views')).toBe(100);
    expect(average(slots.get('1:4'), 'views')).toBe(500);
    expect(average(slots.get('2:3'), 'views')).toBe(0);
    expect(average(slots.get('1:3'), 'contacts')).toBe(0);
  });

  it('cover the whole day, in parts people can read', () => {
    expect(DAY_PARTS.map((part) => part.label)).toEqual([
      '12 am to 3 am',
      '3 am to 6 am',
      '6 am to 9 am',
      '9 am to 12 pm',
      '12 pm to 3 pm',
      '3 pm to 6 pm',
      '6 pm to 9 pm',
      '9 pm to 12 am',
    ]);
  });
});
