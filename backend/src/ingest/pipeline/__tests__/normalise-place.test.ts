jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/redis', () => ({ redis: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
// The real sanitiser loads jsdom, which needs an ES module Jest can't load
// (@exodus/bytes). These tests are about places, so the HTML comes back as it
// went in; for the plain <p> markup used here DOMPurify returns the same.
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (dirty: string) => dirty },
  clearWindow: () => undefined,
}));

import type { SourcePolicy } from '../../policy/source-policy';
import type { ConnectorCapabilities, RawJob, RawJobFields } from '../../types';
import { MappingEngine } from '../mapping';
import { normaliseJob } from '../normalise';

const capabilities: ConnectorCapabilities = {
  snapshot: 'complete',
  expirySignal: 'absence',
  fullDescription: true,
  multiBoard: true,
  clickUrlIsTracking: false,
};
const ctx = {
  sourceKey: 'workday',
  capabilities,
  policy: {} as SourcePolicy,
  mapping: new MappingEngine([]),
  skills: { terms: new Map<string, string>() },
};

const raw = (
  locations: string[],
  fields: Partial<RawJobFields> = {},
  externalId: string | null = 'R1'
): RawJob => ({
  externalId,
  raw: {},
  fields: {
    title: 'Advanced Software Engineer',
    companyName: 'FIS',
    locations: locations.map((text) => ({ text })),
    description: '<p>Build payment systems.</p>',
    applyUrl: 'https://fis.wd5.myworkdayjobs.com/SearchJobs/job/R1',
    ...fields,
  },
});

const normalised = (r: RawJob) => {
  const result = normaliseJob(r, ctx);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.job;
};

describe("normaliseJob: a place the location fields don't name", () => {
  it("reads an employer's office code", () => {
    const job = normalised(raw(['IND BNGL FL2-3 TWR 3, India']));
    expect(job).toMatchObject({
      location: 'Bengaluru, Karnataka',
      city: 'Bengaluru',
      region: 'Karnataka',
    });
    expect(job.latitude).not.toBeNull();
    expect(job.flags).toContain('LOCATION_FROM_CODE');
    expect(job.flags).not.toContain('LOCATION_UNMAPPED');
    expect(job.unmapped.location).toBeUndefined();
  });

  it('reads a city the title names', () => {
    const job = normalised(
      raw(['India'], {
        title:
          'Gold Loan Relationship Officer_Loans Against Gold-Marketing Branches Operations_Chennai',
        companyName: 'Kotak Mahindra Bank',
      })
    );
    expect(job).toMatchObject({ location: 'Chennai, Tamil Nadu', city: 'Chennai' });
    expect(job.flags).toContain('LOCATION_FROM_TITLE');
  });

  it("reads the description's Location: line", () => {
    const job = normalised(
      raw(['India'], { description: '<p>About the role</p><p>Location: Pune, Maharashtra</p>' })
    );
    expect(job).toMatchObject({ location: 'Pune, Maharashtra', city: 'Pune' });
    expect(job.flags).toContain('LOCATION_FROM_DESCRIPTION');
  });

  it('keeps a job that names no place anywhere as India', () => {
    const job = normalised(raw(['India']));
    expect(job).toMatchObject({ location: 'India', city: null, region: null });
    expect(job.flags).toContain('LOCATION_UNMAPPED');
    expect(job.unmapped.location).toBe('India');
  });

  it('never reads a place from a location outside India', () => {
    const job = normalised(raw(['BLR Annex, Westerville, OH, United States', 'India']));
    expect(job).toMatchObject({ location: 'India', city: null });
  });

  it('leaves a remote job remote', () => {
    const job = normalised(raw(['Remote, India'], { description: '<p>Location: Pune</p>' }));
    expect(job).toMatchObject({ isRemote: true, city: null });
  });

  it("keeps a job's derived id whatever place is read for it", () => {
    const placed = normalised(raw(['India'], { description: '<p>Location: Pune</p>' }, null));
    const unplaced = normalised(raw(['India'], {}, null));
    expect(placed.city).toBe('Pune');
    expect(placed.externalId).toBe(unplaced.externalId);
  });
});

describe('normaliseJob: the workplace within the city', () => {
  const branch = (site: string | null, siteKey: string | null) => ({
    ...raw([]),
    fields: {
      ...raw([]).fields,
      locations: [{ text: 'Mumbai, Maharashtra, India', country: 'IN', site, siteKey }],
    },
  });

  it('shows the branch before the city, and keeps its key for the duplicate check', () => {
    const job = normalised(branch('Dadar (East)', 'oracle:300000123'));
    expect(job.location).toBe('Dadar (East), Mumbai, Maharashtra');
    expect(job.city).toBe('Mumbai');
    expect(job.site).toBe('Dadar (East)');
    expect(job.siteKey).toBe('oracle:300000123');
  });

  it('shows no branch that only repeats the city, and keeps the key all the same', () => {
    const job = normalised(branch('Mumbai', 'oracle:300000124'));
    expect(job.location).toBe('Mumbai, Maharashtra');
    expect(job.site).toBeNull();
    expect(job.siteKey).toBe('oracle:300000124');
  });

  it('names none where the source names none', () => {
    const job = normalised(raw(['Mumbai, Maharashtra, India']));
    expect(job.location).toBe('Mumbai, Maharashtra');
    expect(job.site).toBeNull();
    expect(job.siteKey).toBeNull();
  });
});
