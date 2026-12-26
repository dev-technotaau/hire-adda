/**
 * Name probes stop at a guess the platform doesn't answer and leave that
 * employer untried. On 17 Nov 2026 Workable answered 429 to its first batch, its
 * host circuit opened, and about 1,225 employers were marked as tried that it
 * was never asked about. Workable's guesses also go slowly, and only for the
 * employers its own India job search listed.
 */
const findSeeds = jest.fn();
const markSeed = jest.fn();
const fetchBoard = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    ingestDiscoverySeed: {
      findMany: (...args: unknown[]) => findSeeds(...args),
      update: (...args: unknown[]) => markSeed(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../utils/distributed-lock', () => ({ withLock: jest.fn() }));
jest.mock('../../../config/redis', () => ({ redis: {} }));
jest.mock('../../http/client', () => ({ ingestHttp: {} }));
jest.mock('../../connectors/registry', () => ({
  connectorFor: () => ({
    mediums: ['JSON_API'],
    fetch: (ctx: { info: { board: { boardKey: string } } }) => fetchBoard(ctx.info.board.boardKey),
  }),
  legalGate: () => null,
}));
jest.mock('../../geo/india-location', () => ({ isIndiaJob: () => true }));
jest.mock('../../pipeline/blocklist', () => ({}));
jest.mock('../careers-check', () => ({}));
jest.mock('../careers-site', () => ({}));
jest.mock('../fingerprint', () => ({}));
// Approval lists a board and tells its employer: not loaded here (its queues)
jest.mock('../../notices/boards', () => ({ approveBoard: jest.fn() }));

import { JobSourceKind } from '@prisma/client';
import { FetchError } from '../../connectors/types';
import { CrawlHeldError } from '../../http/held';
import { PACED_PROBES, nameProbeBoards, probeUnanswered } from '../discover';

/** A board read that fails at once with `err` */
const fails = (err: unknown): AsyncIterable<never> => ({
  [Symbol.asyncIterator]: () => ({
    next: async () => {
      throw err;
    },
  }),
});
const NOT_FOUND = new FetchError('Board: not found (HTTP 404)', 'not_found', 404);

const seed = (name: string) => ({ id: name, name, website: null, domain: null });

const probe = (kind: JobSourceKind, extra: Record<string, unknown> = {}) =>
  nameProbeBoards({
    sourceId: 'src',
    sourceKey: 'probe-test',
    kind,
    config: {},
    workDir: '/tmp',
    batch: 50,
    ...extra,
  });

beforeEach(() => {
  findSeeds.mockReset();
  markSeed.mockReset().mockResolvedValue({});
  fetchBoard.mockReset();
});

describe('name probes', () => {
  it("stop at a guess the platform doesn't answer, and leave that employer untried", async () => {
    findSeeds
      .mockResolvedValueOnce([seed('Alpha Labs'), seed('Beta Works'), seed('Gamma Co')])
      .mockResolvedValue([]);
    fetchBoard.mockImplementation((key: string) =>
      fails(
        key.startsWith('beta') ? new FetchError('Board: HTTP 429', 'rate_limited', 429) : NOT_FOUND
      )
    );
    await probe(JobSourceKind.LEVER);
    // Alpha: no such board is an answer, so it is tried; Beta stays untried
    expect(markSeed).toHaveBeenCalledTimes(1);
    expect(markSeed.mock.calls[0][0].where).toEqual({ id: 'Alpha Labs' });
    // and Gamma waits for the next batch
    const asked = fetchBoard.mock.calls.map((call) => String(call[0]));
    expect(asked.some((key) => key.startsWith('gamma'))).toBe(false);
  });

  it('mark nobody while the host circuit is open', async () => {
    findSeeds.mockResolvedValueOnce([seed('Alpha Labs'), seed('Beta Works')]).mockResolvedValue([]);
    fetchBoard.mockImplementation(() =>
      fails(new FetchError('Board: the host circuit is open', 'circuit_open'))
    );
    await probe(JobSourceKind.LEVER);
    expect(markSeed).not.toHaveBeenCalled();
    expect(fetchBoard).toHaveBeenCalledTimes(1);
  });

  it('stop at a guess the engine held back, and leave that employer untried', async () => {
    findSeeds
      .mockResolvedValueOnce([seed('Alpha Labs'), seed('Beta Works'), seed('Gamma Co')])
      .mockResolvedValue([]);
    fetchBoard.mockImplementation((key: string) =>
      fails(
        key.startsWith('beta')
          ? new CrawlHeldError('missing_pages', 'Discovery met 3000 missing pages today')
          : NOT_FOUND
      )
    );
    await probe(JobSourceKind.LEVER);
    expect(markSeed.mock.calls.map(([args]) => args.where.id)).toEqual(['Alpha Labs']);
    expect(fetchBoard.mock.calls.some(([key]) => String(key).startsWith('gamma'))).toBe(false);
  });

  it('try nobody when none is due', async () => {
    await expect(probe(JobSourceKind.LEVER, { batch: 0 })).resolves.toBe(0);
    expect(findSeeds).not.toHaveBeenCalled();
  });

  it("try only the employers Workable's India search listed, 20 a batch, a wait between guesses", async () => {
    expect(PACED_PROBES[JobSourceKind.WORKABLE_FEED]?.gapMs).toBe(30_000);
    findSeeds.mockResolvedValueOnce([seed('Alpha Labs'), seed('Beta Works')]).mockResolvedValue([]);
    const at: number[] = [];
    fetchBoard.mockImplementation(() => {
      at.push(Date.now());
      return fails(NOT_FOUND);
    });
    await probe(JobSourceKind.WORKABLE_FEED, { batch: 625, gapMs: 40 });
    const first = findSeeds.mock.calls[0][0];
    expect(first.take).toBe(20);
    expect(first.where).toMatchObject({ workableListedAt: { not: null }, scope: 'INDIA' });
    expect(markSeed).toHaveBeenCalledTimes(2);
    expect(at.length).toBeGreaterThan(1);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(30);
  });

  it('keep their batch and pace for the other platforms', async () => {
    findSeeds.mockResolvedValue([]);
    await probe(JobSourceKind.LEVER);
    expect(findSeeds.mock.calls[0][0].take).toBe(50);
    expect(findSeeds.mock.calls[0][0].where.workableListedAt).toBeUndefined();
  });
});

describe('probeUnanswered', () => {
  it('counts "no such board" as an answer, and a refusal or no reply as none', () => {
    expect(probeUnanswered(NOT_FOUND)).toBeNull();
    expect(probeUnanswered(new FetchError('Board: HTTP 400', 'http_error', 400))).toBeNull();
    expect(probeUnanswered(new FetchError('Board: not JSON', 'parse_error'))).toBeNull();
    for (const err of [
      new FetchError('Board: HTTP 429', 'rate_limited', 429),
      new FetchError('Board: the host circuit is open', 'circuit_open'),
      new FetchError('Board: socket hang up', 'network_error'),
      new FetchError('Board: challenge page', 'challenge', 403),
      new FetchError('Board: HTTP 403', 'http_error', 403),
      new FetchError('Board: HTTP 503', 'http_error', 503),
      new Error('a bug in the connector'),
    ]) {
      expect(probeUnanswered(err)).toBeTruthy();
    }
  });
});
