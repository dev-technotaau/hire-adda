/**
 * Past its time-to-live, a job read from its own page (Workday, careers sites)
 * is checked on that page before it closes: a site's list of its newest 100
 * jobs stops listing open ones (17 Nov 2026: 567 Workday jobs closed as unseen).
 */
const findMany = jest.fn();
const linkUpdate = jest.fn();
const closeRecord = jest.fn();
const promoteDuplicate = jest.fn();
const queueLivenessCheck = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => linkUpdate(...args),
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

import { ttlSweep } from '../expiry';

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
  } = {}
) => {
  const ttlExpiresAt = ago(over.ttlAgo ?? DAY);
  return {
    id,
    sourceId: 's1',
    jobPostId: `j-${id}`,
    clusterId: null,
    ttlExpiresAt,
    lastSeenAt: new Date(ttlExpiresAt.getTime() - (over.lastSeenBeforeTtl ?? 12 * DAY)),
    lastLivenessAt: over.lastLivenessAgo === undefined ? null : ago(over.lastLivenessAgo),
    source: { key: 'src', kind: over.kind ?? 'WORKDAY_SITEMAP', config: {} },
  };
};

/** The sweep's three walks: deadlines, then time-to-live, then jobs closed outside the engine. */
function due(ttlRecords: unknown[]) {
  findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(ttlRecords).mockResolvedValueOnce([]);
}

beforeEach(() => {
  jest.clearAllMocks();
  closeRecord.mockResolvedValue(true);
  queueLivenessCheck.mockResolvedValue(undefined);
});

describe('ttlSweep', () => {
  it("checks a page-read job's page before closing it, within three days of its time-to-live", async () => {
    due([record('wd')]);
    const out = await ttlSweep();
    expect(queueLivenessCheck).toHaveBeenCalledWith('wd', 'ttl');
    expect(closeRecord).not.toHaveBeenCalled();
    expect(out).toEqual({ ttl: 0, deadline: 0, pageChecks: 1 });
  });

  it('asks for a page check at most once an hour', async () => {
    due([record('wd', { lastLivenessAgo: 10 * 60_000 })]);
    const out = await ttlSweep();
    expect(queueLivenessCheck).not.toHaveBeenCalled();
    expect(closeRecord).not.toHaveBeenCalled();
    expect(out.pageChecks).toBe(0);
  });

  it('closes it as TTL when no check found the job within the grace', async () => {
    due([record('wd', { ttlAgo: 4 * DAY })]);
    const out = await ttlSweep();
    expect(closeRecord).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'TTL', sourceKey: 'src' })
    );
    expect(queueLivenessCheck).not.toHaveBeenCalled();
    expect(out.ttl).toBe(1);
  });

  it('closes at once a job its hard maximum age ended while still listed', async () => {
    due([record('old', { lastSeenBeforeTtl: HOUR })]);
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
