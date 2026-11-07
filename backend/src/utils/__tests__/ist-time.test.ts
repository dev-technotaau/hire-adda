/**
 * Times in emails and notices are India time and say so (6 Nov 2026: the
 * password-changed email showed the server's UTC time with no zone).
 */
import { istDate, istTime } from '../ist-time';

describe('istTime', () => {
  it('shows a moment in India time, saying so', () => {
    // 10:32 UTC is 4:02 pm in India. Some ICU versions put a narrow no-break space before "pm".
    expect(istTime(new Date('2026-11-06T10:32:00Z'))).toMatch(/^6 Nov 2026,?\s4:02\spm IST$/i);
  });

  it('crosses midnight into the next Indian day', () => {
    // 20:00 UTC on 6 Nov is 1:30 am on 7 Nov in India
    expect(istTime(new Date('2026-11-06T20:00:00Z'))).toMatch(/^7 Nov 2026,?\s1:30\sam IST$/i);
  });
});

describe('istDate', () => {
  it("gives India's calendar day, not the UTC one", () => {
    // 1:30 am on 7 Nov in India is still 6 Nov in UTC
    expect(istDate(new Date('2026-11-06T20:00:00Z'))).toBe('7 Nov 2026');
    expect(istDate('2026-11-06T10:32:00Z')).toBe('6 Nov 2026');
  });

  it('takes epoch milliseconds and the fields asked for', () => {
    expect(istDate(Date.UTC(2026, 10, 13, 6, 0))).toBe('13 Nov 2026');
    expect(
      istDate('2026-11-06T20:00:00Z', { day: '2-digit', month: 'short', year: 'numeric' })
    ).toBe('07 Nov 2026');
  });

  it('keeps a date-only value on its own day', () => {
    // A report's "2026-10-01" filter is UTC midnight: 5:30 am the same day in India
    expect(istDate('2026-10-01')).toBe('1 Oct 2026');
  });
});
