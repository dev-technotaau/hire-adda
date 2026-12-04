/** How long ago something was, in India time (docs/community-feed/PLAN.md 5.4). */
import { timeAgo } from '../india-time';

/** A time in India on a day in December 2026 */
const at = (day: number, time: string): number =>
  Date.parse(`2026-12-${String(day).padStart(2, '0')}T${time}:00+05:30`);

describe('how long ago', () => {
  const now = at(10, '10:00');

  it.each([
    [now - 20_000, 'Just now'],
    [now - 60_000, '1 min ago'],
    [now - 59 * 60_000, '59 min ago'],
    [now - 60 * 60_000, '1 hour ago'],
    [at(9, '10:30'), '23 hours ago'],
    [at(9, '00:05'), 'Yesterday'],
    // Until 1 Dec 2026, some of these were "1 days ago"
    [at(8, '23:55'), '2 days ago'],
    [at(8, '00:05'), '2 days ago'],
    [at(4, '08:00'), '6 days ago'],
  ])('is counted by the calendar after a day', (time, text) => {
    expect(timeAgo(time, now)).toBe(text);
  });

  it('is the date after a week', () => {
    expect(timeAgo(at(3, '12:00'), now)).toBe('3 Dec');
  });
});
