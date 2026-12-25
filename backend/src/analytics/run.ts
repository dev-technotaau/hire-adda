/**
 * An Analytics page's answer: one tab at a time, each block worked out for
 * someone who may see it, and failing alone.
 */
import type { Block } from './blocks';
import { inLane, logFailure, shared, type Lane } from './parts';
import { periodKey, type Period } from './period';

export interface Part<C> {
  key: string;
  /** Named when it couldn't be worked out */
  title: string;
  can?: (c: C) => boolean | Promise<boolean>;
  /**
   * The same for everyone who may see it: kept for so many seconds. Left out,
   * it is one person's or company's own and worked out each time.
   */
  keep?: number;
  /** null: nothing to say to this person */
  load: (c: C, p: Period) => Promise<Block | Block[] | null>;
}

export interface Tab<C> {
  key: string;
  label: string;
  can?: (c: C) => boolean | Promise<boolean>;
  parts: Array<Part<C>>;
}

export interface Report<C> {
  /** Names the kept answers and the log lines */
  name: string;
  lane: Lane;
  tabs: Array<Tab<C>>;
}

export interface TabAnswer {
  tab: string;
  /** The tabs this person may open, in order */
  tabs: Array<{ key: string; label: string }>;
  period: {
    range: Period['range'];
    firstDay: string;
    lastDay: string;
    days: number;
    by: Period['by'];
    compare: Period['compare'];
    before: { firstDay: string; lastDay: string } | null;
    buckets: Period['buckets'];
  };
  blocks: Block[];
  at: string;
}

async function allowed<C>(list: Array<Tab<C>>, c: C): Promise<Array<Tab<C>>> {
  const may = await Promise.all(list.map((tab) => tab.can?.(c) ?? true));
  return list.filter((_, i) => may[i]);
}

async function blocksOf<C>(report: Report<C>, tab: Tab<C>, c: C, p: Period): Promise<Block[]> {
  const made = await Promise.all(
    tab.parts.map(async (part): Promise<Block[]> => {
      if (part.can && !(await part.can(c))) return [];
      try {
        const load = () => part.load(c, p);
        const answer = part.keep
          ? await shared(
              `analytics:1:${report.name}:${tab.key}:${part.key}:${periodKey(p)}`,
              part.keep,
              load,
              report.lane
            )
          : await inLane(report.lane, load);
        return answer === null ? [] : Array.isArray(answer) ? answer : [answer];
      } catch (err) {
        logFailure(`Analytics (${report.name}): ${tab.key}, ${part.key}`, err);
        return [{ kind: 'failed', key: part.key, title: part.title }];
      }
    })
  );
  return joined(made.flat());
}

/**
 * Parts with a permission each can fill one row of tiles, or one table: those
 * of the same kind and key are put together, in the parts' order.
 */
function joined(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const block of blocks) {
    const at = out.findIndex((b) => b.key === block.key && b.kind === block.kind);
    const held = out[at];
    if (held?.kind === 'tiles' && block.kind === 'tiles') {
      out[at] = { ...held, tiles: [...held.tiles, ...block.tiles] };
    } else if (held?.kind === 'table' && block.kind === 'table') {
      out[at] = { ...held, rows: [...held.rows, ...block.rows] };
    } else {
      out.push(block);
    }
  }
  return out;
}

const periodAnswer = (p: Period): TabAnswer['period'] => ({
  range: p.range,
  firstDay: p.firstDay,
  lastDay: p.lastDay,
  days: p.days,
  by: p.by,
  compare: p.compare,
  before: p.before && { firstDay: p.before.firstDay, lastDay: p.before.lastDay },
  buckets: p.buckets,
});

/** One tab, or the first the person may open; null when they may open none */
export async function runTab<C>(
  report: Report<C>,
  c: C,
  p: Period,
  asked?: string
): Promise<TabAnswer | null> {
  const tabs = await allowed(report.tabs, c);
  const tab = tabs.find((t) => t.key === asked) ?? tabs[0];
  if (!tab) return null;
  return {
    tab: tab.key,
    tabs: tabs.map(({ key, label }) => ({ key, label })),
    period: periodAnswer(p),
    blocks: await blocksOf(report, tab, c, p),
    at: p.now.toISOString(),
  };
}

/** Every tab the person may open, one after the other (the downloads) */
export async function runAll<C>(
  report: Report<C>,
  c: C,
  p: Period,
  only?: string
): Promise<Array<{ key: string; label: string; blocks: Block[] }>> {
  const tabs = await allowed(report.tabs, c);
  const chosen = only ? tabs.filter((t) => t.key === only) : tabs;
  const out: Array<{ key: string; label: string; blocks: Block[] }> = [];
  for (const tab of chosen) {
    out.push({ key: tab.key, label: tab.label, blocks: await blocksOf(report, tab, c, p) });
  }
  return out;
}
