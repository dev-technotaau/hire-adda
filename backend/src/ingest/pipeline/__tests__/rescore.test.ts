const findMany = jest.fn();
const update = jest.fn();
const findBoard = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const reconsiderSeoMode = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => findMany(...args),
      update: (...args: unknown[]) => update(...args),
    },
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
  loadSource: jest.fn(async () => ({ category: 'ATS_PUBLIC', config: {} })),
  policiesFor: jest.fn(async () => ({ policy: { quality: { scamWeight: 0.3 } } })),
}));
jest.mock('../../warehouse/actions', () => ({
  normalisedOf: (link: { normalised: unknown }) => link.normalised,
}));
jest.mock('../../seo/ramp', () => ({
  reconsiderSeoMode: (...args: unknown[]) => reconsiderSeoMode(...args),
}));

import { SCAM_RULES_VERSION } from '../moderate';
import { rescoreScam } from '../rescore';

const NOTICE =
  'Service CT scanners for hospitals.\nRecruitment Fraud Alert We are aware of phishing scams targeting job seekers.\nNever send money to anyone suggesting they can provide employment with Acme.';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  sourceId: 's1',
  boardId: null,
  state: 'ACTIVE',
  jobPostId: 'j1',
  companyId: 'c1',
  flags: [],
  qualityScore: 80,
  scamScore: 40,
  decisions: { scamRules: [{ rule: 'KEYWORDS', score: 40 }], dedupe: [] },
  normalised: {
    title: 'Service Engineer',
    companyName: 'Acme',
    companyDomain: 'acme.com',
    applyHost: 'myworkdayjobs.com',
    descriptionText: NOTICE,
    requirements: null,
    currency: 'INR',
    salaryMin: null,
    salaryMax: null,
    salaryType: null,
    experienceKnown: false,
    experienceMin: 0,
    experienceMax: null,
    flags: [],
    snippetOnly: false,
    skills: [],
  },
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  findMany.mockResolvedValue([]);
  update.mockResolvedValue({});
  reconsiderSeoMode.mockResolvedValue('INDEX_NO_MARKUP');
});

describe('rescoreScam', () => {
  it('lowers a live job a fraud notice flagged, and offers it an indexing place', async () => {
    findMany.mockResolvedValue([row()]);
    const result = await rescoreScam();
    expect(result).toMatchObject({ read: 1, lowered: 1, indexed: 1, done: true });
    const data = update.mock.calls[0][0].data;
    expect(data.scamScore).toBe(0);
    expect(data.decisions).toMatchObject({ scamRules: [], dedupe: [] });
    expect(reconsiderSeoMode).toHaveBeenCalledWith(
      expect.objectContaining({ jobPostId: 'j1', job: expect.objectContaining({ scamScore: 0 }) })
    );
  });

  it('lowers a duplicate without offering it a place', async () => {
    findMany.mockResolvedValue([row({ state: 'DUPLICATE' })]);
    expect(await rescoreScam()).toMatchObject({ lowered: 1, indexed: 0 });
    expect(reconsiderSeoMode).not.toHaveBeenCalled();
  });

  it('leaves a score the rules still give', async () => {
    findMany.mockResolvedValue([
      row({
        scamScore: 39,
        normalised: { ...row().normalised, descriptionText: 'Network marketing opportunity.' },
      }),
    ]);
    expect((await rescoreScam()).lowered).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });

  it('never raises a score', async () => {
    findMany.mockResolvedValue([
      row({
        scamScore: 0,
        normalised: { ...row().normalised, descriptionText: 'Registration fee Rs. 500 to apply.' },
      }),
    ]);
    await rescoreScam();
    expect(update).not.toHaveBeenCalled();
  });

  it('sends an engine rejection the rules no longer make back for a fresh decision', async () => {
    findMany.mockResolvedValue([
      row({
        state: 'REJECTED',
        rejectCode: 'SCAM_APPLICANT_PAYS',
        scamScore: 0,
        normalised: {
          ...row().normalised,
          descriptionText: 'Track and follow up on interview feedback and next steps.',
        },
      }),
    ]);
    expect(await rescoreScam()).toMatchObject({ reconsidered: 1, lowered: 0 });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { contentHash: 'reprocess' },
    });
  });

  it('keeps a rejection the rules still make', async () => {
    findMany.mockResolvedValue([
      row({
        state: 'REJECTED',
        rejectCode: 'SCAM_APPLICANT_PAYS',
        normalised: { ...row().normalised, descriptionText: 'Registration fee Rs. 500 to apply.' },
      }),
    ]);
    expect((await rescoreScam()).reconsidered).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });

  it('resumes where the last batch stopped', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: SCAM_RULES_VERSION, cursor: 'l9', done: false })
    );
    await rescoreScam();
    expect(findMany.mock.calls[0][0].where.id).toEqual({ gt: 'l9' });
  });

  it('keeps walking after a full batch', async () => {
    findMany.mockResolvedValue(
      Array.from({ length: 300 }, (_, i) =>
        row({ id: `l${String(i).padStart(3, '0')}`, scamScore: 0 })
      )
    );
    expect((await rescoreScam()).done).toBe(false);
    expect(JSON.parse(redisSet.mock.calls[0][1])).toMatchObject({ cursor: 'l299', done: false });
  });

  it('does nothing once every record has met these rules', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: SCAM_RULES_VERSION, cursor: 'l9', done: true })
    );
    expect(await rescoreScam()).toMatchObject({ read: 0, done: true });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('starts over when the rules change', async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ version: SCAM_RULES_VERSION - 1, cursor: 'l9', done: true })
    );
    await rescoreScam();
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0].where.id).toBeUndefined();
  });
});
