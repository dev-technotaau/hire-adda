import type { FeedSummary } from './api';

/** A number is only shown once there's enough behind it to be worth saying */
const ENOUGH = { postsThisWeek: 10, openRoles: 25, cities: 5 } as const;

/** The feed's numbers, beside its search (docs/community-feed/PLAN.md 5.3): always the real ones */
export function feedNumbers(
  summary: FeedSummary | null,
): Array<{ key: keyof typeof ENOUGH; value: number; label: string }> {
  if (!summary) return [];
  const numbers = [
    { key: 'postsThisWeek' as const, value: summary.postsThisWeek, label: 'posts this week' },
    { key: 'openRoles' as const, value: summary.openRoles, label: 'open roles' },
    { key: 'cities' as const, value: summary.cities, label: 'cities' },
  ];
  return numbers.filter(({ key, value }) => value >= ENOUGH[key]);
}
