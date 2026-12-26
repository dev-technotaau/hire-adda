/**
 * The nightly figures of each source (rollupDailyStats): visits to its jobs'
 * pages come from the visitor records (analytics/job-visits.ts), once the
 * day's rows are there, and the warehouse copy carries them.
 */
const mockSteps: string[] = [];
const mockEvents = jest.fn();
const mockUpsert = jest.fn();
const none = () => Promise.resolve([]);
const zero = () => Promise.resolve(0);

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobSource: { findMany: () => Promise.resolve([{ id: 's1', key: 'boards' }]) },
    externalJobLink: { count: zero },
    jobIngestRun: { findMany: none },
    jobOutboundClick: { findMany: none },
    savedJob: { count: zero },
    jobReport: { count: zero },
    $queryRaw: none,
    jobSourceDailyStat: {
      upsert: (args: { update: Record<string, unknown> }) => {
        mockSteps.push('row');
        return mockUpsert(args);
      },
      findMany: () => {
        mockSteps.push('read');
        return Promise.resolve([{ sourceId: 's1', detailViews: 7 }]);
      },
    },
  },
}));
jest.mock('../../analytics/job-visits', () => ({
  countSourceVisits: () => {
    mockSteps.push('count');
    return Promise.resolve(1);
  },
}));
jest.mock('../../kafka/producer', () => ({
  publishEvent: (...args: unknown[]) => Promise.resolve(mockEvents(...args)),
}));
jest.mock('../../config/redis', () => ({ redis: {} }));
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
jest.mock('../reconcile/liveness', () => ({ sampleDeadLinks: jest.fn() }));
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
jest.mock('../engine', () => ({ reportEngineState: jest.fn(), runAllowed: jest.fn() }));
jest.mock('../http/circuit', () => ({ refreshCircuitGauge: jest.fn() }));
jest.mock('../metrics', () => ({}));
jest.mock('../policy/global-settings', () => ({ getGlobalSettings: jest.fn() }));

import { rollupDailyStats } from '../housekeeping';

beforeEach(() => {
  mockSteps.length = 0;
  mockEvents.mockReset();
  mockUpsert.mockReset().mockResolvedValue({});
});

it('counts the visits once the day’s rows are there, and copies them on', async () => {
  await expect(rollupDailyStats(new Date('2026-12-24T06:00:00Z'))).resolves.toBe(1);
  expect(mockSteps).toEqual(['row', 'count', 'read']);
  // By Kafka, whose consumer in the API writes them to BigQuery: the worker can't reach it
  expect(mockEvents).toHaveBeenCalledWith(
    'ingest.source_daily',
    's1:2026-12-24',
    expect.objectContaining({
      day: '2026-12-24',
      sourceId: 's1',
      sourceKey: 'boards',
      detailViews: 7,
    })
  );
});

it('leaves a row’s visits as they were until they are counted', async () => {
  await rollupDailyStats(new Date('2026-12-24T06:00:00Z'));
  // Running a day again must not put 0 where its visits were
  expect(mockUpsert.mock.calls[0][0].update).not.toHaveProperty('detailViews');
});
