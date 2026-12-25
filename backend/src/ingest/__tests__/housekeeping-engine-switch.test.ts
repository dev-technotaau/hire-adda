/**
 * The government watch and the dead-link sample follow the engine switch
 * (23 Nov 2026): both read other sites' pages, and both went on while the
 * engine was stopped after Hostinger's botnet report. They start only with the
 * code master on and the engine RUNNING, and ask again before each page.
 */
const runAllowed = jest.fn();
const sampleDeadLinks = jest.fn();
const runGovWatches = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../analytics/job-visits', () => ({ countSourceVisits: jest.fn() }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../queues', () => ({ ingestDispatchQueue: {} }));
jest.mock('../scheduler/dispatcher', () => ({ dispatchDue: jest.fn() }));
jest.mock('../scheduler/board-freshness', () => ({ boardSourceFreshness: jest.fn() }));
jest.mock('../connectors/registry', () => ({ usesBoards: jest.fn() }));
jest.mock('../scheduler/lost-runs', () => ({ requeueLostRuns: jest.fn() }));
jest.mock('../reconcile/expiry', () => ({ ttlSweep: jest.fn() }));
jest.mock('../reconcile/silent-sources', () => ({ watchSilentSources: jest.fn() }));
jest.mock('../reconcile/liveness', () => ({
  sampleDeadLinks: (...args: unknown[]) => sampleDeadLinks(...args),
}));
jest.mock('../notices/notices', () => ({ processNoticePeriods: jest.fn() }));
jest.mock('../notify/admin', () => ({
  flushChangeNotifications: jest.fn(),
  maybeSendDailyDigest: jest.fn(),
  notifyAdmins: jest.fn(),
}));
jest.mock('../../services/staff-work-items', () => ({ workItem: jest.fn() }));
jest.mock('../warehouse/actions', () => ({ reevaluateStaged: jest.fn() }));
jest.mock('../warehouse/edit', () => ({ expirePins: jest.fn() }));
jest.mock('../discovery/discover', () => ({
  fingerprintSeeds: jest.fn(),
  probeNamesForAll: jest.fn(),
}));
jest.mock('../engine', () => ({
  reportEngineState: jest.fn(),
  runAllowed: (...args: unknown[]) => runAllowed(...args),
}));
jest.mock('../http/circuit', () => ({ refreshCircuitGauge: jest.fn() }));
jest.mock('../metrics', () => ({
  ingestActiveJobs: { set: jest.fn() },
  ingestBacklog: { set: jest.fn() },
  ingestCadenceSeconds: { set: jest.fn() },
  ingestCircuitOpen: { set: jest.fn() },
  ingestLastSuccess: { set: jest.fn() },
  ingestSlaAtRisk: { set: jest.fn() },
}));
jest.mock('../policy/global-settings', () => ({ getGlobalSettings: jest.fn() }));
jest.mock('../government/watch', () => ({
  runGovWatches: (...args: unknown[]) => runGovWatches(...args),
}));

import { runHousekeeping } from '../housekeeping';

const STOPPED = { ok: false, reason: 'The engine is stopped' };

beforeEach(() => {
  runAllowed.mockReset();
  sampleDeadLinks.mockReset();
  sampleDeadLinks.mockResolvedValue([]);
  runGovWatches.mockReset();
  runGovWatches.mockResolvedValue({ checked: 0, newLinks: 0 });
});

describe.each([
  ['dead-link-sample', sampleDeadLinks, { sampled: 0, skipped: 'The engine is stopped' }],
  ['gov-watch', runGovWatches, { checked: 0, newLinks: 0, skipped: 'The engine is stopped' }],
])('%s', (name, job, skipped) => {
  it('reads nothing while the engine is held back', async () => {
    runAllowed.mockResolvedValue(STOPPED);
    expect(await runHousekeeping(name)).toEqual(skipped);
    expect(job).not.toHaveBeenCalled();
    expect(runAllowed).toHaveBeenCalledWith('SCHEDULE', false);
  });

  it('runs while the engine runs, and asks again before each page', async () => {
    runAllowed.mockResolvedValue({ ok: true });
    await runHousekeeping(name);
    expect(job).toHaveBeenCalledTimes(1);
    const { keepGoing } = job.mock.calls[0][0] as { keepGoing: () => Promise<boolean> };
    expect(await keepGoing()).toBe(true);
    // The engine stopped while it ran
    runAllowed.mockResolvedValue(STOPPED);
    expect(await keepGoing()).toBe(false);
  });
});
