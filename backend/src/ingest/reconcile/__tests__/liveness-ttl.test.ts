/**
 * A check that finds a job on its own page (Workday, careers sites) is a
 * sighting: the job's time-to-live rolls, as a run's sighting would roll it.
 * A site's list that stops at its newest 100 jobs stops listing open ones.
 */
const findLink = jest.fn();
const findSource = jest.fn();
const linkUpdate = jest.fn();
const request = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findUnique: (...args: unknown[]) => findLink(...args),
      update: (...args: unknown[]) => linkUpdate(...args),
    },
    jobSource: { findUnique: (...args: unknown[]) => findSource(...args) },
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
  getGlobalSettings: async () => ({
    livenessBudgetPerDay: 1000,
    publicApiFullText: true,
    ranking: { defaultExternalWeight: 1 },
  }),
}));
jest.mock('../../metrics', () => ({
  livenessChecksTotal: { inc: jest.fn() },
  ingestDeadLinkRate: { set: jest.fn() },
}));
jest.mock('../../queues', () => ({ ingestLivenessQueue: { add: jest.fn() } }));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { LINK_GONE: 'LINK_GONE' },
  closeRecord: jest.fn(),
}));
jest.mock('../../warehouse/actions', () => ({ promoteDuplicate: jest.fn() }));
jest.mock('../../notify/admin', () => ({ notifyAdmins: jest.fn() }));
jest.mock('../../connectors/registry', () => ({
  connectorFor: () => ({ capabilities: () => ({ clickUrlIsTracking: false }) }),
}));

import { checkLink } from '../liveness';

const DAY = 86_400_000;
const PAGE = 'https://acme.wd5.myworkdayjobs.com/External/job/Bengaluru/Data-Analyst_R1';
const posting = `<html><script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'JobPosting',
  title: 'Data Analyst',
})}</script></html>`;

const link = (kind: string, ttlInDays: number) => ({
  id: 'l1',
  state: 'ACTIVE',
  sourceId: 's1',
  applyUrl: PAGE,
  sourceUrl: PAGE,
  sourcePostedAt: new Date(Date.now() - 10 * DAY),
  sourceExpiresAt: null,
  firstSeenAt: new Date(Date.now() - 10 * DAY),
  ttlExpiresAt: new Date(Date.now() + ttlInDays * DAY),
  livenessGoneAt: null,
  clusterId: null,
  source: { key: 'src', category: 'CAREERS_SITE', kind, config: {} },
});

beforeEach(() => {
  jest.clearAllMocks();
  linkUpdate.mockResolvedValue({});
  request.mockResolvedValue({ outcome: 'ok', status: 200, url: PAGE, body: posting });
  findSource.mockResolvedValue({
    id: 's1',
    category: 'CAREERS_SITE',
    legalBasis: 'PUBLIC_CAREERS_API',
    policy: {},
    route: { defaults: {} },
  });
});

describe('a check that finds the job on its page', () => {
  it('rolls the time-to-live of a job read from its own page', async () => {
    findLink.mockResolvedValue(link('WORKDAY_SITEMAP', 1));
    await expect(checkLink('l1')).resolves.toBe('LIVE');
    const { data } = linkUpdate.mock.calls[0][0];
    expect(data.livenessStatus).toBe('LIVE');
    // Posted 10 days ago: the 14-day horizon, well within the hard maximum age
    expect(Math.round((data.ttlExpiresAt.getTime() - Date.now()) / DAY)).toBe(14);
  });

  it('never shortens a time-to-live already further out', async () => {
    findLink.mockResolvedValue(link('WORKDAY_SITEMAP', 20));
    await checkLink('l1');
    expect(linkUpdate.mock.calls[0][0].data.ttlExpiresAt).toBeUndefined();
  });

  it("leaves a list source's time-to-live to its runs", async () => {
    findLink.mockResolvedValue(link('GREENHOUSE', 1));
    await checkLink('l1');
    expect(linkUpdate.mock.calls[0][0].data.ttlExpiresAt).toBeUndefined();
    expect(findSource).not.toHaveBeenCalled();
  });
});
