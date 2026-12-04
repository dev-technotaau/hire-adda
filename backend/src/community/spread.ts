import { AppError } from '../middleware/error';
import { addDays, clockMinutes, indiaDay, indiaMinutes, indiaMoment } from './india-time';
import { assertScheduleTime, MIN_LEAD_MS } from './posts';

/**
 * Times for several posts at once (PLAN.md 6.6, 6.7), in India time whatever
 * the staff member's computer is set to. Scheduled's bulk actions and Bulk
 * Post both use this.
 */

const MINUTE_MS = 60_000;

/** One post after another, so many minutes apart, between two times of day. */
export function spreadTimes(
  count: number,
  opts: {
    start: Date;
    gapMinutes: number;
    /** "09:00" and "20:00": nothing goes out outside these */
    from: string;
    to: string;
    now?: Date;
  }
): Date[] {
  const from = clockMinutes(opts.from);
  const to = clockMinutes(opts.to);
  if (from >= to) {
    throw new AppError('Posting hours must end after they start.', 400, 'COMMUNITY_TIME');
  }
  const gap = Math.max(1, Math.round(opts.gapMinutes)) * MINUTE_MS;
  const earliest = (opts.now ?? new Date()).getTime() + MIN_LEAD_MS;
  // On a whole minute, as the schedule is checked once a minute
  let at = new Date(Math.ceil(Math.max(opts.start.getTime(), earliest) / MINUTE_MS) * MINUTE_MS);
  const times: Date[] = [];
  for (let i = 0; i < count; i++) {
    const day = indiaDay(at);
    const minutes = indiaMinutes(at);
    if (minutes < from) at = indiaMoment(day, from);
    else if (minutes > to) at = indiaMoment(addDays(day, 1), from);
    times.push(at);
    at = new Date(at.getTime() + gap);
  }
  return times;
}

export type SchedulePlan =
  | { mode: 'SAME'; at: Date }
  | { mode: 'SHIFT'; minutes: number }
  | { mode: 'SPREAD'; start: Date; gapMinutes: number; from: string; to: string };

/**
 * When each of some posts would go out. `current` is when each is due now
 * (null for a draft). Nothing is saved: staff see the times first.
 */
export function planTimes(
  posts: ReadonlyArray<{ id: string; current: Date | null }>,
  plan: SchedulePlan,
  now: Date = new Date()
): Array<{ id: string; at: Date }> {
  switch (plan.mode) {
    case 'SAME':
      assertScheduleTime(plan.at, now);
      return posts.map((p) => ({ id: p.id, at: plan.at }));
    case 'SHIFT':
      return posts.map((p) => {
        if (!p.current) {
          throw new AppError(
            'Only posts that are already scheduled can be moved earlier or later.',
            400,
            'COMMUNITY_TIME'
          );
        }
        return { id: p.id, at: new Date(p.current.getTime() + plan.minutes * MINUTE_MS) };
      });
    case 'SPREAD': {
      const times = spreadTimes(posts.length, { ...plan, now });
      return posts.map((p, i) => ({ id: p.id, at: times[i] }));
    }
  }
}
