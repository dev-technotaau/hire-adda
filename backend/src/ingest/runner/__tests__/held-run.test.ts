/**
 * A board's run the engine held back (26 Dec 2026): a stop, a daily limit or the
 * crawler's proxy. The site did nothing wrong, so the run ends CANCELLED, counts
 * no failure against the board, closes none of its jobs, and the board stays due:
 * at once when the way is clear, or tomorrow when the day's limit is used up.
 */
const runUpdate = jest.fn();
const boardUpdate = jest.fn();
const sourceUpdate = jest.fn();
const allowed = jest.fn();
const notify = jest.fn();
const reconcileAbsence = jest.fn();
const operations = { discover: jest.fn() };
let run: Record<string, unknown>;
let connectorFetch: () => AsyncIterable<unknown>;
const contexts: unknown[] = [];

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobIngestRun: {
      findFirst: async () => ({ ...run, source: { kind: 'LEVER' } }),
      findUnique: async () => run,
      updateMany: async () => ({ count: 1 }),
      update: async (args: { data: Record<string, unknown> }) => {
        runUpdate(args.data);
        run = { ...run, ...args.data };
        return run;
      },
    },
    jobSourceBoard: { update: async (args: unknown) => boardUpdate(args) },
    jobSourceOperation: { findUnique: async () => null, updateMany: async () => ({ count: 1 }) },
    jobSource: { update: async (args: unknown) => sourceUpdate(args) },
    externalJobLink: { count: async () => 12, findMany: async () => [] },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../../utils/distributed-lock', () => ({
  acquireLock: async () => 'token',
  releaseLock: async () => true,
  renewLock: async () => true,
}));
jest.mock('../../http/client', () => ({ ingestHttp: {} }));
jest.mock('../../http/robots', () => ({ ROBOTS_DISALLOWED_REASON: 'robots' }));
jest.mock('../../connectors/registry', () => ({ legalGate: () => null }));
jest.mock('../../activation', () => ({ activateIfMarked: jest.fn() }));
jest.mock('../../engine', () => ({ runAllowed: (...args: unknown[]) => allowed(...args) }));
const counter = () => ({ inc: jest.fn(), set: jest.fn(), observe: jest.fn() });
jest.mock('../../metrics', () => ({
  ingestActiveJobs: counter(),
  ingestCircuitOpen: counter(),
  ingestRunDuration: counter(),
  ingestRunsTotal: counter(),
  ingestSuspectRuns: counter(),
}));
jest.mock('../issues', () => ({
  IssueCollector: class {
    counts: Record<string, number> = {};
    errors = 0;
    add = ({ code }: { code: string }) => {
      this.counts[code] = (this.counts[code] ?? 0) + 1;
    };
    flush = async () => undefined;
  },
}));
jest.mock('../context', () => ({
  loadRunContext: async () => ({
    run,
    source: {
      id: 's1',
      key: 'lever',
      status: 'ACTIVE',
      route: { status: 'ACTIVE' },
      kind: 'LEVER',
    },
    board: { id: 'b1', boardKey: 'acme', status: 'ACTIVE', consecutiveFailures: 0 },
    info: { credentials: { key: 'k3y-secret', empty: '' } },
    policy: { expiry: { missingRunsToClose: 2 } },
    capabilities: { snapshot: 'complete' },
    mapping: { flushHits: async () => undefined },
    connector: { fetch: () => connectorFetch() },
  }),
}));
jest.mock('../process', () => ({
  ItemProcessor: class {
    counters = { fetched: 0, liveChanges: 0 };
    seen = new Set<string>();
    unmappedCounts = {};
    init = async () => undefined;
    processBatch = async (batch: unknown[]) => {
      this.counters.fetched += batch.length;
    };
  },
}));
jest.mock('../finalize', () => ({
  applyPending: jest.fn(),
  countLive: async () => 12,
  previousInScope: async () => 12,
  reconcileAbsence: (...args: unknown[]) => reconcileAbsence(...args),
  restoreAfterSync: jest.fn(),
  saveSeen: jest.fn(),
  suspectReason: () => null,
  wouldCloseCount: async () => 0,
}));
jest.mock('../discover-run', () => ({ discoverBoards: () => operations.discover() }));
jest.mock('../quiet-board', () => ({ QUIET_AFTER_RUNS: 3, restQuietBoard: async () => false }));
jest.mock('../platform-hold', () => ({ platformHoldUntil: async () => null }));
jest.mock('../../reconcile/expiry', () => ({ checkExpiry: jest.fn() }));
jest.mock('../../reconcile/remove', () => ({ removeSweep: jest.fn() }));
jest.mock('../../notify/admin', () => ({ notifyAdmins: (...args: unknown[]) => notify(...args) }));
jest.mock('../../../services/staff-work-items', () => ({ workItem: () => ({}) }));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { SOURCE_CLOSED: 'SOURCE_CLOSED' },
  closeRecord: jest.fn(),
}));
jest.mock('../../queues', () => ({
  RUN_PRIORITY: { person: 1 },
  requeueRun: jest.fn(),
  runPriority: () => 5,
}));
jest.mock('../../scheduler/lanes', () => ({
  SLOW_PLACE_RETRY_MS: 1,
  runIsSlow: async () => false,
  withSlowPlace: jest.fn(),
}));
jest.mock('../../events', () => ({ publishRunSummary: async () => undefined }));
jest.mock('../../../services/audit.service', () => ({ AuditService: { log: jest.fn() } }));

import { FetchError } from '../../connectors/types';
import { crawlContext } from '../../http/crawl-context';
import { CrawlHeldError, type HeldReason } from '../../http/held';
import { executeRun } from '../execute';

/** Noon in India on 27 Dec 2026 */
const NOON = new Date('2026-12-27T06:30:00Z');
const status = () => runUpdate.mock.calls.at(-1)?.[0].status;
const dueAt = () => boardUpdate.mock.calls.map(([args]) => args.data.nextRunAt?.toISOString());

/** A board that gives three jobs, then this */
const givesThenFails = (err: Error) =>
  async function* () {
    contexts.push(crawlContext());
    for (let i = 0; i < 3; i++) yield { externalId: String(i) };
    throw err;
  };

beforeEach(() => {
  jest.useFakeTimers({ now: NOON, doNotFake: ['setImmediate', 'nextTick'] });
  jest.clearAllMocks();
  contexts.length = 0;
  run = {
    id: 'r1',
    sourceId: 's1',
    boardId: 'b1',
    operation: 'FETCH_NEW',
    trigger: 'SCHEDULE',
    status: 'QUEUED',
    dryRun: false,
    itemLimit: null,
    startedAt: NOON,
  };
  allowed.mockResolvedValue({ ok: true });
});
afterEach(() => jest.useRealTimers());

it.each<[HeldReason, string]>([
  ['stopped', NOON.toISOString()],
  ['proxy', NOON.toISOString()],
  // The day's new websites are used up: five past midnight in India
  ['new_websites', '2026-12-27T18:35:00.000Z'],
])('held back (%s): cancelled, no failure counted, due again', async (reason, due) => {
  connectorFetch = givesThenFails(new CrawlHeldError(reason, `held: ${reason}`));
  await executeRun('r1');
  expect(status()).toBe('CANCELLED');
  expect(runUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
    errorMessage: `held: ${reason}`,
    complete: false,
    rejectCounts: { HELD_BACK: 1 },
  });
  // Its time is all that changed: no failure, no error, no circuit
  expect(boardUpdate).toHaveBeenCalledTimes(1);
  expect(boardUpdate.mock.calls[0][0].data).toEqual({ nextRunAt: new Date(due) });
  expect(sourceUpdate).not.toHaveBeenCalled();
  expect(reconcileAbsence).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});

it('a board that fails by itself still counts as a failure', async () => {
  connectorFetch = givesThenFails(new FetchError('HTTP 500', 'http_error', 500));
  await executeRun('r1');
  expect(status()).toBe('FAILED');
  expect(boardUpdate.mock.calls[0][0].data).toMatchObject({ consecutiveFailures: 1 });
});

it('a run whose turn came while nothing may start leaves its board due', async () => {
  allowed.mockResolvedValue({ ok: false, reason: "The crawler's proxy can't be used" });
  await executeRun('r1');
  expect(status()).toBe('CANCELLED');
  expect(dueAt()).toEqual([NOON.toISOString()]);

  // One that someone asked for tells them why; the board's own time stays
  boardUpdate.mockClear();
  run = { ...run, status: 'QUEUED', trigger: 'MANUAL' };
  await executeRun('r1');
  expect(boardUpdate).not.toHaveBeenCalled();
});

describe('what a run’s requests say they are for', () => {
  const contextOf = async (over: Record<string, unknown>) => {
    run = { ...run, ...over };
    connectorFetch = givesThenFails(new CrawlHeldError('stopped', 'x'));
    operations.discover.mockImplementation(async () => {
      contexts.push(crawlContext());
      return { status: 'CANCELLED', complete: false };
    });
    await executeRun('r1');
    return contexts.at(-1);
  };

  it('a board’s run: may finish under a pause, and its key stays out of the log', async () => {
    expect(await contextOf({})).toEqual({
      purpose: 'board',
      person: false,
      finishWhenPaused: true,
      source: 'lever',
      runId: 'r1',
      secrets: ['k3y-secret'],
    });
  });

  it('a dry run: someone waits for it, whatever the engine’s state', async () => {
    expect(await contextOf({ dryRun: true, trigger: 'DRY_RUN' })).toMatchObject({
      purpose: 'test',
      person: true,
    });
    // It leaves the board alone
    expect(boardUpdate).not.toHaveBeenCalled();
  });

  it('discovery: under discovery’s limits, and a pause stops it', async () => {
    expect(await contextOf({ operation: 'DISCOVER' })).toMatchObject({
      purpose: 'discovery',
      person: false,
      finishWhenPaused: false,
    });
  });
});
