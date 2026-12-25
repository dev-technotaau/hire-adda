/**
 * What a report at /super-admin/conversions is asked about: the period and the
 * one just before it, the device, the source, and whether the visits nobody
 * made count (tracking/real-visits.ts).
 */
import { z } from 'zod';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** A day is India's */
export const TZ = 'Asia/Kolkata';

const instant = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);
const optionalText = (max: number) =>
  z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().max(max).optional());

export const conversionsQuerySchema = z.object({
  from: instant,
  to: instant,
  device: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z.enum(['mobile', 'tablet', 'desktop']).optional()
  ),
  /** A traffic source, as the reports name it (tracking/click-ids.ts sourceOf) */
  source: optionalText(100),
  /** Only the visits someone made (the default), or every visit, automated ones too */
  visits: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['real', 'all']).optional()),
  /** The events tab: one event's daily counts */
  name: optionalText(48),
});
export type ConversionsQuery = z.infer<typeof conversionsQuerySchema>;

export interface ConversionsScope {
  from: Date;
  to: Date;
  /** The same length just before, for the change */
  prevFrom: Date;
  prevTo: Date;
  device: string | null;
  source: string | null;
  visits: 'real' | 'all';
  name: string | null;
}
export type Period = 'now' | 'before';

export function conversionsScopeOf(q: ConversionsQuery, now = new Date()): ConversionsScope {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY_MS);
  const [earlier, b] = from <= to ? [from, to] : [to, from];
  // At most a year and a bit at once
  const a =
    b.getTime() - earlier.getTime() > 400 * DAY_MS ? new Date(b.getTime() - 400 * DAY_MS) : earlier;
  const length = b.getTime() - a.getTime();
  return {
    from: a,
    to: b,
    prevFrom: new Date(a.getTime() - length),
    prevTo: a,
    device: q.device ?? null,
    source: q.source?.trim() || null,
    visits: q.visits ?? 'real',
    name: q.name?.trim() || null,
  };
}

/** The first and last moment of the period asked about, or of the one before it */
export const spanOf = (
  scope: Pick<ConversionsScope, 'from' | 'to' | 'prevFrom' | 'prevTo'>,
  period: Period = 'now'
): [Date, Date] => (period === 'now' ? [scope.from, scope.to] : [scope.prevFrom, scope.prevTo]);
