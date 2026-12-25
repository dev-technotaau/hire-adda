/** The Analytics pages in words: numbers as people read them, and changes that don't mislead. */
import type { AnalyticsPeriod } from '@/types/analytics-page';
import { changeOf, datesOf, periodSaid, said, shareSaid, shortRupees } from '../words';

describe('a number', () => {
  it('is said in its unit', () => {
    expect(said(39213)).toBe('39,213');
    expect(said(2.18)).toBe('2.2');
    expect(said(38.4, 'percent')).toBe('38%');
    expect(said(119700, 'paise')).toBe('₹1,197');
    expect(said(450000, 'rupees')).toBe('₹4.5 lakh');
    expect(said(25.3, 'seconds')).toBe('25 s');
    expect(said(83, 'seconds')).toBe('1 min 23 s');
    expect(said(1, 'days')).toBe('1 day');
    expect(said(0.4, 'days')).toBe('1 day');
    expect(said(4.25, 'rating')).toBe('4.3');
  });

  it('is never 0% when there were some', () => {
    expect(said(0, 'percent')).toBe('0%');
    expect(said(0.4, 'percent')).toBe('0.4%');
    // 186 of 5,49,710 requests
    expect(shareSaid(186, 549710)).toBe('under 0.1%');
    expect(shareSaid(3, 0)).toBe('');
  });

  it('is short where it is pay', () => {
    expect([shortRupees(45000), shortRupees(400000), shortRupees(12500000)]).toEqual([
      '₹45,000',
      '₹4 lakh',
      '₹1.3 crore',
    ]);
  });
});

describe('a change', () => {
  const of = (value: number | null, before: number | null | undefined, more = {}) =>
    changeOf({ value, before, ...more }, true);

  it('names what it was, not a percentage', () => {
    expect(of(4, 1, { good: 'up' })).toEqual({ direction: 'up', text: 'Up from 1', mood: 'good' });
    expect(of(1, 4, { good: 'up' })).toMatchObject({ text: 'Down from 4', mood: 'bad' });
    expect(of(3, 30, { unit: 'hours', good: 'down' })).toMatchObject({ mood: 'good' });
    // Neither good nor bad news
    expect(of(1, 4)).toMatchObject({ direction: 'down', mood: 'none' });
  });

  it('is none where both read the same', () => {
    expect(of(38.1, 38.4, { unit: 'percent' })).toMatchObject({ text: 'Same as before' });
    expect(of(0, 0)).toMatchObject({ direction: 'same', text: 'None before either' });
  });

  it('says so when the period before isn’t on record', () => {
    expect(of(185, null)).toMatchObject({ text: 'No record of the period before', mood: 'none' });
    expect(of(null, 39900, { unit: 'paise' })).toMatchObject({ text: '₹399 before' });
  });

  it('isn’t given for a figure that isn’t compared', () => {
    expect(of(185, undefined)).toBeNull();
    expect(of(null, null)).toBeNull();
    expect(changeOf({ value: 4, before: 1 }, false)).toBeNull();
  });
});

describe('the days', () => {
  const period = { firstDay: '2026-11-25', lastDay: '2026-12-24' } as AnalyticsPeriod;
  it('are said once a year, twice over New Year', () => {
    expect(datesOf('2026-11-25', '2026-12-24')).toBe('25 Nov – 24 Dec 2026');
    expect(datesOf('2025-12-28', '2026-01-03')).toBe('28 Dec 2025 – 3 Jan 2026');
    expect(datesOf('2026-12-03', '2026-12-03')).toBe('3 Dec 2026');
  });
  it('come with those they are compared with', () => {
    const before = { firstDay: '2026-10-26', lastDay: '2026-11-24' };
    expect(periodSaid({ ...period, before })).toBe(
      '25 Nov – 24 Dec 2026, against 26 Oct – 24 Nov 2026',
    );
    expect(periodSaid({ ...period, before: null })).toBe('25 Nov – 24 Dec 2026');
  });
});
