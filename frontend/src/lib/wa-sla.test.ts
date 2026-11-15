/**
 * The inbox's reply-target timers (lib/wa-sla.ts): which target a wait is
 * measured against, the time left (wall clock, and business hours only), how it
 * reads, and the short duration format.
 */
import { formatSlaSpan, slaSecondsLeft, slaTargetMinutes, slaTone } from './wa-sla';
import type { WaSlaClock } from '@/types/whatsapp';

const clock = (extra: Partial<WaSlaClock> = {}): WaSlaClock => ({
  firstMinutes: 30,
  nextMinutes: 10,
  warnPercent: 80,
  businessHoursOnly: false,
  openNow: true,
  at: '2026-11-16T10:00:00.000Z',
  ...extra,
});
const T0 = Date.parse('2026-11-16T10:00:00.000Z');

describe('slaTargetMinutes', () => {
  it('uses the first-reply target until we have answered, then the next-reply one', () => {
    expect(slaTargetMinutes({ firstResponseAt: null }, clock())).toBe(30);
    expect(slaTargetMinutes({ firstResponseAt: '2026-11-15T09:00:00Z' }, clock())).toBe(10);
  });

  it('starts over with the first-reply target once the chat was reopened after our answer', () => {
    expect(
      slaTargetMinutes(
        { firstResponseAt: '2026-11-15T09:00:00Z', reopenedAt: '2026-11-16T08:00:00Z' },
        clock(),
      ),
    ).toBe(30);
  });
});

describe('slaSecondsLeft', () => {
  const waiting = { awaitingReplySince: '2026-11-16T09:50:00.000Z', firstResponseAt: null };

  it('counts down from when the customer started waiting', () => {
    expect(slaSecondsLeft(waiting, clock(), T0, T0)).toBe(20 * 60);
    expect(slaSecondsLeft(waiting, clock(), T0 + 25 * 60_000, T0)).toBe(-5 * 60);
  });

  it('is null when nobody is waiting or there is no target', () => {
    expect(slaSecondsLeft({ firstResponseAt: null }, clock(), T0, T0)).toBeNull();
    expect(slaSecondsLeft(waiting, clock({ firstMinutes: null }), T0, T0)).toBeNull();
  });

  it('in business hours only, runs on from the server count while open, and stops when closed', () => {
    const conv = { ...waiting, slaElapsedSeconds: 600 };
    const bh = clock({ businessHoursOnly: true });
    expect(slaSecondsLeft(conv, bh, T0 + 60_000, T0)).toBe(30 * 60 - 660);
    expect(slaSecondsLeft(conv, { ...bh, openNow: false }, T0 + 60_000, T0)).toBe(30 * 60 - 600);
  });
});

describe('slaTone', () => {
  it('is due soon past the warning share, and overdue at the target', () => {
    expect(slaTone(10 * 60, 30, 80)).toBe('ok');
    expect(slaTone(5 * 60, 30, 80)).toBe('soon');
    expect(slaTone(0, 30, 80)).toBe('over');
  });
});

describe('formatSlaSpan', () => {
  it('reads short', () => {
    expect(formatSlaSpan(45)).toBe('45s');
    expect(formatSlaSpan(-12 * 60)).toBe('12 min');
    expect(formatSlaSpan(65 * 60)).toBe('1 h 5 min');
    expect(formatSlaSpan(2 * 86_400)).toBe('2 d');
  });
});
