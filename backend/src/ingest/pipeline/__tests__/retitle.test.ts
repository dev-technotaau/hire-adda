const findMany = jest.fn();
const updatePost = jest.fn();
const findBoard = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const policiesFor = jest.fn();
const queueIndexNow = jest.fn();
const queueGoogleIndexing = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: { findMany: (...args: unknown[]) => findMany(...args) },
    jobPost: { update: (...args: unknown[]) => updatePost(...args) },
    jobSourceBoard: { findUnique: (...args: unknown[]) => findBoard(...args) },
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: (...args: unknown[]) => redisGet(...args),
    set: (...args: unknown[]) => redisSet(...args),
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: jest.fn(async () => ({})),
}));
jest.mock('../../runner/context', () => ({
  loadSource: jest.fn(async (id: string) => ({ id })),
  policiesFor: (...args: unknown[]) => policiesFor(...args),
}));
jest.mock('../../warehouse/actions', () => ({
  normalisedOf: (link: { normalised: unknown }) => link.normalised,
}));
jest.mock('../../seo/ramp', () => ({
  queueIndexNow: (...args: unknown[]) => queueIndexNow(...args),
  queueGoogleIndexing: (...args: unknown[]) => queueGoogleIndexing(...args),
}));
jest.mock('../../../services/indexnow.service', () => ({
  jobUrl: (slug: string | null) => (slug ? `https://hireadda.in/jobs/${slug}` : null),
}));

import { DEFAULT_FIELD_POLICY } from '../../policy/field-policy';
import { levelForYears } from '../experience';
import { retitleJobs } from '../retitle';
import { TITLE_RULES_VERSION } from '../title';

const SOURCE =
  'Gold Loan Relationship Officer_Loans Against Gold-Marketing Branches Operations_Chennai';
const SHOWN = 'Gold Loan Relationship Officer';
const UNIT = 'Loans Against Gold, Marketing Branches Operations';
const CHENNAI = { location: 'Chennai, Tamil Nadu', latitude: 13.0827, longitude: 80.2707 };
const SLUG = 'gold-loan-relationship-officer-kotak-mahindra-bank-india-ab12cd34';

const post = (over: Record<string, unknown> = {}) => ({
  id: 'j1',
  slug: SLUG,
  status: 'OPEN',
  seoMode: 'INDEX_NO_MARKUP',
  title: SOURCE,
  location: 'India',
  additionalLocations: [],
  latitude: null,
  longitude: null,
  workMode: null,
  isRemote: false,
  type: 'FULL_TIME',
  jobTypeKnown: false,
  experienceMin: 0,
  experienceMax: null,
  experienceKnown: false,
  experienceLevel: null,
  department: null,
  ...over,
});

/** A job already shown under these rules. */
const shownPost = (over: Record<string, unknown> = {}) =>
  post({ title: SHOWN, ...CHENNAI, department: UNIT, ...over });

const row = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  sourceId: 's1',
  boardId: null,
  state: 'ACTIVE',
  companyName: 'Kotak Mahindra Bank',
  lockedFields: [],
  overrides: null,
  pendingRunId: null,
  normalised: { title: SOURCE, companyName: 'Kotak Mahindra Bank' },
  jobPost: post(),
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  findMany.mockResolvedValue([]);
  updatePost.mockResolvedValue({});
  findBoard.mockResolvedValue({ legalBasis: 'PUBLIC_API' });
  policiesFor.mockResolvedValue({ fields: { ...DEFAULT_FIELD_POLICY } });
  queueIndexNow.mockResolvedValue(undefined);
  queueGoogleIndexing.mockResolvedValue(undefined);
});

describe('retitleJobs', () => {
  it("shows a live job's title clean and fills what the title says", async () => {
    findMany.mockResolvedValue([row()]);
    expect(await retitleJobs()).toEqual({ read: 1, retitled: 1, filled: 1, done: true });
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: 'j1' },
      data: { title: SHOWN, ...CHENNAI, department: UNIT },
    });
    expect(queueIndexNow).toHaveBeenCalledWith([`https://hireadda.in/jobs/${SLUG}`]);
    expect(queueGoogleIndexing).not.toHaveBeenCalled();
  });

  it('tells Google about a changed page that carries JobPosting markup', async () => {
    findMany.mockResolvedValue([row({ jobPost: post({ seoMode: 'INDEX_MARKUP' }) })]);
    await retitleJobs();
    expect(queueGoogleIndexing).toHaveBeenCalledWith(
      `https://hireadda.in/jobs/${SLUG}`,
      'URL_UPDATED'
    );
  });

  it('retitles a job in any state, announcing only live indexable pages', async () => {
    findMany.mockResolvedValue([
      row({ id: 'l1', state: 'HIDDEN_TEMP' }),
      row({ id: 'l2', state: 'CLOSED', jobPost: post({ id: 'j2', status: 'CLOSED' }) }),
      row({ id: 'l3', state: 'DUPLICATE', jobPost: post({ id: 'j3' }) }),
      row({ id: 'l4', jobPost: post({ id: 'j4', seoMode: 'NOINDEX' }) }),
    ]);
    expect((await retitleJobs()).retitled).toBe(4);
    expect(updatePost).toHaveBeenCalledTimes(4);
    expect(queueIndexNow).not.toHaveBeenCalled();
  });

  it('keeps a title a person edited, and still fills what the title says', async () => {
    findMany.mockResolvedValue([
      row({ lockedFields: ['title'], jobPost: post({ title: 'Gold Loan Officer' }) }),
    ]);
    expect(await retitleJobs()).toMatchObject({ retitled: 0, filled: 1 });
    expect(updatePost.mock.calls[0][0].data).toEqual({ ...CHENNAI, department: UNIT });
    expect(queueIndexNow).not.toHaveBeenCalled();
  });

  it('never fills a field a person edited', async () => {
    findMany.mockResolvedValue([
      row({ lockedFields: ['location', 'department'], jobPost: post({ title: SHOWN }) }),
    ]);
    expect(await retitleJobs()).toMatchObject({ retitled: 0, filled: 0 });
    expect(updatePost).not.toHaveBeenCalled();
  });

  it('reads a job whose newer content waits on a held run from its live title', async () => {
    findMany.mockResolvedValue([
      row({
        pendingRunId: 'r9',
        normalised: {
          title: 'Branch Manager_BRANCH BANKING_0466_1280_1010640',
          companyName: 'Kotak Mahindra Bank',
        },
      }),
    ]);
    await retitleJobs();
    expect(updatePost.mock.calls[0][0].data).toEqual({
      title: SHOWN,
      ...CHENNAI,
      department: UNIT,
    });
  });

  it('leaves a job that already shows these rules', async () => {
    findMany.mockResolvedValue([row({ jobPost: shownPost() })]);
    expect(await retitleJobs()).toMatchObject({ read: 1, retitled: 0, filled: 0 });
    expect(updatePost).not.toHaveBeenCalled();
  });

  it('skips a record whose job is gone', async () => {
    findMany.mockResolvedValue([row({ jobPost: null })]);
    expect(await retitleJobs()).toMatchObject({ read: 1, retitled: 0 });
    expect(updatePost).not.toHaveBeenCalled();
  });

  it('fills experience only where the field policy shows it', async () => {
    const record = row({
      companyName: 'Acme',
      normalised: { title: 'AI Operations Engineer - 8 to 12 yrs', companyName: 'Acme' },
      jobPost: post({ title: 'AI Operations Engineer' }),
    });
    policiesFor.mockResolvedValue({ fields: { ...DEFAULT_FIELD_POLICY, experience: false } });
    findMany.mockResolvedValue([record]);
    await retitleJobs();
    expect(updatePost).not.toHaveBeenCalled();

    // The record's own field policy shows it.
    findMany.mockResolvedValue([{ ...record, overrides: { fields: { experience: true } } }]);
    await retitleJobs();
    expect(updatePost.mock.calls[0][0].data).toEqual({
      experienceMin: 8,
      experienceMax: 12,
      experienceKnown: true,
      experienceLevel: levelForYears(8),
    });
  });

  it('asks for a field policy once per source and board', async () => {
    findMany.mockResolvedValue([
      row({ id: 'l1' }),
      row({ id: 'l2', jobPost: post({ id: 'j2' }) }),
      row({ id: 'l3', boardId: 'b1', jobPost: post({ id: 'j3' }) }),
      row({ id: 'l4', boardId: 'b1', jobPost: post({ id: 'j4' }) }),
    ]);
    await retitleJobs();
    expect(policiesFor).toHaveBeenCalledTimes(2);
    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  it('resumes where the last batch stopped', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: TITLE_RULES_VERSION, cursor: 'l9', done: false })
    );
    await retitleJobs();
    expect(findMany.mock.calls[0][0].where).toEqual({
      id: { gt: 'l9' },
      jobPostId: { not: null },
    });
  });

  it('keeps walking after a full batch', async () => {
    findMany.mockResolvedValue(
      Array.from({ length: 300 }, (_, i) =>
        row({ id: `l${String(i).padStart(3, '0')}`, jobPost: shownPost() })
      )
    );
    expect((await retitleJobs()).done).toBe(false);
    expect(JSON.parse(redisSet.mock.calls[0][1])).toEqual({
      version: TITLE_RULES_VERSION,
      cursor: 'l299',
      done: false,
    });
  });

  it('does nothing once every published job meets these rules', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: TITLE_RULES_VERSION, cursor: 'l9', done: true })
    );
    expect(await retitleJobs()).toEqual({ read: 0, retitled: 0, filled: 0, done: true });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('starts over when the rules change', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: TITLE_RULES_VERSION - 1, cursor: 'l9', done: true })
    );
    await retitleJobs();
    expect(findMany.mock.calls[0][0].where).toEqual({ jobPostId: { not: null } });
  });

  it('starts over from a state it cannot read', async () => {
    redisGet.mockResolvedValue('{not json');
    await retitleJobs();
    expect(findMany.mock.calls[0][0].where).toEqual({ jobPostId: { not: null } });
  });
});
