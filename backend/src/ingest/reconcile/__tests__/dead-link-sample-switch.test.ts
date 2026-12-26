/**
 * The dead-link sample stops when the engine does (23 Nov 2026): it asks
 * before each page, the source it cut short isn't recorded (a few pages would
 * skew that source's rate for the day), and no other source is sampled.
 */
const findSources = jest.fn();
const sampleIds = jest.fn();
const findLink = jest.fn();
const upsertStat = jest.fn();
const request = jest.fn();
const queueAdd = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSource: { findMany: (...args: unknown[]) => findSources(...args) },
    $queryRaw: (...args: unknown[]) => sampleIds(...args),
    externalJobLink: { findUnique: (...args: unknown[]) => findLink(...args) },
    jobSourceDailyStat: { upsert: (...args: unknown[]) => upsertStat(...args) },
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: { incr: jest.fn().mockResolvedValue(1), expire: jest.fn().mockResolvedValue(1) },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../http/client', () => ({
  ingestHttp: { request: (...args: unknown[]) => request(...args) },
}));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: async () => ({ livenessBudgetPerDay: 1000 }),
}));
jest.mock('../../metrics', () => ({
  livenessChecksTotal: { inc: jest.fn() },
  ingestDeadLinkRate: { set: jest.fn() },
}));
jest.mock('../../queues', () => ({
  ingestLivenessQueue: { add: (...args: unknown[]) => queueAdd(...args) },
}));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { LINK_GONE: 'LINK_GONE' },
  closeRecord: jest.fn(),
}));
jest.mock('../../warehouse/actions', () => ({ promoteDuplicate: jest.fn() }));
jest.mock('../../notify/admin', () => ({ notifyAdmins: jest.fn() }));
jest.mock('../../reports', () => ({ hideIfReportedClosed: jest.fn().mockResolvedValue(false) }));
jest.mock('../../connectors/registry', () => ({
  connectorFor: () => ({ capabilities: () => ({ clickUrlIsTracking: false }) }),
}));

import { CrawlHeldError } from '../../http/held';
import { sampleDeadLinks } from '../liveness';

const source = (key: string) => ({
  id: `src-${key}`,
  key,
  displayName: key,
  policy: {},
  config: {},
  category: 'ATS',
  kind: 'GREENHOUSE',
});
const PAGE = 'https://job-boards.greenhouse.io/acme/jobs/123';

/** keepGoing answering `answers` in turn, then false */
const answering = (...answers: boolean[]) => {
  const fn = jest.fn(async () => answers.shift() ?? false);
  return fn;
};

beforeEach(() => {
  findSources.mockReset();
  findSources.mockResolvedValue([source('a'), source('b')]);
  sampleIds.mockReset();
  sampleIds.mockResolvedValue([{ id: 'l1' }, { id: 'l2' }]);
  findLink.mockReset();
  findLink.mockResolvedValue({ applyUrl: PAGE, sourceUrl: PAGE });
  upsertStat.mockReset();
  request.mockReset();
  request.mockResolvedValue({ outcome: 'http_error', status: 404 });
  queueAdd.mockReset();
  queueAdd.mockResolvedValue({});
});

it('reads no page once the engine is held back', async () => {
  const keepGoing = answering();
  expect(await sampleDeadLinks({ keepGoing })).toEqual([]);
  expect(keepGoing).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  expect(upsertStat).not.toHaveBeenCalled();
  // Only the first source's sample was listed (the database), and nothing after it
  expect(sampleIds).toHaveBeenCalledTimes(1);
});

it('stops between pages: the source cut short is not recorded, the next is not sampled', async () => {
  const keepGoing = answering(true);
  expect(await sampleDeadLinks({ keepGoing })).toEqual([]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(upsertStat).not.toHaveBeenCalled();
  expect(sampleIds).toHaveBeenCalledTimes(1);
});

it('ends at a page the engine holds back: a stop between the question and the request', async () => {
  request
    .mockResolvedValueOnce({ outcome: 'http_error', status: 404 })
    .mockRejectedValue(new CrawlHeldError('stopped', 'The engine is stopped'));
  expect(await sampleDeadLinks({ keepGoing: answering(true, true, true, true) })).toEqual([]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(upsertStat).not.toHaveBeenCalled();
  expect(sampleIds).toHaveBeenCalledTimes(1);
});

it('without the question, every page of every source is read', async () => {
  findLink.mockResolvedValue(null);
  expect(await sampleDeadLinks()).toEqual([]);
  expect(sampleIds).toHaveBeenCalledTimes(2);
  expect(findLink).toHaveBeenCalledTimes(4);
});
