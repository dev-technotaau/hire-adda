/**
 * Rejections a changed rule may now accept, whose board no longer lists them
 * (Workday's newest-100 sitemaps): read again from their own page; a gone one
 * is closed, an open one decided again.
 */
const findMany = jest.fn();
const linkUpdate = jest.fn();
const exists = jest.fn();
const redisSet = jest.fn();
const redisDel = jest.fn();
const runAllowed = jest.fn();
const loadSource = jest.fn();
const legalGate = jest.fn();
const readJobPage = jest.fn();
const reprocessRecords = jest.fn();
const addVersion = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => linkUpdate(...args),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ externalJobLink: { update: (...args: unknown[]) => linkUpdate(...args) } }),
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    exists: (...args: unknown[]) => exists(...args),
    set: (...args: unknown[]) => redisSet(...args),
    del: async (...args: unknown[]) => redisDel(...args),
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../engine', () => ({ runAllowed: (...args: unknown[]) => runAllowed(...args) }));
jest.mock('../../runner/context', () => ({
  loadSource: (...args: unknown[]) => loadSource(...args),
}));
jest.mock('../../connectors/registry', () => ({
  legalGate: (...args: unknown[]) => legalGate(...args),
}));
jest.mock('../../connectors/jsonld', () => ({
  readJobPage: (...args: unknown[]) => readJobPage(...args),
}));
jest.mock('../../http/client', () => ({ ingestHttp: {} }));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { SOURCE_CLOSED: 'SOURCE_CLOSED', TTL: 'TTL' },
  addVersion: (...args: unknown[]) => addVersion(...args),
}));
jest.mock('../../warehouse/edit', () => ({
  reprocessRecords: (...args: unknown[]) => reprocessRecords(...args),
}));

import { CrawlHeldError } from '../../http/held';
import { recheckRejected } from '../recheck-rejected';

const board = {
  id: 'b1',
  boardKey: 'jabil|wd5|Jabil_Careers',
  careersUrl: null,
  primaryDomain: 'jabil.com',
  displayName: 'Jabil',
  legalBasis: null,
  consentAt: null,
  status: 'ACTIVE',
};
const record = (id: string, state = 'REJECTED') => ({
  id,
  state,
  sourceId: 's1',
  sourceUrl: `https://jabil.wd5.myworkdayjobs.com/Jabil_Careers/job/Ranjangaon/${id}`,
  board,
});

beforeEach(() => {
  jest.clearAllMocks();
  runAllowed.mockResolvedValue({ ok: true });
  exists.mockResolvedValue(0);
  redisSet.mockResolvedValue('OK');
  loadSource.mockResolvedValue({
    id: 's1',
    key: 'workday',
    kind: 'WORKDAY_SITEMAP',
    medium: 'SITEMAP_JSONLD',
    config: {},
  });
  legalGate.mockReturnValue(null);
  linkUpdate.mockResolvedValue({ id: 'x', version: 2 });
  addVersion.mockResolvedValue(3);
  reprocessRecords.mockResolvedValue({ runIds: ['r1'] });
});

describe('recheckRejected', () => {
  it('asks only for marked engine rejections, hidden copies with no group and lately expired jobs, of page-reading sources not listed for a day and a half', async () => {
    findMany.mockResolvedValueOnce([]);
    await recheckRejected();
    const where = findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      OR: [
        { state: 'REJECTED', rejectedBy: null, contentHash: 'reprocess' },
        { state: 'DUPLICATE', clusterId: null },
        { state: 'CLOSED', closedReason: 'TTL', jobPostId: { not: null } },
      ],
      source: { kind: { in: ['WORKDAY_SITEMAP', 'JSONLD'] }, status: 'ACTIVE' },
      board: { status: 'ACTIVE' },
    });
    const unseenFor = Date.now() - (where.lastSeenAt.lt as Date).getTime();
    expect(Math.round(unseenFor / 3_600_000)).toBe(36);
    // Only while an expired job can still come back: 30 days
    const closedFor = Date.now() - (where.OR[2].closedAt.gte as Date).getTime();
    expect(Math.round(closedFor / 86_400_000)).toBe(30);
  });

  it('decides an expired job still on its page again, and leaves a gone one closed', async () => {
    // Workday sitemaps of the newest 100 stop listing open jobs (17 Nov 2026: 567 expired)
    findMany.mockResolvedValueOnce([record('open', 'CLOSED'), record('gone', 'CLOSED')]);
    readJobPage.mockResolvedValueOnce([{ externalId: 'open' }]).mockResolvedValueOnce('gone');
    const out = await recheckRejected();
    expect(out).toEqual({ read: 2, closed: 0, decidedAgain: 1 });
    expect(reprocessRecords).toHaveBeenCalledWith(['open'], null);
    expect(linkUpdate).not.toHaveBeenCalled();
  });

  it('closes a job gone from its page, and decides an open one again', async () => {
    findMany.mockResolvedValueOnce([record('gone'), record('open')]);
    readJobPage.mockResolvedValueOnce('gone').mockResolvedValueOnce([{ externalId: 'open' }]);
    const out = await recheckRejected();
    expect(out).toEqual({ read: 2, closed: 1, decidedAgain: 1 });
    expect(linkUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'gone' },
        data: expect.objectContaining({ state: 'CLOSED', closedReason: 'SOURCE_CLOSED' }),
      })
    );
    expect(addVersion).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'x', version: 2 },
      expect.objectContaining({ action: 'CLOSED' })
    );
    // From its stored item, under today's rules, as the warehouse's Recheck does.
    expect(reprocessRecords).toHaveBeenCalledWith(['open'], null);
    expect(readJobPage).toHaveBeenCalledWith(
      expect.objectContaining({ info: expect.objectContaining({ board: expect.anything() }) }),
      record('open').sourceUrl
    );
  });

  it('tries an unreadable page again a day later, and leaves the record as it is', async () => {
    findMany.mockResolvedValueOnce([record('blocked')]);
    readJobPage.mockRejectedValueOnce(new Error('robots.txt disallows HireAddaBot'));
    const out = await recheckRejected();
    expect(out).toEqual({ read: 1, closed: 0, decidedAgain: 0 });
    expect(redisSet).toHaveBeenCalledWith(
      'ingest:recheck-rejected:tried:blocked',
      '1',
      'EX',
      86_400
    );
    expect(linkUpdate).not.toHaveBeenCalled();
    expect(reprocessRecords).not.toHaveBeenCalled();
  });

  it('skips a record tried in the last day, and a board behind a legal gate', async () => {
    findMany.mockResolvedValueOnce([record('tried'), record('gated')]);
    exists.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    legalGate.mockReturnValueOnce('Workday needs counsel’s clearance');
    const out = await recheckRejected();
    expect(out).toEqual({ read: 0, closed: 0, decidedAgain: 0 });
    expect(readJobPage).not.toHaveBeenCalled();
  });

  it('stops at a page the engine held back: it wasn’t tried, and the rest wait', async () => {
    findMany.mockResolvedValueOnce([record('open'), record('held'), record('next')]);
    readJobPage
      .mockResolvedValueOnce([{ externalId: 'open' }])
      .mockRejectedValueOnce(new CrawlHeldError('stopped', 'The engine is stopped'));
    const out = await recheckRejected();
    expect(out).toEqual({ read: 1, closed: 0, decidedAgain: 1, skipped: 'The engine is stopped' });
    expect(readJobPage).toHaveBeenCalledTimes(2);
    // Free to be tried again, not in a day
    expect(redisDel).toHaveBeenCalledWith('ingest:recheck-rejected:tried:held');
  });

  it('reads nothing while the engine is held back', async () => {
    runAllowed.mockResolvedValueOnce({ ok: false, reason: 'The engine is paused' });
    const out = await recheckRejected();
    expect(out).toMatchObject({ read: 0, skipped: 'The engine is paused' });
    expect(findMany).not.toHaveBeenCalled();
  });
});
