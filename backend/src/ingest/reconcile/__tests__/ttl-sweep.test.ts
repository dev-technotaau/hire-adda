/**
 * Past its time-to-live, a job read from its own page (Workday, careers sites)
 * is decided by that page: a site's list of its newest 100 jobs stops listing
 * open ones (17 Nov 2026: 567 Workday jobs closed as unseen). No answer keeps
 * it up (18 Nov 2026: 590 more closed in two weeks, their checks refused), and
 * a job whose board we can't read waits: Workday's refusals had 1,055 open
 * jobs on their way to closing as unseen.
 */
const findMany = jest.fn();
const linkUpdate = jest.fn();
const linkCount = jest.fn();
const closeRecord = jest.fn();
const reopenRecord = jest.fn();
const promoteDuplicate = jest.fn();
const queueLivenessCheck = jest.fn();
const silentScopes = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => linkUpdate(...args),
      count: (...args: unknown[]) => linkCount(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { DEADLINE: 'DEADLINE', TTL: 'TTL', MAX_AGE: 'MAX_AGE' },
  closeRecord: (...args: unknown[]) => closeRecord(...args),
  reopenRecord: (...args: unknown[]) => reopenRecord(...args),
}));
jest.mock('../../warehouse/actions', () => ({
  promoteDuplicate: (...args: unknown[]) => promoteDuplicate(...args),
}));
jest.mock('../liveness', () => ({
  queueLivenessCheck: (...args: unknown[]) => queueLivenessCheck(...args),
  queueLivenessChecks: jest.fn(),
  readsPostingPages: (s: { kind: string; config: { mode?: string } | null }) =>
    s.kind === 'WORKDAY_SITEMAP' || (s.kind === 'JSONLD' && s.config?.mode !== 'feed'),
}));
jest.mock('../silent-sources', () => ({
  silentScopes: (...args: unknown[]) => silentScopes(...args),
  scopeKey: (s: { sourceId: string; boardId: string | null }) =>
    s.boardId ?? `source:${s.sourceId}`,
}));

import { reopenUnansweredClosures, ttlSweep } from '../expiry';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);

const record = (
  id: string,
  over: {
    kind?: string;
    ttlAgo?: number;
    lastSeenBeforeTtl?: number;
    lastLivenessAgo?: number;
    postedAgo?: number;
  } = {}
) => {
  const ttlExpiresAt = ago(over.ttlAgo ?? DAY);
  return {
    id,
    sourceId: 's1',
    boardId: 'b1',
    jobPostId: `j-${id}`,
    clusterId: null,
    ttlExpiresAt,
    lastSeenAt: new Date(ttlExpiresAt.getTime() - (over.lastSeenBeforeTtl ?? 12 * DAY)),
    lastLivenessAt: over.lastLivenessAgo === undefined ? null : ago(over.lastLivenessAgo),
    sourcePostedAt: ago(over.postedAgo ?? 40 * DAY),
    firstSeenAt: ago(over.postedAgo ?? 40 * DAY),
    sourceExpiresAt: null,
    source: {
      key: 'src',
      kind: over.kind ?? 'WORKDAY_SITEMAP',
      config: {},
      category: 'ATS_PUBLIC',
      policy: null,
      route: { defaults: null },
    },
  };
};

/** Board b1 unread past its cadences */
const silentBoard = () =>
  silentScopes.mockResolvedValue([{ label: 'wd/kotak', sourceId: 's1', boardId: 'b1' }]);

/** The sweep's three walks: deadlines, then time-to-live, then jobs closed outside the engine. */
function due(ttlRecords: unknown[]) {
  findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(ttlRecords).mockResolvedValueOnce([]);
}

beforeEach(() => {
  jest.clearAllMocks();
  closeRecord.mockResolvedValue(true);
  queueLivenessCheck.mockResolvedValue(undefined);
  linkUpdate.mockResolvedValue({});
  silentScopes.mockResolvedValue([]);
});

describe('ttlSweep', () => {
  it("checks a page-read job's page before closing it, within three days of its time-to-live", async () => {
    due([record('wd')]);
    const out = await ttlSweep();
    expect(queueLivenessCheck).toHaveBeenCalledWith('wd', 'ttl');
    expect(closeRecord).not.toHaveBeenCalled();
    expect(out).toEqual({ ttl: 0, deadline: 0, pageChecks: 1, waiting: 0 });
  });

  it('asks for a page check at most once an hour', async () => {
    due([record('wd', { lastLivenessAgo: 10 * 60_000 })]);
    const out = await ttlSweep();
    expect(queueLivenessCheck).not.toHaveBeenCalled();
    expect(closeRecord).not.toHaveBeenCalled();
    expect(out.pageChecks).toBe(0);
  });

  it('keeps it up when no check answered within three days, and asks again daily', async () => {
    due([
      record('wd', { ttlAgo: 4 * DAY }),
      record('asked', { ttlAgo: 4 * DAY, lastLivenessAgo: 2 * HOUR }),
      record('due', { ttlAgo: 9 * DAY, lastLivenessAgo: 25 * HOUR }),
    ]);
    const out = await ttlSweep();
    expect(closeRecord).not.toHaveBeenCalled();
    expect(queueLivenessCheck.mock.calls.map((c) => c[0])).toEqual(['wd', 'due']);
    expect(out).toEqual({ ttl: 0, deadline: 0, pageChecks: 2, waiting: 0 });
  });

  it('closes a job read from its page at its hard maximum age, without asking', async () => {
    due([record('old', { postedAgo: 366 * DAY })]);
    await ttlSweep();
    expect(closeRecord).toHaveBeenCalledWith(expect.objectContaining({ reason: 'MAX_AGE' }));
    expect(queueLivenessCheck).not.toHaveBeenCalled();
  });

  it('closes at once a listed job its hard maximum age ended while still listed', async () => {
    due([record('old', { kind: 'GREENHOUSE', lastSeenBeforeTtl: HOUR })]);
    await ttlSweep();
    expect(closeRecord).toHaveBeenCalledWith(expect.objectContaining({ reason: 'MAX_AGE' }));
    expect(queueLivenessCheck).not.toHaveBeenCalled();
  });

  it("closes a list source's job as before, and a careers-site feed's", async () => {
    due([
      record('gh', { kind: 'GREENHOUSE' }),
      {
        ...record('feed', { kind: 'JSONLD' }),
        source: { key: 'src', kind: 'JSONLD', config: { mode: 'feed' } },
      },
    ]);
    const out = await ttlSweep();
    expect(closeRecord).toHaveBeenCalledTimes(2);
    expect(out.ttl).toBe(2);
  });

  it('walks the expired records by id, so a waiting one never stops the walk', async () => {
    due([record('a')]);
    await ttlSweep();
    const query = findMany.mock.calls[1][0];
    expect(query.orderBy).toEqual({ id: 'asc' });
    expect(query.where.ttlExpiresAt.lte).toBeInstanceOf(Date);
  });
});

describe('ttlSweep, for a source or board we can not read', () => {
  it('lets the job wait a day at a time, whether its page or its list is read', async () => {
    silentBoard();
    due([
      record('wd', { ttlAgo: 4 * DAY }),
      record('gh', { kind: 'GREENHOUSE', ttlAgo: 20 * DAY }),
    ]);
    const out = await ttlSweep();
    expect(closeRecord).not.toHaveBeenCalled();
    expect(queueLivenessCheck).not.toHaveBeenCalled();
    expect(linkUpdate).toHaveBeenCalledTimes(2);
    const next = linkUpdate.mock.calls[0][0].data.ttlExpiresAt as Date;
    expect(Math.abs(next.getTime() - (Date.now() + DAY))).toBeLessThan(60_000);
    expect(out).toEqual({ ttl: 0, deadline: 0, pageChecks: 0, waiting: 2 });
  });

  it('still closes it at its hard maximum age', async () => {
    silentBoard();
    due([record('old', { postedAgo: 400 * DAY })]);
    const out = await ttlSweep();
    expect(linkUpdate).not.toHaveBeenCalled();
    expect(closeRecord).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'MAX_AGE', sourceKey: 'src' })
    );
    expect(out.ttl).toBe(1);
  });

  it('closes a job on a board read lately as before', async () => {
    silentScopes.mockResolvedValue([{ label: 'wd/other', sourceId: 's1', boardId: 'b2' }]);
    due([record('gh', { kind: 'GREENHOUSE' })]);
    const out = await ttlSweep();
    expect(closeRecord).toHaveBeenCalledWith(expect.objectContaining({ reason: 'TTL' }));
    expect(out.waiting).toBe(0);
  });

  it('reads which scopes are silent once a sweep, and only when a job is due', async () => {
    due([]);
    await ttlSweep();
    expect(silentScopes).not.toHaveBeenCalled();
    due([record('a'), record('b')]);
    await ttlSweep();
    expect(silentScopes).toHaveBeenCalledTimes(1);
  });
});

describe('reopenUnansweredClosures', () => {
  /** A job closed as TTL days ago, its page never having answered */
  const closed = (id: string, over: Parameters<typeof record>[1] = {}, extra = {}) => ({
    ...record(id, { ttlAgo: 6 * DAY, ...over }),
    state: 'CLOSED',
    closedReason: 'TTL',
    livenessStatus: 'ERROR',
    ...extra,
  });

  beforeEach(() => {
    reopenRecord.mockResolvedValue(true);
    linkCount.mockResolvedValue(0);
  });

  it('reopens a job its page never answered for, and gives it a day', async () => {
    findMany.mockResolvedValueOnce([closed('wd')]);
    expect(await reopenUnansweredClosures()).toBe(1);
    expect(reopenRecord).toHaveBeenCalledWith({ link: expect.objectContaining({ id: 'wd' }) });
    const next = linkUpdate.mock.calls[0][0].data.ttlExpiresAt as Date;
    expect(Math.abs(next.getTime() - (Date.now() + DAY))).toBeLessThan(60_000);
  });

  it('leaves closed a job that really ended, or whose copy is live in its place', async () => {
    findMany.mockResolvedValueOnce([
      closed('deadline', {}, { sourceExpiresAt: ago(DAY) }),
      closed('old', { postedAgo: 400 * DAY }),
      closed('listed', { kind: 'GREENHOUSE' }),
      closed('copied', {}, { clusterId: 'c1' }),
    ]);
    linkCount.mockResolvedValue(1);
    expect(await reopenUnansweredClosures()).toBe(0);
    expect(reopenRecord).not.toHaveBeenCalled();
    expect(linkCount).toHaveBeenCalledWith({
      where: { clusterId: 'c1', id: { not: 'copied' }, state: { in: ['ACTIVE', 'HIDDEN_TEMP'] } },
    });
  });

  it('looks only at the last 30 days of TTL closures with a page that never said gone', async () => {
    findMany.mockResolvedValueOnce([]);
    await reopenUnansweredClosures();
    const { where } = findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      state: 'CLOSED',
      closedReason: 'TTL',
      jobPostId: { not: null },
      livenessStatus: { not: 'GONE' },
    });
    const since = Date.now() - (where.closedAt.gte as Date).getTime();
    expect(Math.abs(since - 30 * DAY)).toBeLessThan(60_000);
  });
});
