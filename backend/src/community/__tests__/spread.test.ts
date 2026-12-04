/**
 * Times for several posts at once (PLAN.md 6.6, 6.7), in India time.
 */
jest.mock('../posts', () => {
  const MIN_LEAD_MS = 5 * 60_000;
  return {
    MIN_LEAD_MS,
    assertScheduleTime: (at: Date, now: Date) => {
      if (at.getTime() < now.getTime() + MIN_LEAD_MS) throw new Error('too soon');
    },
  };
});

import { planTimes, spreadTimes } from '../spread';

/** A moment in India */
const ist = (text: string) => new Date(`${text}:00+05:30`);
const shown = (times: Date[]) =>
  times.map((t) =>
    new Date(t.getTime() + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ')
  );

const hours = { from: '09:00', to: '20:00', gapMinutes: 20 };

describe('spreading posts out', () => {
  it('starts at the time chosen, one after another', () => {
    expect(
      shown(
        spreadTimes(3, { ...hours, start: ist('2026-12-01T10:00'), now: ist('2026-12-01T08:00') })
      )
    ).toEqual(['2026-12-01 10:00', '2026-12-01 10:20', '2026-12-01 10:40']);
  });

  it('carries on the next morning after the last posting hour', () => {
    expect(
      shown(
        spreadTimes(4, { ...hours, start: ist('2026-12-31T19:40'), now: ist('2026-12-31T08:00') })
      )
    ).toEqual(['2026-12-31 19:40', '2026-12-31 20:00', '2027-01-01 09:00', '2027-01-01 09:20']);
  });

  it('waits for the first posting hour', () => {
    expect(
      shown(
        spreadTimes(1, { ...hours, start: ist('2026-12-01T03:00'), now: ist('2026-12-01T02:00') })
      )
    ).toEqual(['2026-12-01 09:00']);
  });

  it('never starts sooner than 5 minutes from now', () => {
    const now = new Date(ist('2026-12-01T11:00').getTime() + 12_345);
    const [first] = spreadTimes(1, { ...hours, start: ist('2026-11-01T10:00'), now });
    expect(shown([first])).toEqual(['2026-12-01 11:06']);
    expect(first.getTime() % 60_000).toBe(0);
  });

  it('refuses posting hours the wrong way round', () => {
    expect(() =>
      spreadTimes(1, { start: new Date(), gapMinutes: 20, from: '20:00', to: '09:00' })
    ).toThrow(/end after they start/);
  });
});

describe('planning times for chosen posts', () => {
  const now = ist('2026-12-01T08:00');
  const posts = [
    { id: 'a', current: ist('2026-12-02T10:00') },
    { id: 'b', current: ist('2026-12-03T10:00') },
  ];

  it('sets one time, or moves each by the same amount', () => {
    const at = ist('2026-12-05T12:00');
    expect(planTimes(posts, { mode: 'SAME', at }, now).map((p) => p.at)).toEqual([at, at]);
    expect(shown(planTimes(posts, { mode: 'SHIFT', minutes: -90 }, now).map((p) => p.at))).toEqual([
      '2026-12-02 08:30',
      '2026-12-03 08:30',
    ]);
  });

  it('can’t move a draft, which has no time yet', () => {
    expect(() =>
      planTimes([{ id: 'a', current: null }], { mode: 'SHIFT', minutes: 30 }, now)
    ).toThrow(/already scheduled/);
  });

  it('keeps the order chosen when spreading', () => {
    const plan = planTimes(
      [posts[1], posts[0]],
      { mode: 'SPREAD', start: ist('2026-12-04T09:00'), ...hours },
      now
    );
    expect(plan.map((p) => p.id)).toEqual(['b', 'a']);
  });
});
