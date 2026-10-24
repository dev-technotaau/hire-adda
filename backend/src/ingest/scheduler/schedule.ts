import { IngestScheduleType, type JobSourceOperation } from '@prisma/client';

/**
 * Operation schedules: intervals, five-field cron in IST, run windows and
 * "pause until" (free-routes §3.13, task 1.25). IST has no daylight saving,
 * so it is a fixed +05:30.
 */

const IST_OFFSET_MS = 330 * 60_000;

const NAMES: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

interface CronField {
  values: Set<number>;
  restricted: boolean;
}

export interface CronSpec {
  minute: CronField;
  hour: CronField;
  dayOfMonth: CronField;
  month: CronField;
  dayOfWeek: CronField;
}

function parseValue(token: string): number {
  const lower = token.toLowerCase();
  if (lower in NAMES) return NAMES[lower];
  const n = Number(token);
  if (!Number.isInteger(n)) throw new Error(`"${token}" is not a number`);
  return n;
}

function parseField(expr: string, min: number, max: number, isDow = false): CronField {
  const values = new Set<number>();
  for (const part of expr.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step < 1) throw new Error(`Invalid step in "${part}"`);
    let lo: number;
    let hi: number;
    if (rangePart === '*') {
      lo = min;
      hi = max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      lo = parseValue(a);
      hi = parseValue(b);
    } else {
      lo = parseValue(rangePart);
      hi = stepPart ? max : lo;
    }
    if (lo < min || hi > max || lo > hi) throw new Error(`"${part}" is out of range ${min}–${max}`);
    // Sunday is 0 or 7: "7" is Sunday alone and "5-7" ends on it (mapping
    // the bounds first turned "7" into every day and dropped Sunday from "5-7").
    for (let v = lo; v <= hi; v += step) values.add(isDow && v === 7 ? 0 : v);
  }
  return { values, restricted: expr !== '*' };
}

/** Parse a five-field cron expression (minute hour day-of-month month day-of-week). */
export function parseCron(expression: string): CronSpec {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new Error('A cron expression has five fields: minute hour day month weekday');
  }
  return {
    minute: parseField(fields[0], 0, 59),
    hour: parseField(fields[1], 0, 23),
    dayOfMonth: parseField(fields[2], 1, 31),
    month: parseField(fields[3], 1, 12),
    dayOfWeek: parseField(fields[4], 0, 7, true),
  };
}

/** The first time strictly after `from` that matches the cron spec, read in IST. */
export function nextCronTime(spec: CronSpec, from: Date): Date {
  // Work on IST wall-clock time held in a UTC Date.
  const t = new Date(from.getTime() + IST_OFFSET_MS);
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  const dayMatches = (d: Date) => {
    const dom = spec.dayOfMonth.values.has(d.getUTCDate());
    const dow = spec.dayOfWeek.values.has(d.getUTCDay());
    if (spec.dayOfMonth.restricted && spec.dayOfWeek.restricted) return dom || dow;
    if (spec.dayOfMonth.restricted) return dom;
    if (spec.dayOfWeek.restricted) return dow;
    return true;
  };
  for (let guard = 0; guard < 500_000; guard++) {
    if (!spec.month.values.has(t.getUTCMonth() + 1)) {
      t.setUTCMonth(t.getUTCMonth() + 1, 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(t)) {
      t.setUTCDate(t.getUTCDate() + 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!spec.hour.values.has(t.getUTCHours())) {
      t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!spec.minute.values.has(t.getUTCMinutes())) {
      t.setUTCMinutes(t.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    return new Date(t.getTime() - IST_OFFSET_MS);
  }
  throw new Error('The cron expression never matches');
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** IST minutes since midnight. */
function istMinutes(at: Date): number {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

/** Whether `at` is inside the window ("HH:mm"–"HH:mm" IST; it may wrap midnight). */
export function withinWindow(
  start: string | null | undefined,
  end: string | null | undefined,
  at: Date
): boolean {
  if (!start || !end) return true;
  const s = minutesOf(start);
  const e = minutesOf(end);
  const m = istMinutes(at);
  return s <= e ? m >= s && m < e : m >= s || m < e;
}

/** The first time at or after `at` that is inside the window. */
export function nextWindowStart(
  start: string | null | undefined,
  end: string | null | undefined,
  at: Date
): Date {
  if (withinWindow(start, end, at) || !start || !end) return at;
  const s = minutesOf(start);
  const m = istMinutes(at);
  const deltaMinutes = (s - m + 24 * 60) % (24 * 60) || 24 * 60;
  const next = new Date(at.getTime() + deltaMinutes * 60_000);
  next.setUTCSeconds(0, 0);
  return next;
}

type ScheduleLike = Pick<
  JobSourceOperation,
  | 'scheduleType'
  | 'intervalMinutes'
  | 'cronExpression'
  | 'windowStart'
  | 'windowEnd'
  | 'pausedUntil'
>;

/** The next run of an operation after `from`, honouring its window and pause. */
export function nextRunAfter(op: ScheduleLike, from: Date): Date {
  let next: Date;
  if (op.scheduleType === IngestScheduleType.CRON && op.cronExpression) {
    try {
      next = nextCronTime(parseCron(op.cronExpression), from);
    } catch {
      next = new Date(from.getTime() + 60 * 60_000);
    }
  } else {
    next = new Date(from.getTime() + Math.max(1, op.intervalMinutes ?? 60) * 60_000);
  }
  if (op.pausedUntil && op.pausedUntil > next) next = op.pausedUntil;
  return nextWindowStart(op.windowStart, op.windowEnd, next);
}

/** The global quiet hours (IST) as a window check: true when runs may start. */
export function outsideQuietHours(
  quiet: { enabled: boolean; start: string; end: string },
  at: Date
): boolean {
  if (!quiet.enabled) return true;
  return !withinWindow(quiet.start, quiet.end, at);
}
