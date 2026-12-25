/**
 * What an Analytics page is made of: the server works out each block and says
 * what it shows; the website draws it (components/analytics-page there) and the
 * downloads write the same blocks to CSV and Excel (export.ts).
 *
 * Words for people: a title, a line saying what is counted, and for a block
 * with nothing in it, why, and what would fill it.
 */
import type { Series } from './measure';

export type Unit =
  | 'count'
  /** 0–100 */
  | 'percent'
  | 'rupees'
  | 'paise'
  | 'hours'
  | 'days'
  | 'seconds'
  /** Out of 100 */
  | 'score'
  /** Out of 5 */
  | 'rating';

export interface Tile {
  key: string;
  label: string;
  /** null: nothing to work it out from (a dash, with the reason in `note`) */
  value: number | null;
  unit?: Unit;
  /** The period before; null when it isn't compared or isn't on record */
  before?: number | null;
  /** Which way is good; left out, a change is only a change */
  good?: 'up' | 'down';
  /** Each bucket of the period, for the little line */
  points?: number[];
  note?: string;
  /** What exactly is counted */
  help?: string;
  href?: string;
}

export interface Empty {
  text: string;
  action?: { label: string; href: string };
}

interface Base {
  key: string;
  title: string;
  /** What is counted, in one line */
  text?: string;
  help?: string;
  link?: { label: string; href: string };
  /** Takes the whole row */
  wide?: boolean;
  empty?: Empty;
}

export interface Row {
  key?: string;
  label: string;
  value: number;
  before?: number | null;
  note?: string;
  href?: string;
  /** A skill on the person's profile or not, a requirement met or not */
  mark?: 'have' | 'missing';
}

export type CellValue = string | number | null;
export interface Column {
  key: string;
  label: string;
  /** A number with its unit; left out, it is text */
  unit?: Unit;
  /** A state shown as a pill, its tone in the row's `<key>Tone` */
  pill?: boolean;
  /** A day or a moment (ISO) */
  date?: boolean;
}

export type Tone = 'good' | 'warning' | 'serious' | 'critical' | 'neutral';

export interface Step {
  key: string;
  tone: Tone;
  title: string;
  text: string;
  action?: { label: string; href: string };
}

export interface PayRow {
  key: string;
  label: string;
  /** Rupees a year */
  low: number;
  median: number;
  high: number;
  /** Where the person's or the job's own pay stands */
  mark?: { label: string; low: number; high?: number };
  note?: string;
}

export type Block =
  | (Base & { kind: 'tiles'; tiles: Tile[] })
  | (Base & {
      kind: 'trend';
      unit?: Unit;
      stacked?: boolean;
      series: Array<{ key: string; label: string; points: number[]; before?: number[] | null }>;
    })
  | (Base & {
      kind: 'bars';
      unit?: Unit;
      valueName: string;
      rows: Row[];
      /** Everything the bars are a share of */
      total?: number;
    })
  | (Base & {
      kind: 'columns';
      unit?: Unit;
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
      /** Monday is 1; India's hours */
      cells: Array<{ dow: number; hour: number; value: number }>;
    })
  | (Base & {
      kind: 'table';
      columns: Column[];
      rows: Array<Record<string, CellValue>>;
    })
  | (Base & { kind: 'steps'; items: Step[] })
  | (Base & { kind: 'pay'; rows: PayRow[] })
  /** Couldn't be worked out this time */
  | (Base & { kind: 'failed' });

export type BlockKind = Block['kind'];

/** A tile from a counted series */
export const tileOf = (
  key: string,
  label: string,
  s: Series,
  rest: Omit<Tile, 'key' | 'label' | 'value' | 'before' | 'points'> = {}
): Tile => ({
  key,
  label,
  value: s.now,
  before: s.before,
  points: s.points,
  good: 'up',
  ...rest,
});

/** A line of a trend from a counted series */
export const lineOf = (key: string, label: string, s: Series) => ({
  key,
  label,
  points: s.points,
  before: s.beforePoints,
});

/** A share in percent, null of nothing */
export const percentOf = (part: number, whole: number): number | null =>
  whole > 0 ? (part / whole) * 100 : null;

export const people = (n: number, one = 'person', many = 'people') =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
/** "1 job", "12 jobs" */
export const many = (n: number, one: string, more = `${one}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : more}`;

/** The commonest first, the rest left out */
export const topRows = (rows: Row[], top = 10): Row[] =>
  [...rows].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, top);

const LABELS = /^[A-Z0-9]+(_[A-Z0-9]+)*$/;
/** "FULL_TIME" as people read it: "Full time" */
export const plain = (value: string): string =>
  LABELS.test(value) ? value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ') : value;
