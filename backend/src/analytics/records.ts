/**
 * When the records that are younger than the site begin (24 Dec 2026). A
 * period before that is no "0": "up 4100%" would only say that we began to
 * keep them in between.
 */
import { prisma } from '../config/prisma';
import type { Period } from './period';

/**
 * Until 25 Dec 2026 most openings of a profile were lost (the pages sent the
 * profile's id where the account's was needed), and nothing noted that an
 * application had been looked at.
 */
const KEPT_PROPERLY = new Date('2026-12-24T18:30:00Z');

const FIXED = { profileViews: KEPT_PROPERLY, looks: KEPT_PROPERLY } as const;
type Table = 'visits' | 'searches' | 'events' | 'leads' | 'agents';
export type RecordKind = Table | keyof typeof FIXED;

const HOLD_MS = 10 * 60_000;
let held: { at: number; dates: Promise<Record<Table, Date | null>> } | null = null;

/** Each table's first row; asked once in ten minutes on a pod, it only moves with the retention */
function firstRows(now = Date.now()): Promise<Record<Table, Date | null>> {
  if (held && now - held.at < HOLD_MS) return held.dates;
  const dates = prisma.$queryRaw<Array<Record<Table, Date | null>>>`
    SELECT (SELECT MIN(v."createdAt") FROM "PageView" v) AS "visits",
           (SELECT MIN(s."createdAt") FROM "SearchEvent" s) AS "searches",
           (SELECT MIN(e."createdAt") FROM "TrackingEvent" e) AS "events",
           (SELECT MIN(l."firstAt") FROM "ExternalApplyLead" l) AS "leads",
           (SELECT MIN(a."at") FROM "AgentEvent" a) AS "agents"`.then(
    ([row]) => row ?? { visits: null, searches: null, events: null, leads: null, agents: null }
  );
  held = { at: now, dates };
  // A failure isn't held: the next to ask tries again
  dates.catch(() => {
    held = null;
  });
  return dates;
}

/** When a kind of record begins; null when there is none yet */
export async function recordsBegan(kind: RecordKind): Promise<Date | null> {
  return kind in FIXED ? FIXED[kind as keyof typeof FIXED] : (await firstRows())[kind as Table];
}

/** Several of them, for `measure`'s `recordsSince` */
export async function recordsOf<K extends string>(
  kinds: Partial<Record<K, RecordKind>>
): Promise<Partial<Record<K, Date | null>>> {
  const entries = Object.entries(kinds) as Array<[K, RecordKind]>;
  return Object.fromEntries(
    await Promise.all(entries.map(async ([k, kind]) => [k, await recordsBegan(kind)] as const))
  ) as Partial<Record<K, Date | null>>;
}

export const covers = (p: Period, since: Date | null): boolean =>
  p.before !== null && since !== null && since <= p.before.from;

/** The period, without the one before it where that isn't whole on record */
export async function onRecord(p: Period, kind: RecordKind): Promise<Period> {
  return p.before && !covers(p, await recordsBegan(kind)) ? { ...p, before: null } : p;
}
