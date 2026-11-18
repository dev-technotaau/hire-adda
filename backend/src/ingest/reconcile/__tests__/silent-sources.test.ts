/**
 * A source we can't read leaves its jobs up (18 Nov 2026): the staleness fuse
 * soft-hid 1,055 open Workday jobs on 54 boards while Workday refused us. What
 * it hid comes back; the outage guard still watches for sources going silent
 * at the same time, which points to our side.
 */
const sourceFindMany = jest.fn();
const boardFindMany = jest.fn();
const linkCount = jest.fn();
const restoreSoftHidden = jest.fn();
const outageGauge = jest.fn();
const notifyAdmins = jest.fn();
const redisSet = jest.fn();
let engine: 'RUNNING' | 'PAUSED' | 'STOPPED' = 'RUNNING';
/** The known silences in Redis (null: none stored yet), and the outage notice's answer */
let stored: string | null = '[]';
let noticeFree = true;

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSource: { findMany: (...args: unknown[]) => sourceFindMany(...args) },
    jobSourceBoard: { findMany: (...args: unknown[]) => boardFindMany(...args) },
    externalJobLink: { count: (...args: unknown[]) => linkCount(...args) },
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: async () => stored,
    set: (...args: unknown[]) => redisSet(...args),
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: async () => ({ state: engine }),
}));
jest.mock('../../runner/context', () => ({
  effectivePublishMode: (s: { publishMode?: string }) => s.publishMode ?? 'AUTO',
  policiesFor: async () => ({ policy: { expiry: { staleFuseHours: null } } }),
}));
jest.mock('../../connectors/registry', () => ({
  connectorFor: (kind: string) => ({
    capabilities: () => ({
      multiBoard: kind === 'WORKDAY_SITEMAP',
      snapshot: kind === 'ADZUNA' ? 'query' : 'full',
    }),
  }),
}));
jest.mock('../../persist/lifecycle', () => ({
  SoftHideReason: { STALE_SOURCE: 'STALE_SOURCE' },
  restoreSoftHidden: (...args: unknown[]) => restoreSoftHidden(...args),
}));
jest.mock('../../metrics', () => ({
  ingestGlobalOutage: { set: (...args: unknown[]) => outageGauge(...args) },
}));
jest.mock('../../notify/admin', () => ({
  notifyAdmins: (...args: unknown[]) => notifyAdmins(...args),
}));

import { silentScopes, watchSilentSources } from '../silent-sources';

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/** A source read hourly, as the fuse saw it: its last success, its route and fetch operation. */
const source = (
  id: string,
  over: Partial<{
    kind: string;
    lastSuccessAgo: number;
    status: string;
    routeStatus: string;
    mode: string;
    publishMode: string;
  }> = {}
) => ({
  id,
  key: id,
  kind: over.kind ?? 'GREENHOUSE',
  config: {},
  status: over.status ?? 'ACTIVE',
  publishMode: over.publishMode,
  lastSuccessAt: ago(over.lastSuccessAgo ?? HOUR),
  createdAt: ago(400 * 24 * HOUR),
  route: { status: over.routeStatus ?? 'ACTIVE' },
  operations: [{ enabled: true, mode: over.mode ?? 'AUTO', intervalMinutes: 60 }],
});

/** The known silences the watch left in Redis */
const knownAfter = (): string[] => {
  const call = redisSet.mock.calls.find((c) => c[0] === 'ingest:silent:known');
  return call ? JSON.parse(call[1] as string) : [];
};
const threeQuiet = () =>
  sourceFindMany.mockResolvedValue([
    source('a', { lastSuccessAgo: 14 * HOUR }),
    source('b', { lastSuccessAgo: 15 * HOUR }),
    source('c', { lastSuccessAgo: 16 * HOUR }),
  ]);

beforeEach(() => {
  jest.clearAllMocks();
  engine = 'RUNNING';
  stored = '[]';
  noticeFree = true;
  restoreSoftHidden.mockResolvedValue(0);
  boardFindMany.mockResolvedValue([]);
  // 100 live jobs a source or board, of 20,000 in all
  linkCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    'boardId' in where || 'sourceId' in where ? 100 : 20_000
  );
  redisSet.mockImplementation(async (key: string) =>
    key === 'ingest:outage-notice' && !noticeFree ? null : 'OK'
  );
});

describe('silentScopes', () => {
  it('counts a source silent after three of its cadences, 12 hours at least', async () => {
    sourceFindMany.mockResolvedValue([
      source('quiet', { lastSuccessAgo: 13 * HOUR }),
      source('fine', { lastSuccessAgo: 11 * HOUR }),
    ]);
    const scopes = await silentScopes();
    expect(scopes.map((s) => s.label)).toEqual(['quiet']);
    expect(scopes[0]).toMatchObject({ sourceId: 'quiet', boardId: null, deliberate: false });
  });

  it("judges a source with boards by each board's own cadence", async () => {
    sourceFindMany.mockResolvedValue([source('wd', { kind: 'WORKDAY_SITEMAP' })]);
    boardFindMany.mockResolvedValue([
      // Read daily: silent after 72 hours
      {
        id: 'b1',
        boardKey: 'kotak',
        cadenceMinutes: 1440,
        lastSuccessAt: ago(4 * 24 * HOUR),
        status: 'ACTIVE',
      },
      {
        id: 'b2',
        boardKey: 'cisco',
        cadenceMinutes: 1440,
        lastSuccessAt: ago(2 * 24 * HOUR),
        status: 'ACTIVE',
      },
      {
        id: 'b3',
        boardKey: 'nxp',
        cadenceMinutes: 1440,
        lastSuccessAt: ago(5 * 24 * HOUR),
        status: 'PAUSED',
      },
    ]);
    const scopes = await silentScopes();
    expect(scopes.map((s) => [s.boardId, s.deliberate])).toEqual([
      ['b1', false],
      ['b3', true],
    ]);
  });

  it('never counts a query source, one run by hand or one a person publishes', async () => {
    sourceFindMany.mockResolvedValue([
      source('adzuna', { kind: 'ADZUNA', lastSuccessAgo: 99 * HOUR }),
      source('by-hand', { mode: 'MANUAL', lastSuccessAgo: 99 * HOUR }),
      source('reviewed', { publishMode: 'MANUAL', lastSuccessAgo: 99 * HOUR }),
    ]);
    expect(await silentScopes()).toEqual([]);
  });

  it('marks a silence on purpose: a paused source or route, or the engine not running', async () => {
    sourceFindMany.mockResolvedValue([
      source('paused', { status: 'PAUSED', lastSuccessAgo: 20 * HOUR }),
      source('route-paused', { routeStatus: 'PAUSED', lastSuccessAgo: 20 * HOUR }),
    ]);
    expect((await silentScopes()).every((s) => s.deliberate)).toBe(true);
    engine = 'PAUSED';
    sourceFindMany.mockResolvedValue([source('quiet', { lastSuccessAgo: 20 * HOUR })]);
    expect((await silentScopes())[0].deliberate).toBe(true);
  });
});

describe('watchSilentSources', () => {
  it('brings back what was hidden for a silent source, and hides nothing', async () => {
    restoreSoftHidden.mockResolvedValue(1055);
    sourceFindMany.mockResolvedValue([source('quiet', { lastSuccessAgo: 20 * HOUR })]);
    const out = await watchSilentSources();
    expect(restoreSoftHidden).toHaveBeenCalledWith({}, ['STALE_SOURCE']);
    expect(out).toEqual({ restored: 1055, silent: 1, outage: false });
  });

  it('raises the outage guard when sources go silent at the same time', async () => {
    threeQuiet();
    const out = await watchSilentSources();
    expect(out.outage).toBe(true);
    expect(outageGauge).toHaveBeenLastCalledWith(1);
    expect(notifyAdmins).toHaveBeenCalledTimes(1);
    // They stay new while it lasts
    expect(knownAfter()).toEqual([]);
  });

  it('lets a silence it already let pass go on, however long', async () => {
    stored = JSON.stringify(['source:a', 'source:b', 'source:c']);
    sourceFindMany.mockResolvedValue([
      source('a', { lastSuccessAgo: 5 * 24 * HOUR }),
      source('b', { lastSuccessAgo: 6 * 24 * HOUR }),
      source('c', { lastSuccessAgo: 7 * 24 * HOUR }),
    ]);
    const out = await watchSilentSources();
    expect(out).toMatchObject({ silent: 3, outage: false });
    expect(outageGauge).toHaveBeenLastCalledWith(0);
    expect(notifyAdmins).not.toHaveBeenCalled();
  });

  it('knows a silence it let pass from then on, and forgets one that ended', async () => {
    stored = JSON.stringify(['source:gone']);
    sourceFindMany.mockResolvedValue([source('quiet', { lastSuccessAgo: 20 * HOUR })]);
    await watchSilentSources();
    expect(knownAfter()).toEqual(['source:quiet']);
  });

  it("takes its first watch's silences as known ones, not an outage", async () => {
    stored = null;
    threeQuiet();
    const out = await watchSilentSources();
    expect(out.outage).toBe(false);
    expect(outageGauge).toHaveBeenLastCalledWith(0);
    expect(knownAfter()).toEqual(['source:a', 'source:b', 'source:c']);
  });

  it('tells the admins of an outage at most every six hours', async () => {
    threeQuiet();
    noticeFree = false;
    const out = await watchSilentSources();
    expect(out.outage).toBe(true);
    expect(notifyAdmins).not.toHaveBeenCalled();
  });

  it('reports no outage while the engine is stopped, and none for those silences once it starts', async () => {
    engine = 'STOPPED';
    threeQuiet();
    const out = await watchSilentSources();
    expect(out.outage).toBe(false);
    expect(outageGauge).toHaveBeenLastCalledWith(0);
    expect(knownAfter()).toEqual(['source:a', 'source:b', 'source:c']);
  });
});
