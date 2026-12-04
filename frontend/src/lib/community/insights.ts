import type {
  InsightsCounts,
  InsightsMetric,
  InsightsSplit,
  Period,
  PostingTime,
} from '@/types/community-insights';
import { addDays, indiaDay } from './india-time';

/** The sums behind the community feed's Insights page (docs/community-feed/PLAN.md 6.9). */

/** The last 7, 28 or 90 days, today included */
export const PRESETS = [7, 28, 90] as const;
export const MAX_DAYS = 366;

const noon = (day: string) => new Date(`${day}T12:00:00Z`).getTime();

export const daysIn = ({ from, to }: Period): number =>
  Math.round((noon(to) - noon(from)) / 86_400_000) + 1;

/**
 * The days to show: the ones chosen, or the last so many. Null while only
 * one has been chosen, they're the wrong way round, or there are too many.
 */
export function periodFor(
  chosen: { from: string; to: string },
  days: number,
  today: string = indiaDay(),
): Period | null {
  if (!chosen.from && !chosen.to) {
    const last = (PRESETS as readonly number[]).includes(days) ? days : 28;
    return { from: addDays(today, 1 - last), to: today };
  }
  if (!chosen.from || !chosen.to || chosen.from > chosen.to) return null;
  return daysIn(chosen) <= MAX_DAYS ? chosen : null;
}

/** How much it changed, as a share of what it was. Null: there was nothing to compare it with. */
export const changeOf = (now: number, before: number): number | null =>
  before > 0 ? (now - before) / before : null;

/** How many of the people who reacted found posts useful. Null: nobody did. */
export function usefulRate({ useful, notUseful }: Pick<InsightsCounts, 'useful' | 'notUseful'>) {
  const all = useful + notUseful;
  return all > 0 ? useful / all : null;
}

/** Each metric that's shown on its own */
export const METRICS: Array<{ value: InsightsMetric; label: string }> = [
  { value: 'views', label: 'Views' },
  { value: 'visitors', label: 'Visitors' },
  { value: 'contacts', label: 'Contact taps' },
  { value: 'shares', label: 'Shares' },
  { value: 'shareOpens', label: 'Opens from shares' },
  { value: 'applies', label: 'Apply clicks' },
  { value: 'links', label: 'Link clicks' },
  { value: 'votes', label: 'Poll votes' },
  { value: 'useful', label: 'Useful' },
  { value: 'notUseful', label: 'Not useful' },
  { value: 'reports', label: 'Reports' },
];

export const SPLITS: Array<{ value: InsightsSplit; label: string }> = [
  { value: 'type', label: 'Type of post' },
  { value: 'place', label: 'Place' },
  { value: 'role', label: 'Role' },
  { value: 'label', label: 'Label' },
  { value: 'source', label: 'Source' },
  { value: 'publisher', label: 'Publisher' },
  { value: 'author', label: 'Who posted it' },
];

// ── The best days and times ───────────────────────────────────────────

/** A day in parts of three hours each: with few posts, single hours would say little */
const PART = 3;
const clock = (hour: number): string => {
  const at = hour % 24;
  return `${at % 12 || 12} ${at < 12 ? 'am' : 'pm'}`;
};
export const DAY_PARTS = Array.from({ length: 24 / PART }, (_, i) => ({
  key: String(i),
  label: `${clock(i * PART)} to ${clock((i + 1) * PART)}`,
}));

export interface Slot {
  posts: number;
  views: number;
  contacts: number;
}

/** Posts by weekday (1: Monday) and part of the day, as "weekday:part" */
export function slotsOf(times: readonly PostingTime[]): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  for (const { weekday, hour, posts, views, contacts } of times) {
    const key = `${weekday}:${Math.floor(hour / PART)}`;
    const slot = slots.get(key) ?? { posts: 0, views: 0, contacts: 0 };
    slots.set(key, {
      posts: slot.posts + posts,
      views: slot.views + views,
      contacts: slot.contacts + contacts,
    });
  }
  return slots;
}

/** For each post published then. With none, it's 0. */
export const average = (slot: Slot | undefined, of: 'views' | 'contacts'): number =>
  slot && slot.posts > 0 ? slot[of] / slot.posts : 0;
