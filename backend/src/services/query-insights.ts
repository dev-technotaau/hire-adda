/**
 * OpenSearch Query Insights: the engine's own record of its slowest and heaviest searches, for
 * the Engine tab of /super-admin/search-insights (search.service.ts engineInsights).
 *
 * Every search goes out named (16 Nov 2026): config/elasticsearch.ts sends `searchLabel(what,
 * who)` as its X-Opaque-Id, which the engine keeps in the search's `labels`. "What" is the part
 * of the product the search is (searchAs: "Job results", "+N more locations"), "who" what ran it
 * (audit/context.ts currentCaller: a route, a job, a consumer or "system").
 *
 * The engine groups searches of the same shape: a group keeps its first search's record (time,
 * name, indices, query) and adds up the others' numbers.
 */

/** One search shape from Query Insights, as the admin page lists it. */
export interface EngineQuery {
  /** When the first search of its shape ran in the window, ISO */
  at: string | null;
  indices: string[];
  /** Per search: the average over the shape's searches */
  latencyMs: number | null;
  cpuMs: number | null;
  memoryBytes: number | null;
  /** How many searches of this shape ran in the window */
  count: number;
  searchType: string | null;
  /** What the search was, as the code names it (config/elasticsearch.ts searchAs) */
  part: string | null;
  /** What ran it: "GET /api/v1/jobs/search", "job:<queue>", "consumer:<event>" or "system" */
  caller: string | null;
  /** The query as sent, shortened */
  source: string;
}

/** The engine's own view of recent searches: the current hour-long window and the one before. */
export interface EngineInsights {
  enabled: boolean;
  latency: EngineQuery[];
  cpu: EngineQuery[];
  memory: EngineQuery[];
}

/** Longest name sent: it is a header, and shown in one table cell */
const MAX_LABEL = 200;

/**
 * A search's name as it goes out: "<what>|<who>". "What" loses any "|" (the name is read back
 * by the first one), and the whole is printable ASCII (it is a header) and short.
 */
export function searchLabel(what: string, who: string): string {
  return `${what.replace(/\|/g, '/')}|${who}`.replace(/[^\x20-\x7e]/g, '?').slice(0, MAX_LABEL);
}

/**
 * A search's name read back: what it was and who ran it. A name sent some other way
 * (OpenSearch Dashboards, a script) is kept whole as who ran it.
 */
export function readSearchLabel(label: unknown): { part: string | null; caller: string | null } {
  if (typeof label !== 'string' || !label.trim()) return { part: null, caller: null };
  const cut = label.indexOf('|');
  if (cut < 0) return { part: null, caller: label.trim().slice(0, MAX_LABEL) };
  return {
    part: label.slice(0, cut).trim() || null,
    caller: label.slice(cut + 1).trim() || null,
  };
}

/**
 * A Query Insights record as the page needs it. Newer plugins put the numbers under
 * `measurements` (with how many queries of the shape ran), older ones at the top level; CPU
 * comes in nanoseconds.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the plugin's JSON, read defensively
export function engineQueryOf(record: any, type: 'latency' | 'cpu' | 'memory'): EngineQuery {
  const measurements = record?.measurements ?? {};
  const numberOf = (name: string): number | null => {
    const measurement = measurements?.[name];
    const value = measurement?.number ?? record?.[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    // A shape's number is the total of its searches' (the plugin writes the running sum and
    // ranks by the average), so per search it is that over how many ran
    const runs = Number(measurement?.count);
    return measurement?.aggregationType === 'AVERAGE' && runs > 1 ? value / runs : value;
  };
  const cpuNs = numberOf('cpu');
  let source = '';
  try {
    source = JSON.stringify(record?.source ?? {});
  } catch {
    source = '';
  }
  return {
    at: typeof record?.timestamp === 'number' ? new Date(record.timestamp).toISOString() : null,
    indices: Array.isArray(record?.indices) ? record.indices.map(String).slice(0, 5) : [],
    latencyMs: numberOf('latency'),
    cpuMs: cpuNs === null ? null : cpuNs / 1e6,
    memoryBytes: numberOf('memory'),
    count: Number(measurements?.[type]?.count ?? 1) || 1,
    searchType: typeof record?.search_type === 'string' ? record.search_type : null,
    ...readSearchLabel(record?.labels?.['X-Opaque-Id']),
    source: source.slice(0, 2000),
  };
}
