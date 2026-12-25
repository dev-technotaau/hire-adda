/**
 * The Analytics pages' answer (backend src/analytics): a tab made of blocks,
 * each saying what it is and what it counts. One set of components draws them
 * for candidates, employers and staff (components/analytics-page).
 */
export type AnalyticsAudience = 'candidate' | 'employer' | 'staff';

export type AnalyticsUnit =
  | 'count'
  | 'percent'
  | 'rupees'
  | 'paise'
  | 'hours'
  | 'days'
  | 'seconds'
  | 'score'
  | 'rating';

export type AnalyticsTone = 'good' | 'warning' | 'serious' | 'critical' | 'neutral';

export interface AnalyticsTile {
  key: string;
  label: string;
  /** null: nothing to work it out from */
  value: number | null;
  unit?: AnalyticsUnit;
  before?: number | null;
  /** Which way is good; left out, a change is only a change */
  good?: 'up' | 'down';
  points?: number[];
  note?: string;
  help?: string;
  href?: string;
}

export interface AnalyticsAction {
  label: string;
  href: string;
}

interface Base {
  key: string;
  title: string;
  text?: string;
  help?: string;
  link?: AnalyticsAction;
  wide?: boolean;
  empty?: { text: string; action?: AnalyticsAction };
}

export interface AnalyticsRow {
  key?: string;
  label: string;
  value: number;
  before?: number | null;
  note?: string;
  href?: string;
  mark?: 'have' | 'missing';
}

export type AnalyticsCell = string | number | null;
export interface AnalyticsColumn {
  key: string;
  label: string;
  unit?: AnalyticsUnit;
  /** Drawn as a pill, its tone in the row's `<key>Tone` */
  pill?: boolean;
  /** An ISO moment */
  date?: boolean;
}

export interface AnalyticsStep {
  key: string;
  tone: AnalyticsTone;
  title: string;
  text: string;
  action?: AnalyticsAction;
}

export interface AnalyticsPayRow {
  key: string;
  label: string;
  low: number;
  median: number;
  high: number;
  mark?: { label: string; low: number; high?: number };
  note?: string;
}

export interface AnalyticsSeries {
  key: string;
  label: string;
  points: number[];
  before?: number[] | null;
}

export type AnalyticsBlock =
  | (Base & { kind: 'tiles'; tiles: AnalyticsTile[] })
  | (Base & {
      kind: 'trend';
      unit?: AnalyticsUnit;
      stacked?: boolean;
      series: AnalyticsSeries[];
    })
  | (Base & {
      kind: 'bars';
      unit?: AnalyticsUnit;
      valueName: string;
      rows: AnalyticsRow[];
      total?: number;
    })
  | (Base & {
      kind: 'columns';
      unit?: AnalyticsUnit;
      valueName: string;
      rows: Array<{ label: string; value: number }>;
    })
  | (Base & { kind: 'funnel'; steps: Array<{ label: string; value: number; note?: string }> })
  | (Base & {
      kind: 'split';
      valueName: string;
      parts: Array<{ key: string; label: string; value: number }>;
    })
  | (Base & {
      kind: 'hours';
      valueName: string;
      cells: Array<{ dow: number; hour: number; value: number }>;
    })
  | (Base & {
      kind: 'table';
      columns: AnalyticsColumn[];
      rows: Array<Record<string, AnalyticsCell>>;
    })
  | (Base & { kind: 'steps'; items: AnalyticsStep[] })
  | (Base & { kind: 'pay'; rows: AnalyticsPayRow[] })
  | (Base & { kind: 'failed' });

export type AnalyticsRange =
  | '7d'
  | '30d'
  | '90d'
  | '6m'
  | '12m'
  | 'month'
  | 'last-month'
  | 'quarter'
  | 'year'
  | 'custom';
export type AnalyticsCompare = 'previous' | 'year' | 'none';
export type AnalyticsGroup = 'day' | 'week' | 'month';

export interface AnalyticsPeriod {
  range: AnalyticsRange;
  /** India days, both included */
  firstDay: string;
  lastDay: string;
  days: number;
  by: AnalyticsGroup;
  compare: AnalyticsCompare;
  before: { firstDay: string; lastDay: string } | null;
  buckets: Array<{ start: string; label: string }>;
}

export interface AnalyticsTab {
  tab: string;
  tabs: Array<{ key: string; label: string }>;
  period: AnalyticsPeriod;
  blocks: AnalyticsBlock[];
  at: string;
}

/** Under a dashboard's total: the last 7 days beside the 7 before (null: not on record) */
export interface LastWeek {
  now: number;
  before: number | null;
}

/** What the page asks for; left out, the server's own default */
export interface AnalyticsAsk {
  tab?: string;
  range?: string;
  from?: string;
  to?: string;
  by?: string;
  compare?: string;
}
