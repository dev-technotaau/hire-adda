/**
 * Jobs posted here, to Google's Indexing API (ingest/seo/google-native.ts):
 * a page that gains its JobPosting, changes what it says, or loses it.
 */
const findMany = jest.fn();
const queued: Array<[string, string]> = [];
const store = new Map<string, string>();
const live = new Map<string, string>();
let serviceAccount: string | undefined;

jest.mock('../../../config/prisma', () => ({
  prisma: { jobPost: { findMany: (...args: unknown[]) => findMany(...args) } },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    },
    hget: async (_key: string, field: string) => live.get(field) ?? null,
    hset: async (_key: string, field: string, value: string) => {
      live.set(field, value);
      return 1;
    },
    hdel: async (_key: string, field: string) => (live.delete(field) ? 1 : 0),
  },
}));
jest.mock('../../../services/indexnow.service', () => ({
  jobUrl: (slug: string | null) => (slug ? `https://hireadda.in/jobs/${slug}` : null),
}));
jest.mock('../ramp', () => ({
  indexingAccount: () => serviceAccount,
  queueGoogleIndexing: async (url: string, type: string) => {
    queued.push([type, url]);
  },
}));

import { nativeJobDeleted, queueNativeJobChanges } from '../google-native';

const SLUG = 'accountant-pune-a1b2c3d4';
const PAGE = `https://hireadda.in/jobs/${SLUG}`;
const job = (over: Record<string, unknown> = {}) => ({
  slug: SLUG,
  status: 'OPEN',
  publicSearchable: true,
  isConfidential: false,
  updatedAt: new Date('2026-11-03T10:00:00.000Z'),
  title: 'Accountant',
  description: '<p>Keep the books.</p>',
  location: 'Pune, Maharashtra',
  company: { companyName: 'Acme' },
  ...over,
});

/** One run that reads these jobs as changed. */
async function run(jobs: unknown[]) {
  findMany.mockResolvedValueOnce(jobs).mockResolvedValue([]);
  return queueNativeJobChanges();
}

beforeEach(() => {
  findMany.mockReset();
  queued.length = 0;
  store.clear();
  live.clear();
  serviceAccount = '{"client_email":"firebase@hire-adda.iam.gserviceaccount.com"}';
});

it('tells Google about a job posted here, reading every job the first time', async () => {
  expect(await run([job()])).toEqual({ updated: 1, deleted: 0 });
  expect(queued).toEqual([['URL_UPDATED', PAGE]]);
  expect(findMany.mock.calls[0][0].where.updatedAt).toEqual({ gt: new Date(0) });
  expect(store.get('ingest:seo:google-native:since')).toBe('2026-11-03T10:00:00.000Z');
});

it('stays quiet when what the posting says is the same, and reads on from where it stopped', async () => {
  await run([job()]);
  queued.length = 0;
  expect(await run([job({ updatedAt: new Date('2026-11-03T11:00:00.000Z') })])).toEqual({
    updated: 0,
    deleted: 0,
  });
  expect(queued).toEqual([]);
  const last = findMany.mock.calls[findMany.mock.calls.length - 1][0];
  expect(last.where.updatedAt).toEqual({ gt: new Date('2026-11-03T10:00:00.000Z') });
});

it('tells Google again when the posting changes', async () => {
  await run([job()]);
  queued.length = 0;
  await run([job({ title: 'Senior Accountant' })]);
  expect(queued).toEqual([['URL_UPDATED', PAGE]]);
});

it('tells Google the page went when the job closes, only for a page it was told about', async () => {
  await run([job()]);
  queued.length = 0;
  expect(
    await run([job({ status: 'CLOSED' }), job({ slug: 'never-told', status: 'CLOSED' })])
  ).toEqual({ updated: 0, deleted: 1 });
  expect(queued).toEqual([['URL_DELETED', PAGE]]);
});

it('never announces a confidential job, or one under an employer with no name', async () => {
  await run([
    job({ isConfidential: true }),
    job({ slug: 'no-name', company: { companyName: '' } }),
  ]);
  expect(queued).toEqual([]);
});

it('does nothing without a service account', async () => {
  serviceAccount = undefined;
  expect(await queueNativeJobChanges()).toEqual({ updated: 0, deleted: 0 });
  expect(findMany).not.toHaveBeenCalled();
});

it('tells Google when an admin deletes a job it was told about', async () => {
  await run([job()]);
  queued.length = 0;
  await nativeJobDeleted(SLUG);
  await nativeJobDeleted('never-told');
  expect(queued).toEqual([['URL_DELETED', PAGE]]);
});
