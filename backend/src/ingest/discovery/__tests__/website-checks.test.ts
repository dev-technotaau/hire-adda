/**
 * The website-check batch (19 Nov 2026): a check that fails in our own code is
 * `error` with its message, not `unreachable`; an employer on Keka gets a
 * careers-site board reading Keka's list of its jobs; every seed checked
 * before is sent back once; an ATS host no source reads is a careers-site
 * candidate. A board found for a source that approves discovered boards is
 * approved as it's filed, as the source's weekly Discover run would.
 */
const seedFindMany = jest.fn();
const seedUpdate = jest.fn();
const seedUpdateMany = jest.fn();
const configFind = jest.fn();
const configUpsert = jest.fn();
const sourceFindMany = jest.fn();
const routeFind = jest.fn();
const boardFind = jest.fn();
const boardCreate = jest.fn();
const boardUpdate = jest.fn();
const approve = jest.fn();
const fingerprint = jest.fn();
const findSite = jest.fn();
const fetchBoard = jest.fn();
/** The careers-site reader's source row */
let careersSource: Record<string, unknown>;
/** Boards on file, by `{sourceId}|{boardKey}` */
const filed = new Map<string, Record<string, unknown>>();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    jobSource: { findMany: (...args: unknown[]) => sourceFindMany(...args) },
    jobRoute: { findUnique: (...args: unknown[]) => routeFind(...args) },
    systemConfig: {
      findUnique: (...args: unknown[]) => configFind(...args),
      upsert: (...args: unknown[]) => configUpsert(...args),
    },
    ingestDiscoverySeed: {
      findMany: (...args: unknown[]) => seedFindMany(...args),
      update: (...args: unknown[]) => seedUpdate(...args),
      updateMany: (...args: unknown[]) => seedUpdateMany(...args),
    },
    jobSourceBoard: {
      findUnique: (...args: unknown[]) => boardFind(...args),
      create: (...args: unknown[]) => boardCreate(...args),
      update: (...args: unknown[]) => boardUpdate(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../utils/distributed-lock', () => ({
  withLock: (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn(),
}));
jest.mock('../../http/client', () => ({ ingestHttp: {} }));
jest.mock('../../connectors/registry', () => ({
  connectorFor: (kind: string) => ({
    mediums: ['SITEMAP_JSONLD'],
    readsJobByJob: kind === 'WORKDAY_SITEMAP',
    fetch: (ctx: { info: { board: { boardKey: string; config: unknown } } }) =>
      fetchBoard(ctx.info.board.boardKey, ctx.info.board.config),
  }),
  legalGate: () => null,
}));
jest.mock('../../geo/india-location', () => ({ isIndiaJob: () => true }));
jest.mock('../../pipeline/blocklist', () => ({
  loadBlocklist: async () => ({ companyDomain: () => false }),
}));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: async () => ({
    publicApiFullText: true,
    ranking: { defaultExternalWeight: 1 },
  }),
}));
jest.mock('../../notices/boards', () => ({
  approveBoard: (...args: unknown[]) => approve(...args),
}));
jest.mock('../careers-site', () => ({
  careersSiteSource: async () => careersSource,
  findCareersSite: (...args: unknown[]) => findSite(...args),
}));
jest.mock('../fingerprint', () => ({
  fingerprintWebsite: (...args: unknown[]) => fingerprint(...args),
}));

import { CrawlHeldError } from '../../http/held';
import { atsHostCandidates, fingerprintSeeds } from '../discover';

const seed = (id: string, website: string, name = `Employer ${id}`) => ({
  id,
  name,
  website,
  domain: new URL(website).hostname.replace(/^www\./, ''),
  scope: 'INDIA',
  probedKinds: [],
});

async function* jobs(n: number) {
  for (let i = 0; i < n; i++) {
    yield { externalId: `x|${i}`, fields: { title: `Job ${i}`, locations: [{ city: 'Pune' }] } };
  }
}

/** A route's defaults that approve discovered boards (Routes → Policy → Boards) */
const APPROVING = { boards: { autoApproveDiscovered: true, minIndiaJobs: 1 } };

const source = (over: Record<string, unknown>) => ({
  config: {},
  status: 'ACTIVE',
  policy: null,
  legalBasis: 'PUBLIC_CAREERS_API',
  licenceRef: null,
  licenceEndsAt: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  filed.clear();
  careersSource = source({
    id: 'careers',
    key: 'careers-jsonld',
    kind: 'JSONLD',
    category: 'CAREERS_SITE',
    routeId: 'r6',
    config: { mode: 'sites' },
  });
  sourceFindMany.mockResolvedValue([]);
  // A route that leaves boards for a person, unless a test says otherwise
  routeFind.mockResolvedValue({ defaults: {} });
  configFind.mockResolvedValue({ value: { version: 1 } });
  configUpsert.mockResolvedValue({});
  seedUpdate.mockResolvedValue({});
  seedUpdateMany.mockResolvedValue({ count: 0 });
  boardFind.mockImplementation(
    async (args: { where: { sourceId_boardKey: { sourceId: string; boardKey: string } } }) => {
      const { sourceId, boardKey } = args.where.sourceId_boardKey;
      return filed.get(`${sourceId}|${boardKey}`) ?? null;
    }
  );
  boardCreate.mockImplementation(async (args: { data: Record<string, unknown> }) => {
    const row = { id: `b-${String(args.data.boardKey)}`, ...args.data };
    filed.set(`${String(args.data.sourceId)}|${String(args.data.boardKey)}`, row);
    return row;
  });
  boardUpdate.mockResolvedValue({});
  approve.mockResolvedValue({ status: 'ACTIVE' });
  findSite.mockResolvedValue(null);
});

describe('fingerprintSeeds', () => {
  it('records a check that failed in our code as error, with its message', async () => {
    seedFindMany.mockResolvedValue([seed('s1', 'https://www.acme.in/')]);
    fingerprint.mockRejectedValue(
      new TypeError("Cannot read properties of undefined (reading 'x')")
    );
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    const { data } = seedUpdate.mock.calls[0][0];
    expect(data.lastStatus).toBe('error');
    expect(data.lastError).toContain('TypeError');
    expect(findSite).not.toHaveBeenCalled();
  });

  it('keeps a website that did not answer as unreachable, with why', async () => {
    seedFindMany.mockResolvedValue([seed('s1', 'https://dead.in/')]);
    fingerprint.mockResolvedValue({
      status: 'unreachable',
      ats: [],
      jobBoards: [],
      error: 'TypeError: fetch failed (ENOTFOUND)',
    });
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    const { data } = seedUpdate.mock.calls[0][0];
    expect(data.lastStatus).toBe('unreachable');
    expect(data.lastError).toContain('ENOTFOUND');
  });

  it("files a Keka employer's board, read from Keka's list of its jobs", async () => {
    seedFindMany.mockResolvedValue([seed('s1', 'https://www.aurigait.com/')]);
    fingerprint.mockResolvedValue({
      status: 'ok',
      homeUrl: 'https://www.aurigait.com/',
      careersUrl: 'https://www.aurigait.com/careers',
      ats: [{ ats: 'KEKA', board: 'aurigait', url: 'https://aurigait.keka.com/careers' }],
      jobBoards: [],
    });
    fetchBoard.mockImplementation(() => jobs(14));
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    // Counted from its list alone (Taleo's job pages aren't read to count)
    expect(fetchBoard).toHaveBeenCalledWith('aurigait.keka.com', {
      platform: 'keka',
      listOnly: true,
    });
    const { data } = boardCreate.mock.calls[0][0];
    expect(data).toMatchObject({
      sourceId: 'careers',
      boardKey: 'aurigait.keka.com',
      status: 'CANDIDATE',
      lastJobCount: 14,
      lastIndiaCount: 14,
      config: { platform: 'keka' },
    });
    // The board itself reads every job's page: the count's setting isn't kept
    expect(data.config).not.toHaveProperty('listOnly');
    // Keka's list has its jobs: no careers-site check besides
    expect(findSite).not.toHaveBeenCalled();
    // Its source leaves boards for a person
    expect(approve).not.toHaveBeenCalled();
  });

  it('sends every seed checked before back to a check, once', async () => {
    configFind.mockResolvedValue(null);
    seedUpdateMany.mockResolvedValue({ count: 86_575 });
    seedFindMany.mockResolvedValue([]);
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(seedUpdateMany).toHaveBeenCalledWith({
      where: { lastFingerprintAt: { not: null } },
      data: { lastFingerprintAt: null },
    });
    expect(configUpsert.mock.calls[0][0].create.value).toMatchObject({
      version: 1,
      requeued: 86_575,
    });
  });
});

describe('fingerprintSeeds: how many, and what is held back', () => {
  const nothing = { status: 'ok', homeUrl: 'https://www.acme.in/', ats: [], jobBoards: [] };

  it('takes as many as it is told, asked once no other batch runs', async () => {
    seedFindMany.mockResolvedValue([]);
    const due = jest.fn().mockResolvedValue(2);
    await fingerprintSeeds({ workDir: '/tmp', batch: due });
    expect(due).toHaveBeenCalledTimes(1);
    expect(seedFindMany.mock.calls[0][0].take).toBe(2);
  });

  it('checks nothing when none is due', async () => {
    await expect(
      fingerprintSeeds({ workDir: '/tmp', batch: async () => 0 })
    ).resolves.toMatchObject({ seeds: 0, skipped: 'None is due yet' });
    expect(seedFindMany).not.toHaveBeenCalled();
    expect(fingerprint).not.toHaveBeenCalled();
  });

  it('leaves a website the engine held back due, and asks no other', async () => {
    seedFindMany.mockResolvedValue(
      ['a', 'b', 'c', 'd', 'e'].map((n) => seed(n, `https://www.${n}.in/`))
    );
    let asked = 0;
    fingerprint.mockImplementation(async () => {
      asked++;
      if (asked > 2) throw new CrawlHeldError('new_websites', "Today's 300 are used up");
      return nothing;
    });
    const result = await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(result).toMatchObject({ seeds: 2, held: "Today's 300 are used up" });
    // Two were checked and written down; the held one, and the one after it, stay as they were
    expect(seedUpdate).toHaveBeenCalledTimes(2);
    expect(asked).toBeLessThanOrEqual(4);
    for (const [{ data }] of seedUpdate.mock.calls) expect(data.lastStatus).toBe('ok');
  });

  it('leaves it due as well when its careers site was held back', async () => {
    seedFindMany.mockResolvedValue([seed('a', 'https://www.a.in/')]);
    fingerprint.mockResolvedValue({ ...nothing, careersUrl: 'https://www.a.in/careers' });
    findSite.mockRejectedValue(new CrawlHeldError('stopped', 'The engine is stopped'));
    const result = await fingerprintSeeds({ workDir: '/tmp', batch: 1 });
    expect(result).toMatchObject({ seeds: 0, held: 'The engine is stopped' });
    expect(seedUpdate).not.toHaveBeenCalled();
  });
});

describe('fingerprintSeeds: boards approved as they are filed', () => {
  const kekaEmployer = (name?: string) => {
    seedFindMany.mockResolvedValue([seed('s1', 'https://www.aurigait.com/', name)]);
    fingerprint.mockResolvedValue({
      status: 'ok',
      homeUrl: 'https://www.aurigait.com/',
      careersUrl: 'https://www.aurigait.com/careers',
      ats: [{ ats: 'KEKA', board: 'aurigait', url: 'https://aurigait.keka.com/careers' }],
      jobBoards: [],
    });
    fetchBoard.mockImplementation(() => jobs(14));
  };

  it('approves a board with India jobs when its source approves discovered boards', async () => {
    routeFind.mockResolvedValue({ defaults: APPROVING });
    kekaEmployer();
    const result = await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(routeFind).toHaveBeenCalledWith({ where: { id: 'r6' }, select: { defaults: true } });
    expect(approve).toHaveBeenCalledWith('b-aurigait.keka.com', 'system');
    expect(result.approved).toBe(1);
  });

  it("approves a careers site's board as it's filed", async () => {
    routeFind.mockResolvedValue({ defaults: APPROVING });
    seedFindMany.mockResolvedValue([seed('s1', 'https://www.acme.in/')]);
    fingerprint.mockResolvedValue({
      status: 'ok',
      homeUrl: 'https://www.acme.in/',
      careersUrl: 'https://www.acme.in/careers',
      ats: [],
      jobBoards: [],
    });
    findSite.mockResolvedValue({
      boardKey: 'acme.in',
      domain: 'acme.in',
      own: true,
      via: 'sitemap',
      sitemapUrls: ['https://www.acme.in/job-sitemap.xml'],
      listingUrls: [],
      extraction: 'markup',
      jobPages: 6,
      pagesRead: 6,
      withMarkup: 6,
      postings: 6,
      india: 5,
      freshIndia: 2,
      indiaEstimate: 5,
      freshIndiaEstimate: 2,
      employer: 'Acme',
    });
    const result = await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(boardCreate.mock.calls[0][0].data).toMatchObject({
      boardKey: 'acme.in',
      lastIndiaCount: 5,
    });
    expect(approve).toHaveBeenCalledWith('b-acme.in', 'system');
    expect(result.approved).toBe(1);
  });

  it("leaves it for a person when the source's own policy turns approval off", async () => {
    routeFind.mockResolvedValue({ defaults: APPROVING });
    careersSource = { ...careersSource, policy: { boards: { autoApproveDiscovered: false } } };
    kekaEmployer();
    const result = await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(boardCreate).toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
    expect(result.approved).toBe(0);
  });

  it("never approves for a draft source: its boards wouldn't be read, yet the employer would be told", async () => {
    routeFind.mockResolvedValue({ defaults: APPROVING });
    careersSource = { ...careersSource, status: 'DRAFT' };
    kekaEmployer();
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(boardCreate).toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
  });

  it('never a board with fewer India jobs than the source asks for', async () => {
    routeFind.mockResolvedValue({
      defaults: { boards: { autoApproveDiscovered: true, minIndiaJobs: 20 } },
    });
    kekaEmployer();
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(boardCreate.mock.calls[0][0].data.lastIndiaCount).toBe(14);
    expect(approve).not.toHaveBeenCalled();
  });

  it('never a board posting for other employers (a staffing firm)', async () => {
    routeFind.mockResolvedValue({ defaults: APPROVING });
    kekaEmployer('Auriga Staffing Solutions');
    await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
    expect(boardCreate.mock.calls[0][0].data.postsForOthers).toBe(true);
    expect(approve).not.toHaveBeenCalled();
  });

  it('approves nothing in a dry run', async () => {
    routeFind.mockResolvedValue({ defaults: APPROVING });
    kekaEmployer();
    const result = await fingerprintSeeds({ workDir: '/tmp', batch: 5, approve: false });
    expect(boardCreate).toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
    expect(result.approved).toBe(0);
  });

  describe('ATS boards', () => {
    const atsSource = (kind: string) =>
      source({
        id: `src-${kind}`,
        key: kind.toLowerCase(),
        kind,
        category: 'ATS_PUBLIC',
        route: { defaults: APPROVING },
      });
    const employerOn = (ats: string, board: string) => {
      seedFindMany.mockResolvedValue([seed('s1', 'https://www.acme.in/')]);
      fingerprint.mockResolvedValue({
        status: 'ok',
        homeUrl: 'https://www.acme.in/',
        careersUrl: 'https://www.acme.in/careers',
        ats: [{ ats, board, url: `https://example.test/${board}` }],
        jobBoards: [],
      });
    };

    it('counts its India jobs from the public list first, then approves it', async () => {
      sourceFindMany.mockResolvedValue([atsSource('GREENHOUSE')]);
      employerOn('GREENHOUSE', 'acme');
      fetchBoard.mockImplementation(() => jobs(3));
      const result = await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
      expect(fetchBoard).toHaveBeenCalledWith('acme', null);
      expect(boardCreate.mock.calls[0][0].data).toMatchObject({
        sourceId: 'src-GREENHOUSE',
        boardKey: 'acme',
        status: 'CANDIDATE',
        lastJobCount: 3,
        lastIndiaCount: 3,
      });
      expect(approve).toHaveBeenCalledWith('b-acme', 'system');
      expect(result).toMatchObject({ boards: 1, approved: 1 });
    });

    it('never counts a reader that reads job by job (Workday): it waits for a person', async () => {
      sourceFindMany.mockResolvedValue([atsSource('WORKDAY_SITEMAP')]);
      employerOn('WORKDAY', 'acme|wd3|Careers');
      await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
      expect(fetchBoard).not.toHaveBeenCalled();
      expect(boardCreate.mock.calls[0][0].data.lastIndiaCount).toBeNull();
      expect(approve).not.toHaveBeenCalled();
    });

    it('never counts a board filed past a candidate again (a seed checked again)', async () => {
      sourceFindMany.mockResolvedValue([atsSource('GREENHOUSE')]);
      filed.set('src-GREENHOUSE|acme', {
        id: 'b-acme',
        status: 'ACTIVE',
        postsForOthers: false,
        lastIndiaCount: 40,
        config: null,
      });
      employerOn('GREENHOUSE', 'acme');
      await fingerprintSeeds({ workDir: '/tmp', batch: 5 });
      expect(fetchBoard).not.toHaveBeenCalled();
      expect(boardUpdate).toHaveBeenCalled();
      expect(approve).not.toHaveBeenCalled();
    });
  });
});

describe('atsHostCandidates', () => {
  it('lists Jobvite, Freshteam and SuccessFactors job lists; not iCIMS (its robots.txt refuses us) or assets', () => {
    expect(
      atsHostCandidates([
        { ats: 'JOBVITE', board: 'aryaka', url: 'https://jobs.jobvite.com/aryaka' },
        {
          ats: 'JOBVITE',
          board: '__assets__',
          url: 'https://jobs.jobvite.com/__assets__/scripts/careersite/public/iframe.js',
        },
        {
          ats: 'ICIMS',
          board: 'careers-acme',
          url: 'https://careers-acme.icims.com/jobs/1234/sales/job',
        },
        { ats: 'FRESHTEAM', board: 'ninjacart', url: 'https://ninjacart.freshteam.com/jobs' },
        { ats: 'SUCCESSFACTORS', board: 'acme', url: 'https://acme.jobs2web.com/' },
        { ats: 'DARWINBOX', board: 'acme', url: 'https://acme.darwinbox.in/ms/candidate/careers' },
      ])
    ).toEqual([
      {
        boardKey: 'jobs.jobvite.com/aryaka',
        scope: { host: 'jobs.jobvite.com', pathPrefix: '/aryaka/' },
        listingUrls: ['https://jobs.jobvite.com/aryaka/jobs/viewall'],
        own: true,
        sitemaps: false,
      },
      {
        boardKey: 'ninjacart.freshteam.com/jobs',
        scope: { host: 'ninjacart.freshteam.com', pathPrefix: '/jobs/' },
        listingUrls: ['https://ninjacart.freshteam.com/jobs'],
        own: true,
        sitemaps: false,
      },
      { boardKey: 'acme.jobs2web.com', scope: { host: 'acme.jobs2web.com' }, own: true },
    ]);
  });
});
