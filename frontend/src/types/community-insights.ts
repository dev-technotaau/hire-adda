import type { PostStatus } from './community-admin';

/** The community feed's Insights (backend src/community/insights.ts; PLAN.md 6.9). */

export type InsightsMetric =
  | 'views'
  | 'visitors'
  | 'contacts'
  | 'calls'
  | 'whatsapps'
  | 'emails'
  | 'applies'
  | 'links'
  | 'shares'
  | 'shareOpens'
  | 'votes'
  | 'useful'
  | 'notUseful'
  | 'reports';

export type InsightsCounts = Record<InsightsMetric, number>;

/** Two days in India, and everything between them */
export interface Period {
  from: string;
  to: string;
}

export interface InsightsTotals extends InsightsCounts {
  posts: number;
  /** Answers to "How useful is this feed?": not, somewhat and very useful */
  feedback: [number, number, number];
}

export interface InsightsDay extends InsightsCounts {
  day: string;
  posts: number;
}

/** Posts published at one time of the week, and how they did in their first 3 days altogether */
export interface PostingTime {
  /** 1: Monday, to 7: Sunday */
  weekday: number;
  hour: number;
  posts: number;
  views: number;
  contacts: number;
}

export interface Insights {
  period: Period;
  before: Period;
  totals: InsightsTotals;
  totalsBefore: InsightsTotals;
  days: InsightsDay[];
  daysBefore: InsightsDay[];
  times: PostingTime[];
}

export interface InsightsPost extends InsightsCounts {
  id: string;
  number: number;
  headline: string;
  type: 'SOCIAL' | 'REQUIREMENT';
  status: PostStatus;
  publishedAt: string | null;
}

export interface InsightsPosts {
  rows: InsightsPost[];
  total: number;
  page: number;
  pageSize: number;
}

export type InsightsSplit = 'type' | 'place' | 'role' | 'label' | 'source' | 'publisher' | 'author';

export interface SplitRow extends InsightsCounts {
  key: string;
  label: string;
  /** Posts in the group that were seen on those days */
  posts: number;
}
