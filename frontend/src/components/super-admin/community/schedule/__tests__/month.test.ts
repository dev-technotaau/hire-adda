import { dateTimeLabel, fromPicker, indiaDay, toPicker } from '@/lib/community/india-time';
import { timeProblem } from '../../ScheduleDialog';
import { monthDays, monthLabel, monthOf, onDay, readMonth, shiftMonth } from '../month';

/**
 * The calendar's days (docs/community-feed/PLAN.md 6.6). Every one of these
 * is in India time, so none of them use the computer's own time zone.
 */

describe('months', () => {
  it('are whole weeks, from a Monday to a Sunday', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday
    const december = monthDays('2026-12');
    expect(december[0]).toBe('2026-11-30');
    expect(december[december.length - 1]).toBe('2027-01-03');
    expect(december).toHaveLength(35);
    // Four weeks exactly: February 2027 starts on a Monday
    expect(monthDays('2027-02')).toHaveLength(28);
    // Six weeks: August 2026 starts on a Saturday
    expect(monthDays('2026-08')).toHaveLength(42);
    for (const month of ['2026-12', '2027-02', '2028-02', '2026-08']) {
      const days = monthDays(month);
      expect(days.length % 7).toBe(0);
      expect(new Set(days).size).toBe(days.length);
      expect(days).toContain(`${month}-01`);
    }
    expect(monthDays('2028-02')).toContain('2028-02-29');
  });

  it('move across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-11', 14)).toBe('2028-01');
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect(monthOf('2026-12-31')).toBe('2026-12');
  });

  it('read only real months from the address', () => {
    expect(readMonth('2027-03', '2026-11-30')).toBe('2027-03');
    for (const value of ['', '2027-13', '2027-3', 'next', '2027-03-01']) {
      expect(readMonth(value, '2026-11-30')).toBe('2026-11');
    }
  });
});

describe('moving a post to another day', () => {
  it('keeps its time of day in India', () => {
    const at = fromPicker('2026-12-01T09:30') as string;
    expect(at).toBe('2026-12-01T04:00:00.000Z');
    const moved = onDay(at, '2026-12-25');
    expect(toPicker(moved)).toBe('2026-12-25T09:30');
    expect(dateTimeLabel(moved)).toBe('Fri, 25 Dec, 9:30 AM');
  });

  it('counts an early morning as its own day, though it is the day before in UTC', () => {
    const at = fromPicker('2026-12-02T00:15') as string;
    expect(at).toBe('2026-12-01T18:45:00.000Z');
    expect(indiaDay(at)).toBe('2026-12-02');
    expect(toPicker(onDay(at, '2026-12-03'))).toBe('2026-12-03T00:15');
  });

  it('is refused when that time has passed, or is too soon or too far away', () => {
    const now = Date.parse('2026-12-01T04:00:00Z');
    expect(timeProblem('2026-12-01T03:59:00Z', now)).toMatch(/5 minutes/);
    expect(timeProblem('2026-12-01T04:04:00Z', now)).toMatch(/5 minutes/);
    expect(timeProblem('2026-12-01T04:06:00Z', now)).toBeNull();
    expect(timeProblem('2027-12-02T04:00:00Z', now)).toMatch(/within a year/);
    expect(timeProblem(null, now)).toMatch(/Choose/);
  });
});
