import type { FacetValue, FeedFacets, FeedFilters } from '@/lib/community/api';
import { FILTER_KEYS, hasFilter, type FilterKey } from '@/lib/community/feed-state';
import { educationLabel, jobTypeLabel, shiftLabel, workModeLabel } from '@/lib/community/format';
import type { CommunitySort } from '@/lib/community/types';

/** What the feed's filters, choices and sorts are called (docs/community-feed/PLAN.md 5.8). */

export interface FilterSpec {
  title: string;
  /** Several values, one of them, or only on and off */
  kind: 'many' | 'one' | 'flag';
  /** "Any" for one that takes a single value */
  any?: string;
  /** What a chip says before its value, when the value alone isn't clear */
  chip?: string;
  /** Open when the page loads */
  open?: boolean;
}

export const FILTERS: Record<FilterKey, FilterSpec> = {
  type: { title: 'Type of post', kind: 'one', any: 'All posts', open: true },
  place: { title: 'Place', kind: 'many', open: true },
  role: { title: 'Role', kind: 'many', open: true },
  experience: { title: 'Your experience', kind: 'many', chip: 'Experience', open: true },
  pay: { title: 'Pay', kind: 'one', any: 'Any pay', chip: 'Pay', open: true },
  walkIn: { title: 'Walk-in', kind: 'one', any: 'All posts', chip: 'Walk-in', open: true },
  posted: { title: 'Date posted', kind: 'one', any: 'Any time', chip: 'Posted', open: true },
  jobType: { title: 'Job type', kind: 'many' },
  workMode: { title: 'Work mode', kind: 'many' },
  shift: { title: 'Shift', kind: 'many' },
  education: { title: 'Education', kind: 'many' },
  industry: { title: 'Industry', kind: 'many' },
  label: { title: 'Label', kind: 'many' },
  tag: { title: 'Hashtag', kind: 'many' },
  contact: { title: 'Ways to make contact', kind: 'many', chip: 'Contact' },
  media: { title: 'Photos and videos', kind: 'flag' },
  publisher: { title: 'Publisher', kind: 'many', chip: 'From' },
  closed: { title: 'Closed posts', kind: 'flag' },
};

const ENUM_NAMES: Partial<Record<FilterKey, (value: string) => string>> = {
  jobType: jobTypeLabel,
  workMode: workModeLabel,
  shift: shiftLabel,
  education: educationLabel,
};

/** What a choice is called, when the API didn't say (nothing matches it now) */
const FALLBACK: Partial<Record<FilterKey, Record<string, string>>> = {
  type: { REQUIREMENT: 'Requirements', SOCIAL: 'Other posts' },
  walkIn: { today: 'Today', week: 'In the next 7 days', any: 'Any walk-in' },
  posted: { today: 'Today', 3: 'Last 3 days', 7: 'Last 7 days', 30: 'Last 30 days' },
  contact: { call: 'Call', whatsapp: 'WhatsApp', email: 'Email', apply: 'Apply link' },
  media: { 1: 'With photos or videos' },
  closed: { 1: 'Closed posts too' },
};

/** "₹15,000+ a month", "₹5 LPA+" (the API's words, backend community/feed.ts) */
const payName = (year: number): string =>
  year < 500_000
    ? `₹${Math.round(year / 12).toLocaleString('en-IN')}+ a month`
    : `₹${Math.round(year / 10_000) / 10} LPA+`;

export function choiceName(
  key: FilterKey,
  value: string,
  choices: readonly FacetValue[] = [],
): string {
  const named = ENUM_NAMES[key]?.(value);
  if (named) return named;
  const found = choices.find((c) => c.value === value)?.label ?? FALLBACK[key]?.[value];
  if (key === 'tag') return `#${found ?? value}`;
  if (found) return found;
  if (key === 'pay') return payName(Number(value));
  if (key === 'experience') {
    if (value === 'FRESHER') return 'Freshers';
    return `${value} ${value === '1' ? 'year' : 'years'}`;
  }
  // A role's value has its title's case and punctuation set aside
  return key === 'role' ? value.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : value;
}

/** A filter's values now, as text */
export function chosenValues(filters: FeedFilters, key: FilterKey): string[] {
  const value = filters[key];
  if (Array.isArray(value)) return value;
  if (value === true) return ['1'];
  return value ? [String(value)] : [];
}

/** A filter's choices: the API's, and any that are chosen but match nothing now. */
export function choicesOf(
  key: FilterKey,
  filters: FeedFilters,
  facets: FeedFacets | undefined,
): FacetValue[] {
  const found = facets?.[key] ?? [];
  const missing = chosenValues(filters, key).filter(
    (value) => !found.some((c) => c.value === value),
  );
  return [
    ...found.map((c) => ({ ...c, label: choiceName(key, c.value, found) })),
    ...missing.map((value) => ({ value, label: choiceName(key, value), count: 0 })),
  ];
}

export interface FilterChip {
  key: FilterKey;
  value: string;
  text: string;
}

/** Every chosen filter, as a chip that takes it off */
export function chipsOf(filters: FeedFilters, facets: FeedFacets | undefined): FilterChip[] {
  return FILTER_KEYS.filter((key) => hasFilter(filters, key)).flatMap((key) =>
    chosenValues(filters, key).map((value) => {
      const name = choiceName(key, value, facets?.[key]);
      const before = FILTERS[key].chip;
      return { key, value, text: before ? `${before}: ${name}` : name };
    }),
  );
}

export const SORT_NAMES: Record<CommunitySort, string> = {
  newest: 'Newest',
  trending: 'Trending',
  useful: 'Most useful',
  shared: 'Most shared',
  viewed: 'Most viewed',
  closing: 'Closing soon',
};
