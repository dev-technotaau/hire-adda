/**
 * The government watch and the dead-link sample follow the engine switch
 * (23 Nov 2026): both read other sites' pages, and both went on while the
 * engine was stopped after Hostinger's botnet report. They start only with the
 * code master on and the engine RUNNING, and ask again before each page.
 *
 * Every job that reaches other sites says what for, and discovery takes only
 * what is due by the clock, within the day's limits (26 Dec 2026).
 */
import { crawlContext } from '../http/crawl-context';

const runAllowed = jest.fn();
const sampleDeadLinks = jest.fn();
const runGovWatches = jest.fn();
const fingerprintSeeds = jest.fn();
const probeNamesForAll = jest.fn();
const findSeedWebsites = jest.fn();
const relookDeadWebsites = jest.fn();
const takeDue = jest.fn();
const discoveryHeld = jest.fn();
const settings = { discoveryWebsitesPerDay: 50, discoveryNameProbesPerDay: 100 };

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
  fingerprintSeeds: (...args: unknown[]) => fingerprintSeeds(...args),
  probeNamesForAll: (...args: unknown[]) => probeNamesForAll(...args),
}));
jest.mock('../discovery/seed-websites', () => ({
  findSeedWebsites: (...args: unknown[]) => findSeedWebsites(...args),
  relookDeadWebsites: (...args: unknown[]) => relookDeadWebsites(...args),
}));
jest.mock('../discovery/pace', () => ({
  WEBSITE_CHECKS: 'websites',
  takeDue: (...args: unknown[]) => takeDue(...args),
}));
jest.mock('../limits', () => ({
  discoveryHeld: (...args: unknown[]) => discoveryHeld(...args),
  limitUse: jest.fn(),
}));
jest.mock('../http/request-log', () => ({ requestLogWaitSeconds: () => 0 }));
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
jest.mock('../policy/global-settings', () => ({ getGlobalSettings: async () => settings }));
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
  for (const job of [fingerprintSeeds, probeNamesForAll, takeDue, discoveryHeld]) job.mockReset();
  discoveryHeld.mockResolvedValue(null);
  findSeedWebsites.mockReset().mockResolvedValue({ looked: 0, found: 0 });
  relookDeadWebsites.mockReset().mockResolvedValue({ looked: 0, found: 0 });
  Object.assign(settings, { discoveryWebsitesPerDay: 50, discoveryNameProbesPerDay: 100 });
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

describe('what a job’s requests say they are for', () => {
  it.each([
    ['dead-link-sample', sampleDeadLinks, 'link-check'],
    ['gov-watch', runGovWatches, 'government'],
    ['discovery-fingerprint', fingerprintSeeds, 'discovery'],
    ['discovery-name-probes', probeNamesForAll, 'discovery'],
    ['discovery-seed-websites', findSeedWebsites, 'discovery'],
  ])('%s', async (name, job, purpose) => {
    runAllowed.mockResolvedValue({ ok: true });
    takeDue.mockResolvedValue(1);
    let seen: unknown;
    job.mockImplementation(async () => {
      seen = crawlContext();
      return { looked: 1, found: 0 };
    });
    await runHousekeeping(name);
    // No person waits for it: a stop, a pause and every daily limit hold it back
    expect(seen).toEqual({ purpose });
  });
});

describe.each([
  ['discovery-fingerprint', fingerprintSeeds],
  ['discovery-name-probes', probeNamesForAll],
  ['discovery-seed-websites', findSeedWebsites],
])('%s', (name, job) => {
  it.each([
    [
      'the engine is held back',
      () => runAllowed.mockResolvedValue(STOPPED),
      'The engine is stopped',
    ],
    [
      'the day has met its missing pages',
      () => discoveryHeld.mockResolvedValue('Discovery met 3000 missing pages today'),
      'Discovery met 3000 missing pages today',
    ],
    [
      'it is switched off in Settings',
      () => Object.assign(settings, { discoveryWebsitesPerDay: 0, discoveryNameProbesPerDay: 0 }),
      expect.stringContaining('off'),
    ],
  ])('asks nothing while %s', async (_why, setUp, skipped) => {
    runAllowed.mockResolvedValue({ ok: true });
    takeDue.mockResolvedValue(1);
    setUp();
    expect(await runHousekeeping(name)).toMatchObject({ skipped });
    expect(job).not.toHaveBeenCalled();
    expect(takeDue).not.toHaveBeenCalled();
  });
});

it('website checks take what is due by the clock, and wait when their share of new websites is gone', async () => {
  runAllowed.mockResolvedValue({ ok: true });
  takeDue.mockResolvedValue(2);
  fingerprintSeeds.mockImplementation(async ({ batch }: { batch: () => Promise<number> }) => ({
    seeds: await batch(),
  }));
  expect(await runHousekeeping('discovery-fingerprint')).toEqual({ seeds: 2 });
  expect(takeDue).toHaveBeenCalledWith('websites', 50);
  expect(discoveryHeld).toHaveBeenCalledWith({ websites: true });
});

it('lookups never outnumber the checks they feed; dead websites have what is left', async () => {
  runAllowed.mockResolvedValue({ ok: true });
  takeDue.mockResolvedValue(3);
  findSeedWebsites.mockResolvedValue({ looked: 1, found: 1 });
  relookDeadWebsites.mockResolvedValue({ looked: 2, found: 0 });
  expect(await runHousekeeping('discovery-seed-websites')).toEqual({
    looked: 1,
    found: 1,
    deadLooked: 2,
    deadFound: 0,
  });
  expect(takeDue).toHaveBeenCalledWith('lookups', 50);
  expect(findSeedWebsites).toHaveBeenCalledWith({ batch: 3 });
  expect(relookDeadWebsites).toHaveBeenCalledWith({ batch: 2 });
});
