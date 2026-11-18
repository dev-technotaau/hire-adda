const linkFindMany = jest.fn();
const linkUpdateMany = jest.fn();
const linkCount = jest.fn();
const clusterCreate = jest.fn();
const clusterUpdate = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findMany: (...args: unknown[]) => linkFindMany(...args),
      updateMany: (...args: unknown[]) => linkUpdateMany(...args),
      count: (...args: unknown[]) => linkCount(...args),
    },
    jobPost: { findMany: jest.fn(async () => []) },
    jobDuplicateDecision: { findMany: jest.fn(async () => []) },
    jobDuplicateCluster: {
      findUnique: jest.fn(async () => null),
      create: (...args: unknown[]) => clusterCreate(...args),
      update: (...args: unknown[]) => clusterUpdate(...args),
    },
  },
}));

import { descriptionKey } from '../../pipeline/dedupe-keys';
import {
  findDuplicates,
  requisitionKey,
  strandedGroupsWhere,
  upsertCluster,
  type DedupeMatch,
  type DedupeSubject,
} from '../resolve';

/** Kotak fills one description in for its branches' vacancies (Nov 2026). */
const TEMPLATE = 'Acquire and serve customers at the branch. Cross-sell bank products.';
const OTHER_TEXT = 'Lead the trade finance domain architecture for corporate clients.';
const SIMHASH = BigInt('123456789');

const subject = (over: Partial<DedupeSubject> = {}): DedupeSubject => ({
  linkId: 'l1',
  sourceId: 'oracle-recruiting',
  boardId: 'kotak-board',
  externalId: 'REQ-1',
  descriptionKey: descriptionKey(TEMPLATE),
  precedence: 5,
  descriptionLength: TEMPLATE.length,
  firstSeenAt: new Date('2026-11-01T00:00:00Z'),
  atsIdentity: null,
  canonicalApplyUrl: 'kotak.example/req-1',
  fingerprint: 'fp',
  simhash: SIMHASH,
  simhashBands: ['0:aaaa'],
  companyId: 'kotak',
  companyName: 'Kotak Mahindra Bank',
  title: 'Personal Banker',
  city: 'Chennai',
  postedAt: null,
  ...over,
});

/** Another record the engine holds: by default a live one on the same board. */
const row = (over: Record<string, unknown> = {}) => ({
  id: 'k2',
  sourceId: 'oracle-recruiting',
  boardId: 'kotak-board',
  externalId: 'REQ-2',
  title: 'Personal Banker',
  city: 'Chennai',
  jobPostId: 'j2',
  clusterId: null,
  state: 'ACTIVE',
  firstSeenAt: new Date('2026-10-01T00:00:00Z'),
  simhash: SIMHASH,
  companyId: 'kotak',
  sourcePostedAt: null,
  normalised: { descriptionText: TEMPLATE },
  source: { category: 'CAREERS_SITE', legalBasis: 'PUBLIC_CAREERS_API' },
  board: { legalBasis: null },
  ...over,
});

/** What each lookup of findDuplicates finds. */
let found: { ats: unknown[]; url: unknown[]; fingerprint: unknown[]; simhash: unknown[] };

beforeEach(() => {
  jest.clearAllMocks();
  found = { ats: [], url: [], fingerprint: [], simhash: [] };
  linkFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
    if ('atsIdentity' in where) return found.ats;
    if ('canonicalApplyUrl' in where) return found.url;
    if ('fingerprint' in where) return found.fingerprint;
    if ('simhashBands' in where) return found.simhash;
    return [];
  });
  linkUpdateMany.mockResolvedValue({ count: 1 });
  linkCount.mockResolvedValue(2);
  clusterCreate.mockResolvedValue({ id: 'c1' });
  clusterUpdate.mockResolvedValue({ id: 'c1' });
});

describe("findDuplicates on an employer's own board", () => {
  it('takes another requisition with the same title and city for another opening', async () => {
    found.fingerprint = [row({ normalised: { descriptionText: OTHER_TEXT } })];
    const verdict = await findDuplicates(subject());
    expect(verdict.matches).toEqual([]);
    expect(verdict.winner).toBeNull();
  });

  it("takes the employer's template description, filled in elsewhere, for another job", async () => {
    found.simhash = [
      row({ title: 'Relationship Manager', city: 'Pune' }),
      row({ id: 'k3', externalId: 'REQ-3', city: 'Pune' }),
    ];
    expect((await findDuplicates(subject())).matches).toEqual([]);
  });

  it('takes a posting repeated word for word for one job, and settles it', async () => {
    found.fingerprint = [row()];
    found.simhash = [row()];
    const verdict = await findDuplicates(subject());
    expect(verdict.matches).toHaveLength(1);
    expect(verdict.matches[0]).toMatchObject({ linkId: 'k2', identical: true });
    // The live copy seen first stays public.
    expect(verdict.winner?.linkId).toBe('k2');
  });

  it('takes the same ATS job for one job, whatever it says', async () => {
    found.ats = [row({ title: 'Teller', normalised: { descriptionText: OTHER_TEXT } })];
    const verdict = await findDuplicates(subject({ atsIdentity: 'ORACLE|kotak|1' }));
    expect(verdict.matches[0]).toMatchObject({ matchType: 'ATS_IDENTITY', identical: false });
  });

  // Kotak opens the same role, word for word, at many branches of one city (18 Nov 2026)
  it('takes the same posting at another branch for another opening', async () => {
    const atDadar = row({ normalised: { descriptionText: TEMPLATE, siteKey: 'oracle:1354' } });
    found.fingerprint = [atDadar];
    found.simhash = [atDadar];
    const verdict = await findDuplicates(subject({ siteKey: 'oracle:0631' }));
    expect(verdict.matches).toEqual([]);
    expect(verdict.winner).toBeNull();
  });

  it('takes the same posting at the same branch for one job', async () => {
    found.fingerprint = [
      row({ normalised: { descriptionText: TEMPLATE, siteKey: 'oracle:1354' } }),
    ];
    const verdict = await findDuplicates(subject({ siteKey: 'oracle:1354' }));
    expect(verdict.matches[0]).toMatchObject({ linkId: 'k2', identical: true });
  });

  it('compares no branch where only one record names one', async () => {
    found.fingerprint = [row()];
    const verdict = await findDuplicates(subject({ siteKey: 'oracle:0631' }));
    expect(verdict.matches[0]).toMatchObject({ linkId: 'k2', identical: true });
  });
});

describe('findDuplicates across sources', () => {
  const elsewhere = { sourceId: 'careers-jsonld', boardId: 'kotak-site' };

  it("takes another source's posting with the same title and city for the same job", async () => {
    found.fingerprint = [row({ ...elsewhere, normalised: { descriptionText: OTHER_TEXT } })];
    const verdict = await findDuplicates(subject());
    expect(verdict.matches[0]).toMatchObject({ matchType: 'FINGERPRINT', identical: false });
  });

  it('takes a similar description for the same job only with the same title', async () => {
    found.simhash = [row({ ...elsewhere, title: 'Relationship Manager' })];
    expect((await findDuplicates(subject())).matches).toEqual([]);

    found.simhash = [row({ ...elsewhere, city: null })];
    expect((await findDuplicates(subject())).matches[0]).toMatchObject({ matchType: 'SIMHASH' });

    found.simhash = [row({ ...elsewhere, city: 'Pune' })];
    expect((await findDuplicates(subject())).matches).toEqual([]);
  });

  // Cisco's careers site and its Workday board, 5 Nov 2026.
  it("takes another source's copy of the same requisition for the same job, for certain", async () => {
    found.fingerprint = [
      row({ ...elsewhere, externalId: '2025941-1', normalised: { descriptionText: OTHER_TEXT } }),
    ];
    const verdict = await findDuplicates(subject({ externalId: '2025941' }));
    expect(verdict.matches[0]).toMatchObject({ matchType: 'FINGERPRINT', sameRequisition: true });
  });

  it('takes another requisition elsewhere for another job, whatever its title and text', async () => {
    found.fingerprint = [row({ ...elsewhere, externalId: '2030493-1' })];
    found.simhash = [row({ ...elsewhere, externalId: '2030493-1' })];
    expect((await findDuplicates(subject({ externalId: '2025714' }))).matches).toEqual([]);
  });
});

describe('requisitionKey', () => {
  it('reads the requisition a record id names', () => {
    expect(requisitionKey('2025941-1')).toBe('2025941');
    expect(requisitionKey('2025941')).toBe('2025941');
    expect(requisitionKey('R0123456')).toBe('123456');
    expect(requisitionKey('JR-0012345')).toBe('12345');
    expect(requisitionKey('8247127')).toBe('8247127');
  });

  it('reads none in an id that names no requisition', () => {
    expect(requisitionKey('REQ-1')).toBeNull();
    expect(requisitionKey('7b3e2a10-4c2d-4f6e-9a1b-2c3d4e5f6a7b')).toBeNull();
    expect(requisitionKey('ABC12DEF')).toBeNull();
  });
});

describe('strandedGroupsWhere', () => {
  it('finds groups kept by a record with a listed hidden copy and no live one', () => {
    expect(strandedGroupsWhere()).toEqual({
      status: { not: 'DISSOLVED' },
      canonicalLinkId: { not: null },
      members: {
        some: { state: 'DUPLICATE', missingRuns: 0 },
        none: { state: { in: ['ACTIVE', 'HIDDEN_TEMP'] } },
      },
    });
  });
});

describe('upsertCluster', () => {
  const match = (over: Partial<DedupeMatch> = {}): DedupeMatch => ({
    kind: 'link',
    linkId: 'k2',
    jobPostId: 'j2',
    clusterId: null,
    state: 'ACTIVE',
    precedence: 5,
    descriptionLength: 100,
    firstSeenAt: new Date('2026-10-01T00:00:00Z'),
    matchType: 'FINGERPRINT',
    confidence: 75,
    identical: false,
    sameRequisition: false,
    key: 'oracle-recruiting:REQ-2',
    ...over,
  });
  const cluster = (m: DedupeMatch) =>
    upsertCluster({
      subjectLinkId: 'l1',
      verdict: { winner: m, beaten: [], matches: [m], templateSpam: false },
      canonical: { linkId: 'k2', jobPostId: 'j2' },
    });

  it('settles a posting repeated word for word by itself', async () => {
    await cluster(match({ identical: true }));
    expect(clusterCreate.mock.calls[0][0].data.status).toBe('AUTO_RESOLVED');
  });

  it("leaves another source's likely copy for a person to confirm", async () => {
    await cluster(match());
    expect(clusterCreate.mock.calls[0][0].data.status).toBe('NEEDS_REVIEW');
  });

  it("settles another source's copy of the same requisition by itself", async () => {
    await cluster(match({ sameRequisition: true }));
    expect(clusterCreate.mock.calls[0][0].data.status).toBe('AUTO_RESOLVED');
  });
});
