import { ExternalJobState } from '@prisma/client';

/**
 * An in-memory warehouse. `findMany` reads `where` as Prisma does for the
 * shapes the bulk runner sends, and its `cursor` + `skip` the way Prisma
 * does too: from the cursor's place in id order, whether or not the cursor
 * record still matches the filter (which is what lost one record in every
 * 100 before, Oct 2026).
 */
interface Rec {
  id: string;
  state: string;
  title: string;
  companyName: string;
  [field: string]: unknown;
}
type Where = Record<string, unknown>;
type Job = Record<string, unknown> & { id: string; status: string };
interface FindArgs {
  where?: Where;
  take?: number;
  skip?: number;
  cursor?: { id: string };
}

let records: Rec[] = [];
const jobs = new Map<string, Job>();

function matches(r: Rec, where: Where | undefined): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (key === 'AND') {
      if (!(cond as Where[]).every((w) => matches(r, w))) return false;
      continue;
    }
    const value = r[key];
    if (cond !== null && typeof cond === 'object') {
      const c = cond as { in?: unknown[]; notIn?: unknown[]; gt?: string };
      if (c.in && !c.in.includes(value)) return false;
      if (c.notIn && c.notIn.includes(value)) return false;
      if (c.gt !== undefined && !(String(value) > c.gt)) return false;
    } else if (value !== cond) {
      return false;
    }
  }
  return true;
}

const byId = (a: Rec, b: Rec) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const findMany = jest.fn(async (args: FindArgs) => {
  let rows = records.filter((r) => matches(r, args.where)).sort(byId);
  if (args.cursor) rows = rows.filter((r) => r.id >= args.cursor!.id);
  const skip = args.skip ?? 0;
  return rows.slice(skip, args.take === undefined ? undefined : skip + args.take);
});
const count = jest.fn(
  async (args: { where?: Where }) => records.filter((r) => matches(r, args.where)).length
);

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (args: FindArgs) => findMany(args),
      count: (args: { where?: Where }) => count(args),
    },
    ingestBulkJob: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const job: Job = {
          id: 'job1',
          status: 'QUEUED',
          processed: 0,
          succeeded: 0,
          failed: 0,
          cursor: null,
          failures: null,
          ...data,
        };
        jobs.set(job.id, job);
        return { ...job };
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const job = jobs.get(where.id);
        return job ? { ...job } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const job = jobs.get(where.id)!;
        Object.assign(job, data);
        return { ...job };
      },
    },
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../queues', () => ({ ingestItemsQueue: { add: jest.fn() } }));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { ADMIN_HIDDEN: 'ADMIN_HIDDEN', PURGED: 'PURGED' },
  closeRecord: jest.fn(),
  purgeRecords: jest.fn(),
}));
jest.mock('../../reconcile/liveness', () => ({ queueLivenessCheck: jest.fn() }));

const publishExisting = jest.fn();
const holdRecord = jest.fn();
jest.mock('../actions', () => ({
  publishExisting: (...args: unknown[]) => publishExisting(...args),
  holdRecord: (...args: unknown[]) => holdRecord(...args),
  rejectRecord: jest.fn(),
  restoreRecord: jest.fn(),
}));
jest.mock('../edit', () => ({
  editRecord: jest.fn(),
  moveCompany: jest.fn(),
  pinRecord: jest.fn(),
  reprocessRecords: jest.fn(),
  unpinRecord: jest.fn(),
}));
const putBufferToR2 = jest.fn();
jest.mock('../../../services/storage.service', () => ({
  putBufferToR2: (...args: unknown[]) => putBufferToR2(...args),
}));

import { processBulkJob, startBulk } from '../bulk';

/** Record ids that sort as their numbers do (UUIDs: a stored selection is checked). */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const staged = (from: number, to: number): Rec[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    id: id(from + i),
    state: 'STAGED',
    title: `Relationship Manager_BRANCH BANKING_0466_${from + i}`,
    companyName: 'Kotak Mahindra Bank',
  }));
const stillStaged = () => records.filter((r) => r.state === 'STAGED').map((r) => r.id);
const job = () => jobs.get('job1')!;
const ALL_STAGED = { filter: { state: [ExternalJobState.STAGED] } };
const SHOWN = 'Relationship Manager';

/** A job a worker started and stopped part way. */
const running = (over: Record<string, unknown>): Job => ({
  id: 'job1',
  action: 'publish',
  selection: ALL_STAGED,
  params: {},
  status: 'RUNNING',
  processed: 0,
  succeeded: 0,
  failed: 0,
  cursor: null,
  failures: null,
  createdBy: 'admin',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  jobs.clear();
  records = [];
  // Publishing takes a record out of "everything staged", as the real one does.
  publishExisting.mockImplementation(async (linkId: string) => {
    records.find((x) => x.id === linkId)!.state = 'ACTIVE';
    return { published: true, jobPostId: `p-${linkId}` };
  });
  putBufferToR2.mockResolvedValue(undefined);
});

describe('processBulkJob', () => {
  it('publishes every staged record when the selection is everything staged', async () => {
    // Records in other states sit between the staged ones.
    records = [
      ...staged(1, 250),
      { id: `${id(100)}a`, state: 'ACTIVE', title: 'Branch Manager', companyName: 'Acme' },
      { id: `${id(201)}a`, state: 'REJECTED', title: 'Branch Manager', companyName: 'Acme' },
    ];
    const started = await startBulk(
      { action: 'publish', selection: ALL_STAGED, params: {} },
      'admin'
    );
    expect(started).toEqual({ jobId: 'job1', total: 250 });

    await processBulkJob('job1');

    expect(stillStaged()).toEqual([]);
    expect(publishExisting).toHaveBeenCalledTimes(250);
    expect(job()).toMatchObject({ status: 'DONE', processed: 250, succeeded: 250, failed: 0 });
  });

  it('runs every record an id selection names', async () => {
    records = staged(1, 230);
    await startBulk(
      { action: 'publish', selection: { ids: records.map((r) => r.id) }, params: {} },
      'admin'
    );
    await processBulkJob('job1');
    expect(publishExisting).toHaveBeenCalledTimes(230);
    expect(job()).toMatchObject({ status: 'DONE', processed: 230, succeeded: 230 });
  });

  it('keeps the records it could not publish, with the reason, and goes on past them', async () => {
    records = staged(1, 250);
    publishExisting.mockImplementation(async (linkId: string) => {
      if (linkId === id(100) || linkId === id(150)) {
        return { published: false, reason: 'The board is opted out' };
      }
      records.find((x) => x.id === linkId)!.state = 'ACTIVE';
      return { published: true };
    });
    await startBulk({ action: 'publish', selection: ALL_STAGED, params: {} }, 'admin');
    await processBulkJob('job1');

    expect(stillStaged()).toEqual([id(100), id(150)]);
    expect(job()).toMatchObject({ status: 'DONE', processed: 250, succeeded: 248, failed: 2 });
    expect(job().failures).toEqual([
      { id: id(100), title: SHOWN, reason: 'The board is opted out' },
      { id: id(150), title: SHOWN, reason: 'The board is opted out' },
    ]);
  });

  it('keeps the first 50 failures and counts them all', async () => {
    records = staged(1, 120);
    publishExisting.mockResolvedValue({
      published: false,
      reason: 'All external jobs are hidden right now',
    });
    await startBulk({ action: 'publish', selection: ALL_STAGED, params: {} }, 'admin');
    await processBulkJob('job1');
    expect(job()).toMatchObject({ processed: 120, succeeded: 0, failed: 120 });
    expect(job().failures).toHaveLength(50);
  });

  it('carries on after the last record done when its worker stopped part way', async () => {
    records = [...staged(1, 100).map((r) => ({ ...r, state: 'ACTIVE' })), ...staged(101, 250)];
    const earlier = [{ id: id(42), title: SHOWN, reason: 'The board is dead' }];
    jobs.set(
      'job1',
      running({
        total: 250,
        processed: 100,
        succeeded: 99,
        failed: 1,
        cursor: id(100),
        failures: earlier,
      })
    );

    await processBulkJob('job1');

    expect(publishExisting).toHaveBeenCalledTimes(150);
    expect(publishExisting.mock.calls[0][0]).toBe(id(101));
    expect(stillStaged()).toEqual([]);
    expect(job()).toMatchObject({ status: 'DONE', processed: 250, succeeded: 249, failed: 1 });
    expect(job().failures).toEqual(earlier);
  });

  it('starts again a job that stopped before it saved where it was', async () => {
    records = staged(1, 30);
    jobs.set('job1', running({ total: 30 }));
    await processBulkJob('job1');
    expect(job()).toMatchObject({ status: 'DONE', processed: 30, succeeded: 30 });
  });

  it('leaves a finished or cancelled job alone', async () => {
    records = staged(1, 10);
    for (const status of ['DONE', 'FAILED', 'CANCELLED']) {
      jobs.set('job1', running({ status }));
      await processBulkJob('job1');
    }
    expect(publishExisting).not.toHaveBeenCalled();
  });

  it('stops when the job is cancelled', async () => {
    records = staged(1, 250);
    publishExisting.mockImplementation(async (linkId: string) => {
      records.find((x) => x.id === linkId)!.state = 'ACTIVE';
      if (linkId === id(100)) job().status = 'CANCELLED';
      return { published: true };
    });
    await startBulk({ action: 'publish', selection: ALL_STAGED, params: {} }, 'admin');
    await processBulkJob('job1');
    expect(publishExisting).toHaveBeenCalledTimes(100);
    expect(job().status).toBe('CANCELLED');
  });

  it('fails a job whose request no longer reads', async () => {
    jobs.set('job1', running({ status: 'QUEUED', selection: { nothing: true } }));
    await processBulkJob('job1');
    expect(job().status).toBe('FAILED');
    expect(publishExisting).not.toHaveBeenCalled();
  });

  it('exports every record matching across its batches', async () => {
    records = staged(1, 2500).map((r) => ({
      ...r,
      externalId: r.id,
      source: { key: 'kotak' },
      board: null,
      flags: [],
      qualityScore: 80,
      scamScore: 0,
      sourcePostedAt: null,
      firstSeenAt: new Date('2026-11-01T00:00:00Z'),
      lastSeenAt: new Date('2026-11-02T00:00:00Z'),
      applyUrl: 'https://jobs.example.com/apply',
      jobPostId: null,
    }));
    await startBulk(
      { action: 'export', selection: ALL_STAGED, params: { format: 'csv' } },
      'admin'
    );
    await processBulkJob('job1');
    expect(job()).toMatchObject({ status: 'DONE', resultKey: 'ingest/exports/job1.csv' });
    const csv = (putBufferToR2.mock.calls[0][0] as Buffer).toString('utf8').trim();
    expect(csv.split('\n')).toHaveLength(2501);
  });
});

describe('startBulk', () => {
  it('answers a small selection at once, saying why a record failed', async () => {
    records = staged(1, 3);
    holdRecord.mockImplementation(async (linkId: string) => {
      if (linkId === id(2)) throw new Error('A duplicate record cannot be held');
    });
    const result = await startBulk(
      { action: 'hold', selection: { ids: records.map((r) => r.id) }, params: {} },
      'admin'
    );
    expect(result).toEqual({
      total: 3,
      done: {
        succeeded: 2,
        failed: 1,
        failures: [{ id: id(2), title: SHOWN, reason: 'A duplicate record cannot be held' }],
      },
    });
  });

  it('leaves out the failures when there are none', async () => {
    records = staged(1, 2);
    holdRecord.mockResolvedValue(undefined);
    const result = await startBulk(
      { action: 'hold', selection: { ids: records.map((r) => r.id) }, params: {} },
      'admin'
    );
    expect(result).toEqual({ total: 2, done: { succeeded: 2, failed: 0 } });
  });
});
