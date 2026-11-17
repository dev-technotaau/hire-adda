/**
 * Jobs closed by a rule they no longer meet come back when seen again, a share
 * of the board's live jobs a run: on 17 Nov 2026 raising the hard maximum age
 * would have reopened up to twice a board's live jobs in one run, and a run
 * changing 30% of them is held as suspect (policy/source-policy.ts reopenBudget).
 */
const findMany = jest.fn();
const update = jest.fn();
const count = jest.fn();
const normaliseJob = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => update(...args),
      count: (...args: unknown[]) => count(...args),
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
jest.mock('../../persist/caps', () => ({ CapTracker: { load: async () => ({}) } }));
jest.mock('../../persist/job-data', () => ({ contentHash: () => 'h', NOTABLE_KINDS: new Set() }));
jest.mock('../../metrics', () => ({
  ingestItemsTotal: { inc: jest.fn() },
  ingestListLag: { observe: jest.fn() },
  ingestRemoveLag: { observe: jest.fn() },
}));
jest.mock('../../events', () => ({ announceExternal: jest.fn() }));
jest.mock('../../warehouse/actions', () => ({}));
jest.mock('../../warehouse/published-over', () => ({}));
jest.mock('../../seo/ramp', () => ({}));
jest.mock('../context', () => ({}));

import { ExternalJobState, JobSourceCategory } from '@prisma/client';
import type { RawJob } from '../../types';
import { categoryDefaults } from '../../policy/source-policy';
import { ItemProcessor } from '../process';
import type { RunContext } from '../context';
import type { IssueCollector } from '../issues';

const DAY = 86_400_000;
const blocklist = new Proxy({}, { get: () => () => null });

function processor(): ItemProcessor {
  const policy = structuredClone(categoryDefaults(JobSourceCategory.CAREERS_SITE));
  // The owner raised the hard maximum over the admitted age
  policy.expiry.maxAgeDays = 240;
  policy.expiry.hardMaxAgeDays = 300;
  const ctx = {
    run: { id: 'run-1' },
    source: { id: 's1', key: 'workable', category: JobSourceCategory.CAREERS_SITE },
    board: {
      id: 'b1',
      boardKey: 'rentokil',
      displayName: 'Rentokil',
      primaryDomain: null,
      careersUrl: null,
    },
    capabilities: {},
    policy,
    mapping: {},
    skills: {},
    blocklist,
    settings: {},
  } as unknown as RunContext;
  const issues = { add: jest.fn(), count: jest.fn() } as unknown as IssueCollector;
  return new ItemProcessor(ctx, issues, false);
}

const job = (id: string, over: Record<string, unknown> = {}) => ({
  externalId: id,
  title: 'Branch Support Executive',
  companyName: 'Rentokil',
  companyDomain: null,
  companyWebsite: null,
  applyUrl: `https://apply.workable.com/rentokil/j/${id}`,
  applyHost: 'workable.com',
  location: 'Gandhinagar, Gujarat',
  city: 'Gandhinagar',
  isRemote: false,
  functionalArea: null,
  jobType: 'FULL_TIME',
  jobTypeKnown: true,
  salaryDisclosed: false,
  experienceKnown: false,
  snippetOnly: false,
  descriptionText: 'Support the branch.',
  sourcePostedAt: new Date(Date.now() - 150 * DAY).toISOString(),
  sourceExpiresAt: null,
  unmapped: {},
  ...over,
});

const closed = (id: string, closedReason: string, over: Record<string, unknown> = {}) => ({
  id: `l-${id}`,
  externalId: id,
  boardId: 'b1',
  state: ExternalJobState.CLOSED,
  closedReason,
  closedAt: new Date(Date.now() - DAY),
  jobPostId: `j-${id}`,
  contentHash: 'h',
  normalised: job(id),
  missingRuns: 0,
  reopenCount: 0,
  lastReopenedAt: null,
  pendingPatch: null,
  lastSeenAt: new Date(Date.now() - DAY),
  firstSeenAt: new Date(Date.now() - 150 * DAY),
  ttlExpiresAt: new Date(Date.now() - DAY),
  ...over,
});

const raw = (id: string): RawJob => ({ externalId: id, raw: {}, fields: { title: 'x' } });

const reopened = () =>
  update.mock.calls
    .map(
      (c) =>
        c[0] as {
          where: { id: string };
          data: { pendingPatch?: { action?: string; apply?: boolean } };
        }
    )
    .filter((c) => c.data.pendingPatch?.action === 'reopen');

beforeEach(() => {
  jest.clearAllMocks();
  update.mockResolvedValue({});
  normaliseJob.mockImplementation((r: RawJob) => ({ ok: true, job: job(r.externalId!) }));
});

describe('closures by a rule, seen again', () => {
  it('reopens them a share of the live jobs a run, and the rest at later runs', async () => {
    count.mockResolvedValue(30); // 20% of 30
    const ids = Array.from({ length: 15 }, (_, i) => `A${i}`);
    findMany.mockResolvedValue(ids.map((id) => closed(id, 'MAX_AGE')));
    const p = processor();
    await p.init();
    await p.processBatch(ids.map(raw));
    expect(reopened()).toHaveLength(6);
  });

  it("reopens few enough on a small board that the guard doesn't hold its run", async () => {
    // 18 Nov 2026: a Workable board with 19 live jobs reopened 10 (53%), held every run
    count.mockResolvedValue(19);
    const ids = Array.from({ length: 10 }, (_, i) => `W${i}`);
    findMany.mockResolvedValue(ids.map((id) => closed(id, 'MAX_AGE')));
    const p = processor();
    await p.init();
    await p.processBatch(ids.map(raw));
    expect(reopened()).toHaveLength(3);
  });

  it('reopens up to ten where too few jobs are live for the guard to apply', async () => {
    count.mockResolvedValue(4);
    const ids = Array.from({ length: 15 }, (_, i) => `T${i}`);
    findMany.mockResolvedValue(ids.map((id) => closed(id, 'MAX_AGE')));
    const p = processor();
    await p.init();
    await p.processBatch(ids.map(raw));
    expect(reopened()).toHaveLength(10);
  });

  it("never holds back the engine's own closures", async () => {
    count.mockResolvedValue(30);
    const ids = Array.from({ length: 15 }, (_, i) => `S${i}`);
    findMany.mockResolvedValue(ids.map((id) => closed(id, 'SOURCE_CLOSED')));
    const p = processor();
    await p.init();
    await p.processBatch(ids.map(raw));
    expect(reopened()).toHaveLength(15);
  });

  it('shows a reopened deadline job the date it carries now', async () => {
    count.mockResolvedValue(30);
    const later = new Date(Date.now() + 9 * DAY).toISOString();
    normaliseJob.mockImplementation((r: RawJob) => ({
      ok: true,
      job: job(r.externalId!, { sourceExpiresAt: later }),
    }));
    findMany.mockResolvedValue([
      closed('D1', 'DEADLINE', { normalised: job('D1', { sourceExpiresAt: later }) }),
    ]);
    const p = processor();
    await p.init();
    await p.processBatch([raw('D1')]);
    const [call] = reopened();
    expect(call.data.pendingPatch).toMatchObject({ action: 'reopen', apply: true });
  });

  it('leaves an age closure closed while the hard maximum still ends it', async () => {
    count.mockResolvedValue(30);
    // Posted 320 days ago: over the 300-day maximum
    normaliseJob.mockImplementation((r: RawJob) => ({
      ok: true,
      job: job(r.externalId!, { sourcePostedAt: new Date(Date.now() - 320 * DAY).toISOString() }),
    }));
    findMany.mockResolvedValue([closed('OLD', 'MAX_AGE')]);
    const p = processor();
    await p.init();
    await p.processBatch([raw('OLD')]);
    expect(reopened()).toHaveLength(0);
  });
});
