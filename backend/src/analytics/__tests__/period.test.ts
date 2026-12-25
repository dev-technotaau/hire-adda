/** The dates an Analytics page is asked about: India's days, both ends counted, compared like with like. */
import {
  analyticsExportSchema,
  analyticsQuerySchema,
  daysBetween,
  MAX_DAYS,
  monthsBefore,
  periodKey,
  periodOf,
  type AnalyticsQuery,
} from '../period';

/** 24 Dec 2026, 11:30 am in India */
const NOW = new Date('2026-12-24T06:00:00Z');
const of = (q: AnalyticsQuery = {}, now = NOW) => periodOf(q, now);
const span = (q: AnalyticsQuery, now = NOW) => {
  const p = of(q, now);
  return [p.firstDay, p.lastDay, p.days];
};

describe('the days', () => {
  it('are the last 30 up to today, unless asked otherwise', () => {
    const p = of();
    expect([p.range, p.firstDay, p.lastDay, p.days]).toEqual([
      '30d',
      '2026-11-25',
      '2026-12-24',
      30,
    ]);
    // From midnight in India to this moment: today was always left out before
    expect(p.from.toISOString()).toBe('2026-11-24T18:30:00.000Z');
    expect(p.to).toEqual(NOW);
  });

  it('change at midnight in India, not in London', () => {
    expect(span({ range: '7d' }, new Date('2026-12-23T18:29:00Z'))).toEqual([
      '2026-12-17',
      '2026-12-23',
      7,
    ]);
    expect(span({ range: '7d' }, new Date('2026-12-23T18:31:00Z'))).toEqual([
      '2026-12-18',
      '2026-12-24',
      7,
    ]);
  });

  it('go by the calendar for months and years', () => {
    expect(span({ range: '90d' })).toEqual(['2026-09-26', '2026-12-24', 90]);
    expect(span({ range: '6m' })).toEqual(['2026-06-25', '2026-12-24', 183]);
    expect(span({ range: '12m' })).toEqual(['2025-12-25', '2026-12-24', 365]);
    expect(span({ range: 'month' })).toEqual(['2026-12-01', '2026-12-24', 24]);
    expect(span({ range: 'last-month' })).toEqual(['2026-11-01', '2026-11-30', 30]);
    expect(span({ range: 'last-month' }, new Date('2027-01-05T06:00:00Z'))).toEqual([
      '2026-12-01',
      '2026-12-31',
      31,
    ]);
    expect(span({ range: 'quarter' })).toEqual(['2026-10-01', '2026-12-24', 85]);
    expect(span({ range: 'quarter' }, new Date('2027-03-31T12:00:00Z'))).toEqual([
      '2027-01-01',
      '2027-03-31',
      90,
    ]);
    expect(span({ range: 'year' })).toEqual(['2026-01-01', '2026-12-24', 358]);
  });

  it('end with the last day whole, once it is over', () => {
    expect(of({ range: 'last-month' }).to.toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });

  it('can be one’s own, in any order, never of the future nor over three years', () => {
    expect(span({ from: '2026-12-01', to: '2026-12-10' })).toEqual([
      '2026-12-01',
      '2026-12-10',
      10,
    ]);
    expect(span({ from: '2026-12-10', to: '2026-12-01' })).toEqual([
      '2026-12-01',
      '2026-12-10',
      10,
    ]);
    expect(span({ from: '2026-12-20', to: '2027-03-01' })).toEqual(['2026-12-20', '2026-12-24', 5]);
    expect(span({ from: '2027-03-01' })).toEqual(['2026-12-24', '2026-12-24', 1]);
    expect(span({ to: '2026-10-30' })).toEqual(['2026-10-01', '2026-10-30', 30]);
    expect(of({ from: '2019-01-01' }).days).toBe(MAX_DAYS);
    // Dates given count, whatever range the address still names
    expect(of({ range: '7d', from: '2026-12-01' }).range).toBe('custom');
  });

  it('know the end of a month', () => {
    expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28');
    expect(monthsBefore('2028-08-31', 6)).toBe('2028-02-29');
    expect(monthsBefore('2026-01-15', 1)).toBe('2025-12-15');
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2);
  });
});

describe('the period before', () => {
  it('is as long, just before, and ends at the same time of its day', () => {
    const { before, to } = of();
    expect([before!.firstDay, before!.lastDay]).toEqual(['2026-10-26', '2026-11-24']);
    expect(before!.from.toISOString()).toBe('2026-10-25T18:30:00.000Z');
    // Half of today against half of a day, not a whole one
    expect(to.getTime() - before!.to.getTime()).toBe(30 * 86_400_000);
  });

  it('can be the same dates a year earlier', () => {
    const { before, shift } = of({ compare: 'year' });
    expect([before!.firstDay, before!.lastDay, shift]).toEqual(['2025-11-25', '2025-12-24', 365]);
    // Over a leap day
    expect(of({ compare: 'year' }, new Date('2028-12-24T06:00:00Z')).before!.firstDay).toBe(
      '2027-11-25'
    );
  });

  it('is never a year earlier for more than a year: the two would overlap', () => {
    const p = of({ from: '2025-06-01', compare: 'year' });
    expect(p.compare).toBe('previous');
    expect(p.before!.lastDay).toBe('2025-05-31');
  });

  it('is nothing when nothing is to be compared', () => {
    expect(of({ compare: 'none' }).before).toBeNull();
  });
});

describe('the charts', () => {
  it('go by days, weeks or months as fits, or as asked', () => {
    expect(of({ range: '30d' }).by).toBe('day');
    expect(of({ range: '90d' }).by).toBe('week');
    expect(of({ range: '12m' }).by).toBe('month');
    expect(of({ range: '12m', by: 'week' }).by).toBe('week');
  });

  it('cover every day, from the Monday or the first of the month they begin in', () => {
    const days = of().buckets;
    expect([days.length, days[0].start, days[29].label]).toEqual([30, '2026-11-25', '24 Dec']);
    const weeks = of({ from: '2026-12-03', to: '2026-12-22', by: 'week' }).buckets;
    expect(weeks).toEqual([
      { start: '2026-11-30', label: '30 Nov – 6 Dec' },
      { start: '2026-12-07', label: '7 – 13 Dec' },
      { start: '2026-12-14', label: '14 – 20 Dec' },
      { start: '2026-12-21', label: '21 – 27 Dec' },
    ]);
    const months = of({ range: '12m' }).buckets;
    expect([months.length, months[0].label, months[12].label]).toEqual([
      13,
      'Dec 2025',
      'Dec 2026',
    ]);
  });
});

describe('the address', () => {
  it('can be typed or old: what isn’t known falls back, it is no error', () => {
    expect(
      analyticsQuerySchema.parse({
        range: 'forever',
        from: '2026-13-45',
        to: '',
        by: 'hour',
        compare: 'x',
        tab: ['a'],
      })
    ).toEqual({});
    expect(
      analyticsQuerySchema.parse({ range: '90d', by: 'week', compare: 'none', tab: 'jobs' })
    ).toEqual({
      range: '90d',
      by: 'week',
      compare: 'none',
      tab: 'jobs',
    });
    expect(analyticsExportSchema.parse({ format: 'exe' }).format).toBe('xlsx');
  });

  it('keeps an answer apart for other days, grouping or comparison', () => {
    const keys = [of(), of({ range: '7d' }), of({ by: 'week' }), of({ compare: 'year' })].map(
      periodKey
    );
    expect(new Set(keys).size).toBe(4);
  });
});
