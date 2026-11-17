/**
 * A job the source still lists but whose details weren't read this run
 * (RawJob.listedOnly: Workday reads a held job's page once a week, 17 Nov
 * 2026). A live record of the run's board is kept as seen, as an unchanged read
 * would keep it; anything else is passed over, and nothing is normalised.
 */
const findMany = jest.fn();
const update = jest.fn();
const normaliseJob = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => update(...args),
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../pipeline/normalise', () => ({
  normaliseJob: (...args: unknown[]) => normaliseJob(...args),
}));
jest.mock('../../pipeline/moderate', () => ({}));
jest.mock('../../pipeline/dedupe-keys', () => ({}));
jest.mock('../../companies/resolve', () => ({}));
jest.mock('../../dedupe/resolve', () => ({}));
jest.mock('../../persist/caps', () => ({}));
jest.mock('../../persist/job-data', () => ({}));
jest.mock('../../persist/lifecycle', () => ({ isReopenable: () => false }));
jest.mock('../../warehouse/actions', () => ({}));
jest.mock('../../warehouse/published-over', () => ({}));
jest.mock('../../seo/ramp', () => ({}));
jest.mock('../context', () => ({}));
jest.mock('../../metrics', () => ({ ingestItemsTotal: { inc: jest.fn() } }));

import { ExternalJobState, JobSourceCategory } from '@prisma/client';
import type { RawJob } from '../../types';
import { categoryDefaults } from '../../policy/source-policy';
import { ItemProcessor } from '../process';
import type { RunContext } from '../context';
import type { IssueCollector } from '../issues';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** A blocklist that blocks nothing */
const blocklist = new Proxy({}, { get: () => () => null });

function processor(opts: { dryRun?: boolean; titleExclude?: string } = {}): {
  p: ItemProcessor;
  issues: IssueCollector;
} {
  // A copy: the defaults share their parts with every other caller
  const policy = structuredClone(categoryDefaults(JobSourceCategory.CAREERS_SITE));
  if (opts.titleExclude) policy.filters.titleExclude = opts.titleExclude;
  const ctx = {
    run: { id: 'run-1' },
    source: { id: 's1', key: 'workday', category: JobSourceCategory.CAREERS_SITE },
    board: {
      id: 'b1',
      boardKey: 'acme|wd5|External',
      displayName: 'Acme',
      primaryDomain: null,
      careersUrl: null,
    },
    capabilities: {},
    policy,
    mapping: {},
    skills: {},
    blocklist,
  } as unknown as RunContext;
  const issues = { add: jest.fn(), count: jest.fn() } as unknown as IssueCollector;
  return { p: new ItemProcessor(ctx, issues, opts.dryRun ?? false), issues };
}

const job = (over: Record<string, unknown> = {}) => ({
  externalId: 'R1',
  title: 'Data Analyst',
  companyName: 'Acme',
  companyDomain: null,
  companyWebsite: null,
  applyUrl: 'https://acme.wd5.myworkdayjobs.com/External/job/Bengaluru/Data-Analyst_R1',
  applyHost: 'myworkdayjobs.com',
  location: 'Bengaluru, Karnataka',
  city: 'Bengaluru',
  isRemote: false,
  functionalArea: null,
  jobType: 'FULL_TIME',
  jobTypeKnown: true,
  salaryDisclosed: false,
  experienceKnown: false,
  snippetOnly: false,
  descriptionText: 'Analyse data.',
  sourcePostedAt: new Date(Date.now() - 10 * DAY).toISOString(),
  sourceExpiresAt: null,
  ...over,
});

const link = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  externalId: 'R1',
  boardId: 'b1',
  state: ExternalJobState.ACTIVE,
  normalised: job(),
  missingRuns: 0,
  lastSeenAt: new Date(Date.now() - 2 * DAY),
  firstSeenAt: new Date(Date.now() - 10 * DAY),
  ttlExpiresAt: new Date(Date.now() + 20 * HOUR),
  ...over,
});

const listed = (externalId = 'R1'): RawJob => ({
  externalId,
  raw: { url: 'u' },
  fields: { title: 'Data Analyst' },
  listedOnly: true,
});

beforeEach(() => {
  findMany.mockReset();
  update.mockReset().mockResolvedValue({});
  normaliseJob.mockReset();
});

describe('a job counted as listed', () => {
  it("keeps the board's live record as seen, and rolls its time-to-live", async () => {
    findMany.mockResolvedValue([link()]);
    const { p } = processor();
    await p.processBatch([listed()]);
    expect(normaliseJob).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledWith({
      where: { sourceId: 's1', externalId: { in: ['R1'] } },
    });
    expect(update).toHaveBeenCalledTimes(1);
    const { where, data } = update.mock.calls[0][0];
    expect(where).toEqual({ id: 'l1' });
    expect(data.lastSeenAt).toBeInstanceOf(Date);
    expect(data.lastSeenRunId).toBe('run-1');
    // posted 10 days ago: the hard maximum age is far off, so the 14-day horizon from now
    expect(data.ttlExpiresAt.getTime()).toBeGreaterThan(Date.now() + 13 * DAY);
    expect(p.seen.has('R1')).toBe(true);
    expect(p.inScope).toBe(1);
    expect(p.freshInScope).toBe(1);
    expect(p.counters).toMatchObject({ fetched: 1, parsed: 1, unchanged: 1 });
  });

  it("passes over an id with no record, another board's, or one ended", async () => {
    for (const records of [
      [],
      [link({ boardId: 'b2' })],
      [link({ state: ExternalJobState.CLOSED })],
      [link({ state: ExternalJobState.SUPPRESSED })],
      [link({ normalised: null })],
    ]) {
      findMany.mockResolvedValue(records);
      update.mockClear();
      const { p } = processor();
      await p.processBatch([listed()]);
      expect(update).not.toHaveBeenCalled();
      expect(p.seen.size).toBe(0);
      expect(p.inScope).toBe(0);
      expect(p.counters.fetched).toBe(1);
    }
  });

  it('keeps a listed record that is not live as seen, so a complete run does not close it', async () => {
    // Oracle reads a held job's details once a week (17 Nov 2026): a staged job,
    // a hidden copy or a rejection still on the list is present, not missing.
    for (const state of [
      ExternalJobState.STAGED,
      ExternalJobState.HELD,
      ExternalJobState.DUPLICATE,
      ExternalJobState.REJECTED,
    ]) {
      findMany.mockResolvedValue([link({ state, missingRuns: 2 })]);
      update.mockClear();
      const { p } = processor();
      await p.processBatch([listed()]);
      expect(p.seen.has('R1')).toBe(true);
      expect(p.inScope).toBe(1);
      // Nothing about it changes but its missing count: no time-to-live, no last seen
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][0]).toEqual({ where: { id: 'l1' }, data: { missingRuns: 0 } });
    }
    findMany.mockResolvedValue([link({ state: ExternalJobState.STAGED })]);
    update.mockClear();
    const { p } = processor();
    await p.processBatch([listed()]);
    expect(p.seen.has('R1')).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it("passes over a record the source's filters now leave out", async () => {
    findMany.mockResolvedValue([link()]);
    const { p } = processor({ titleExclude: 'analyst' });
    await p.processBatch([listed()]);
    expect(update).not.toHaveBeenCalled();
    expect(p.inScope).toBe(0);
  });

  it('writes nothing in a dry run', async () => {
    findMany.mockResolvedValue([link()]);
    const { p } = processor({ dryRun: true });
    await p.processBatch([listed()]);
    expect(update).not.toHaveBeenCalled();
    expect(p.counters.unchanged).toBe(1);
    expect(p.inScope).toBe(1);
  });

  it('counts a job listed twice once', async () => {
    findMany.mockResolvedValue([link()]);
    const { p } = processor();
    await p.processBatch([listed(), listed()]);
    expect(update).toHaveBeenCalledTimes(1);
    expect(p.inScope).toBe(1);
    expect(p.counters.fetched).toBe(2);
  });
});
