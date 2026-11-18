/**
 * A run writes only its own board's records. Oracle's job ids were requisition
 * numbers alone until 18 Nov 2026, and those repeat across employers: one
 * record held two employers' jobs and each board's run wrote over it (773 live
 * pages showed another employer's job). Its ids now carry the board, and a
 * board's record under the former id moves to the new one when its job is seen.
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

const DAY = 86_400_000;
const BOARD = 'hcbt.fa.em2.oraclecloud.com|CX';
const NEW_ID = `${BOARD}|13511`;

/** A blocklist that blocks nothing */
const blocklist = new Proxy({}, { get: () => () => null });

function processor(): { p: ItemProcessor; issues: IssueCollector } {
  const policy = structuredClone(categoryDefaults(JobSourceCategory.ATS_PARTNER));
  const ctx = {
    run: { id: 'run-1' },
    source: { id: 's1', key: 'oracle-recruiting', category: JobSourceCategory.ATS_PARTNER },
    board: {
      id: 'b1',
      boardKey: BOARD,
      displayName: 'Williams-Sonoma',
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
  return { p: new ItemProcessor(ctx, issues, false), issues };
}

const job = (over: Record<string, unknown> = {}) => ({
  externalId: NEW_ID,
  title: 'Product Engineer (Lighting)',
  companyName: 'Williams-Sonoma',
  companyDomain: null,
  companyWebsite: null,
  applyUrl: 'https://hcbt.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/13511',
  applyHost: 'hcbt.fa.em2.oraclecloud.com',
  location: 'Bengaluru, Karnataka',
  city: 'Bengaluru',
  isRemote: false,
  functionalArea: null,
  jobType: 'FULL_TIME',
  jobTypeKnown: true,
  salaryDisclosed: false,
  experienceKnown: false,
  snippetOnly: false,
  descriptionText: 'Design lighting products.',
  sourcePostedAt: new Date(Date.now() - 5 * DAY).toISOString(),
  sourceExpiresAt: null,
  unmapped: {},
  ...over,
});

const link = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  externalId: '13511',
  boardId: 'b1',
  state: ExternalJobState.ACTIVE,
  normalised: job({ externalId: '13511' }),
  missingRuns: 0,
  lastSeenAt: new Date(Date.now() - 2 * DAY),
  firstSeenAt: new Date(Date.now() - 5 * DAY),
  ttlExpiresAt: new Date(Date.now() + 2 * DAY),
  ...over,
});

const listed = (): RawJob => ({
  externalId: NEW_ID,
  formerExternalId: '13511',
  raw: { requisition: {} },
  fields: { title: 'Product Engineer (Lighting)' },
  listedOnly: true,
});

beforeEach(() => {
  findMany.mockReset();
  update.mockReset().mockResolvedValue({});
  normaliseJob.mockReset();
});

describe("a board's records under a source's former ids", () => {
  it('moves its record to the new id and keeps it as seen', async () => {
    findMany.mockResolvedValue([link()]);
    const { p } = processor();
    await p.processBatch([listed()]);
    expect(findMany).toHaveBeenCalledWith({
      where: { sourceId: 's1', externalId: { in: [NEW_ID, '13511'] } },
    });
    expect(update.mock.calls[0][0]).toEqual({ where: { id: 'l1' }, data: { externalId: NEW_ID } });
    // Then the sighting, as for any listed job of the board
    expect(update.mock.calls[1][0].where).toEqual({ id: 'l1' });
    expect(update.mock.calls[1][0].data.lastSeenAt).toBeInstanceOf(Date);
    expect(p.seen.has(NEW_ID)).toBe(true);
    expect(p.counters).toMatchObject({ fetched: 1, unchanged: 1 });
  });

  it("leaves another board's record under the former id for that board", async () => {
    findMany.mockResolvedValue([link({ boardId: 'b2' })]);
    const { p } = processor();
    await p.processBatch([listed()]);
    expect(update).not.toHaveBeenCalled();
    expect(p.seen.size).toBe(0);
  });

  it("never writes over another board's record", async () => {
    // An id another board's run stored the job under (a few Workday ids repeat too)
    findMany.mockResolvedValue([link({ externalId: NEW_ID, boardId: 'b2' })]);
    normaliseJob.mockReturnValue({ ok: true, job: job() });
    const { p, issues } = processor();
    await p.processBatch([{ externalId: NEW_ID, raw: {}, fields: { title: 'Product Engineer' } }]);
    expect(update).not.toHaveBeenCalled();
    expect(issues.count).toHaveBeenCalledWith('ID_OF_ANOTHER_BOARD');
    expect(p.seen.size).toBe(0);
  });
});
