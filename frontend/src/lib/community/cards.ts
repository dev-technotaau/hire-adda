import type { FacetValue, FeedFacets, FeedFilters, FeedSummary } from './api';
import type { CardName } from './card-looks';
import { hasFilter, type FilterKey } from './feed-state';

/**
 * Which of the feed's cards someone sees, and where (docs/community-feed/
 * PLAN.md 5.10). Each card is only shown to people it's for, while what it
 * offers is really there. Staff see none of them, and employers see none
 * that are for job seekers.
 */

/** The Premium features some cards are about (backend config/stage-features.ts) */
export const PREMIUM = {
  /** What the site reads as having Candidate Premium */
  itself: 'feature.candidate_top_visibility',
  interviewQuestions: 'feature.candidate_fresher_toolkit',
  anonymousProfile: 'feature.candidate_anonymous_profile',
} as const;

export interface Viewer {
  kind: 'guest' | 'candidate' | 'employer' | 'staff';
  /** A candidate's career stage, once it's known */
  stage: 'FRESHER' | 'EXPERIENCED' | null;
  /** What a candidate's own plan gives them */
  has: Record<keyof typeof PREMIUM, boolean>;
  /** A candidate could make their profile anonymous, and hasn't yet */
  canBeAnonymous: boolean;
}

export const GUEST: Viewer = {
  kind: 'guest',
  stage: null,
  has: { itself: false, interviewQuestions: false, anonymousProfile: false },
  canBeAnonymous: false,
};

export interface CardFacts {
  viewer: Viewer;
  /** What the Premium plan on sale includes; null: there isn't one */
  onSale: readonly string[] | null;
  /** The feed's numbers; null when they couldn't be read */
  summary: FeedSummary | null;
  /** Open jobs on the whole site; null when it couldn't be read */
  openJobs: number | null;
  /** The feed's filters and their choices. Null on a post's own page. */
  feed: { filters: FeedFilters; facets: FeedFacets | undefined } | null;
}

/** The choices a filter card offers: ones with posts, while the filter isn't set */
export function choicesFor(
  feed: CardFacts['feed'],
  key: FilterKey & keyof FeedFacets,
): FacetValue[] {
  if (!feed || hasFilter(feed.filters, key)) return [];
  return (feed.facets?.[key] ?? []).filter((choice) => choice.count > 0);
}

/** How many posts have a walk-in in the next 7 days, with the filters that are set */
export const walkInsThisWeek = (feed: CardFacts['feed']): number =>
  choicesFor(feed, 'walkIn').find((choice) => choice.value === 'week')?.count ?? 0;

const seeksWork = ({ viewer }: CardFacts) => viewer.kind === 'guest' || viewer.kind === 'candidate';

/** A Premium feature they have, or could get */
const premiumHas = (
  { viewer, onSale }: CardFacts,
  feature: 'interviewQuestions' | 'anonymousProfile',
): boolean => viewer.has[feature] || Boolean(onSale?.includes(PREMIUM[feature]));

const RULES: Record<CardName, (facts: CardFacts) => boolean> = {
  alerts: ({ viewer }) => viewer.kind === 'guest',
  premium: (facts) => seeksWork(facts) && facts.onSale !== null && !facts.viewer.has.itself,
  resume: seeksWork,
  openJobs: (facts) => seeksWork(facts) && (facts.openJobs ?? 0) > 0,
  popular: ({ summary }) =>
    summary !== null && Object.values(summary.popular).some((list) => list.length > 0),
  fakeJobs: () => true,
  channel: seeksWork,
  hiring: ({ viewer }) => viewer.kind === 'guest' || viewer.kind === 'employer',
  pay: (facts) => seeksWork(facts) && choicesFor(facts.feed, 'pay').length > 1,
  walkIns: (facts) => seeksWork(facts) && walkInsThisWeek(facts.feed) > 0,
  workMode: (facts) => seeksWork(facts) && choicesFor(facts.feed, 'workMode').length > 1,
  // Only once the questions are approved and switched on
  interview: (facts) =>
    Boolean(facts.summary?.offers.interviewQuestions) &&
    premiumHas(facts, 'interviewQuestions') &&
    (facts.viewer.kind === 'guest' || facts.viewer.stage === 'FRESHER'),
  anonymous: (facts) =>
    Boolean(facts.summary?.offers.anonymousProfile) &&
    premiumHas(facts, 'anonymousProfile') &&
    (facts.viewer.kind === 'guest' ||
      (facts.viewer.stage === 'EXPERIENCED' && facts.viewer.canBeAnonymous)),
  feedback: ({ feed }) => feed !== null,
};

/** Beside the posts, from the top */
export const RAIL_CARDS = [
  'alerts',
  'premium',
  'resume',
  'openJobs',
  'popular',
  'fakeJobs',
  'channel',
  'hiring',
] as const satisfies readonly CardName[];

/** Between the posts, in order */
export const BETWEEN_CARDS = [
  'alerts',
  'pay',
  'resume',
  'walkIns',
  'premium',
  'workMode',
  'interview',
  'anonymous',
  'feedback',
  'fakeJobs',
  'channel',
  'hiring',
] as const satisfies readonly CardName[];

export type RailCard = (typeof RAIL_CARDS)[number];
export type BetweenCard = (typeof BETWEEN_CARDS)[number];

/** The ones this person sees, in the same order */
export const cardsFor = <T extends CardName>(cards: readonly T[], facts: CardFacts): T[] =>
  facts.viewer.kind === 'staff' ? [] : cards.filter((name) => RULES[name](facts));

/**
 * Where the cards go: one after every so many posts, but never after the
 * last. A page never shows the same one twice, and later pages carry on
 * with the next ones. The keys are positions in the list, from 1.
 */
export function placeCards<T>(
  cards: readonly T[],
  { posts, every, page, size }: { posts: number; every: number; page: number; size: number },
): Map<number, T> {
  const placed = new Map<number, T>();
  if (cards.length === 0) return placed;
  const before = (page - 1) * Math.floor((size - 1) / every);
  for (let n = 0; n < cards.length && (n + 1) * every < posts; n += 1) {
    placed.set((n + 1) * every, cards[(before + n) % cards.length]);
  }
  return placed;
}
