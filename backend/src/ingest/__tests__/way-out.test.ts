/**
 * Nothing starts while the crawler can't go out (26 Dec 2026): the engine can't
 * be started without a working proxy, the dispatcher queues nothing, and a run
 * is refused, whatever the switches say. Dry runs, and what a partner pushes to
 * us, go on.
 */
const way = { proxy: true, logFits: true };
const settings = { state: 'RUNNING', quietHours: { enabled: false, start: '23:00', end: '06:00' } };
const proxy = { state: null as { up: boolean; problem: string | null } | null };
const operations = jest.fn();
const saved = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobSourceOperation: { findMany: (...args: unknown[]) => operations(...args) },
    jobScheduledRun: { findMany: async () => [] },
    jobIngestRun: { updateMany: async () => ({ count: 0 }) },
  },
}));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../config/feature-flags', () => ({ isFeatureEnabled: async () => true }));
jest.mock('../../utils/distributed-lock', () => ({
  withLock: (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn(),
}));
jest.mock('../../utils/egress-proxy', () => ({
  egressReady: () => (way.proxy ? { ok: true } : { ok: false, reason: 'the proxy is down' }),
}));
jest.mock('../http/request-log', () => ({
  REQUEST_LOG_FULL: 'the log is full',
  requestLogFits: () => way.logFits,
}));
jest.mock('../http/proxy-watch', () => ({ lastProxyState: async () => proxy.state }));
jest.mock('../limits', () => ({ discoveryHeld: jest.fn(), limitUse: jest.fn() }));
jest.mock('../metrics', () => ({ ingestEngineState: { set: jest.fn() } }));
jest.mock('../policy/global-settings', () => ({
  getGlobalSettings: async () => settings,
  updateGlobalSettings: async (patch: { state: string }) => {
    saved(patch.state);
    return Object.assign(settings, patch);
  },
}));
jest.mock('../policy/source-policy', () => ({}));
jest.mock('../persist/lifecycle', () => ({ SoftHideReason: {} }));
jest.mock('../queues', () => ({ ALL_INGEST_QUEUES: [] }));
jest.mock('../seo/page-one-audit', () => ({ lastPageOneAudit: jest.fn() }));
jest.mock('../connectors/registry', () => ({ legalGate: () => null, usesBoards: () => true }));
jest.mock('../runner/context', () => ({ effectivePublishMode: () => 'AUTO' }));
jest.mock('../scheduler/lanes', () => ({ SLOW_RUNS_PER_SOURCE: 1, slowBoards: jest.fn() }));
jest.mock('../scheduler/operations', () => ({ createRun: jest.fn() }));
jest.mock('../scheduler/board-freshness', () => ({ boardCadenceMinutes: () => 60 }));

import { engineAction } from '../admin/overview';
import { runAllowed } from '../engine';
import { dispatchDue } from '../scheduler/dispatcher';

beforeEach(() => {
  Object.assign(way, { proxy: true, logFits: true });
  settings.state = 'RUNNING';
  proxy.state = { up: true, problem: null };
  operations.mockReset().mockResolvedValue([]);
  saved.mockReset();
});

const NO_WAY: Array<[string, Partial<typeof way>, string]> = [
  ['its proxy is down', { proxy: false }, 'the proxy is down'],
  ['what it asks can’t be written down', { logFits: false }, 'the log is full'],
];

it.each(NO_WAY)(
  'no run starts while %s, but a dry run and pushed jobs',
  async (_why, off, reason) => {
    for (const trigger of ['SCHEDULE', 'MANUAL', 'RERUN'] as const) {
      expect(await runAllowed(trigger, false)).toEqual({ ok: true });
    }
    Object.assign(way, off);
    for (const trigger of ['SCHEDULE', 'MANUAL', 'RERUN'] as const) {
      expect(await runAllowed(trigger, false)).toEqual({ ok: false, reason });
    }
    // It may be the one that shows the way is clear again
    expect(await runAllowed('MANUAL', true)).toEqual({ ok: true });
    expect(await runAllowed('PUSH', false)).toEqual({ ok: true });
    expect(await runAllowed('EVENT', false)).toEqual({ ok: true });
  }
);

it.each(NO_WAY)('the dispatcher queues nothing while %s', async (_why, off) => {
  await dispatchDue();
  expect(operations).toHaveBeenCalledTimes(1);
  Object.assign(way, off);
  expect(await dispatchDue()).toEqual({ queued: 0, skipped: [] });
  expect(operations).toHaveBeenCalledTimes(1);
});

describe('starting the engine', () => {
  it.each([
    ['start', 'STOPPED'],
    ['resume', 'PAUSED'],
  ] as const)('%s goes with a working proxy, and is refused without', async (action, state) => {
    settings.state = state;
    proxy.state = { up: false, problem: 'no answer in 10 s' };
    await expect(engineAction(action, 'staff-1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'ENGINE_NO_PROXY',
      message: expect.stringContaining('no answer in 10 s'),
    });
    // Not checked lately: the worker is away, and so is any proof that it works
    proxy.state = null;
    await expect(engineAction(action, 'staff-1')).rejects.toMatchObject({
      code: 'ENGINE_NO_PROXY',
    });
    expect(saved).not.toHaveBeenCalled();

    proxy.state = { up: true, problem: null };
    expect(await engineAction(action, 'staff-1')).toMatchObject({ state: 'RUNNING' });
  });

  it('stopping and pausing never ask for the proxy', async () => {
    proxy.state = null;
    expect(await engineAction('pause', 'staff-1')).toMatchObject({ state: 'PAUSED' });
    expect(await engineAction('stop', 'staff-1')).toMatchObject({ state: 'STOPPED' });
  });
});
