/**
 * The Engine tab's records (16 Nov 2026): every search goes out named for what it was and what
 * ran it, and a record reads back with that name and its figures per search.
 */
import { engineQueryOf, readSearchLabel, searchLabel } from '../query-insights';

describe('search names', () => {
  it('read back as they went out', () => {
    expect(readSearchLabel(searchLabel('Job results', 'GET /api/v1/jobs/search'))).toEqual({
      part: 'Job results',
      caller: 'GET /api/v1/jobs/search',
    });
    expect(readSearchLabel(searchLabel('', 'job:job-alerts'))).toEqual({
      part: null,
      caller: 'job:job-alerts',
    });
  });

  it('stay one short header: no separator in what, printable ASCII only', () => {
    const label = searchLabel('a|b', `GET /x/ééé\n${'y'.repeat(300)}`);
    expect(label.startsWith('a/b|GET /x/????y')).toBe(true);
    expect(label).toMatch(/^[\x20-\x7e]*$/);
    expect(label).toHaveLength(200);
  });

  it('keep a name sent some other way whole, as who ran it', () => {
    expect(readSearchLabel('dashboards-session')).toEqual({
      part: null,
      caller: 'dashboards-session',
    });
    expect(readSearchLabel(undefined)).toEqual({ part: null, caller: null });
    expect(readSearchLabel('  ')).toEqual({ part: null, caller: null });
  });
});

describe('engineQueryOf', () => {
  const record = {
    timestamp: Date.UTC(2026, 10, 16, 13, 7),
    indices: ['jobs'],
    search_type: 'query_then_fetch',
    labels: { 'X-Opaque-Id': 'Job results|GET /api/v1/jobs/search' },
    source: { size: 20 },
    measurements: {
      latency: { number: 322, count: 3, aggregationType: 'AVERAGE' },
      cpu: { number: 30_000_000, count: 1, aggregationType: 'NONE' },
      memory: { number: 1_048_576, count: 1, aggregationType: 'NONE' },
    },
  };

  it("gives a shape's figures per search, not their total", () => {
    const q = engineQueryOf(record, 'latency');
    expect(q.count).toBe(3);
    expect(q.latencyMs).toBeCloseTo(107.33, 2);
    expect(q.cpuMs).toBe(30);
    expect(q.memoryBytes).toBe(1_048_576);
  });

  it('names the search, what ran it, and when the first of its shape ran', () => {
    const q = engineQueryOf(record, 'latency');
    expect(q.part).toBe('Job results');
    expect(q.caller).toBe('GET /api/v1/jobs/search');
    expect(q.at).toBe('2026-11-16T13:07:00.000Z');
  });

  it("reads an older plugin's numbers from the top level, unnamed", () => {
    const q = engineQueryOf({ latency: 80, indices: ['candidates'] }, 'latency');
    expect(q.latencyMs).toBe(80);
    expect(q.count).toBe(1);
    expect(q.part).toBeNull();
    expect(q.caller).toBeNull();
  });
});
