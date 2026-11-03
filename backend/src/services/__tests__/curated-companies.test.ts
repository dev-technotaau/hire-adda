jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../ingest/surface-scope', () => ({ jobSurfaceWhere: jest.fn(async () => ({})) }));

import { companyMatches, type CompanyFacts } from '../curated-companies';

const company = (over: Partial<CompanyFacts> = {}): CompanyFacts => ({
  id: 'c1',
  companyName: 'Acme',
  industry: null,
  city: null,
  locations: [],
  companyType: null,
  isVerified: false,
  openJobs: 10,
  areas: {},
  latestPostedAt: null,
  ...over,
});

describe('companyMatches', () => {
  it('goes by what most of its classified jobs are', () => {
    const preset = { jobAreas: ['IT_SOFTWARE', 'IT_HARDWARE'] };
    expect(
      companyMatches(preset, company({ areas: { IT_SOFTWARE: 3, IT_HARDWARE: 2, SALES: 5 } }))
    ).toBe(true);
    expect(companyMatches(preset, company({ areas: { IT_SOFTWARE: 3, SALES: 7 } }))).toBe(false);
  });

  it('does not judge a company by one job', () => {
    expect(
      companyMatches({ jobAreas: ['IT_SOFTWARE'] }, company({ areas: { IT_SOFTWARE: 1 } }))
    ).toBe(false);
  });

  it('takes a word in its stated industry or its name instead', () => {
    const preset = { jobAreas: ['BANKING'], industries: ['banking'], names: ['bank'] };
    expect(companyMatches(preset, company({ industry: 'Investment Banking' }))).toBe(true);
    expect(companyMatches(preset, company({ companyName: 'CSB Bank' }))).toBe(true);
    expect(companyMatches(preset, company())).toBe(false);
  });

  it('needs every other key as well', () => {
    expect(companyMatches({ companyType: 'MNC' }, company({ companyType: 'MNC' }))).toBe(true);
    expect(companyMatches({ companyType: 'MNC' }, company())).toBe(false);
    expect(companyMatches({ isVerified: true }, company())).toBe(false);
    expect(companyMatches({ hasOpenJobs: true }, company({ openJobs: 0 }))).toBe(false);
    expect(companyMatches({ minOpenJobs: 20 }, company({ openJobs: 19 }))).toBe(false);
    expect(companyMatches({ minOpenJobs: 20 }, company({ openJobs: 20 }))).toBe(true);
  });

  it('reads a recent window from its newest open job', () => {
    const now = Date.parse('2026-11-10T00:00:00Z');
    const preset = { postedWithinDays: 7 };
    const days = (n: number) => now - n * 86_400_000;
    expect(companyMatches(preset, company({ latestPostedAt: days(6) }), now)).toBe(true);
    expect(companyMatches(preset, company({ latestPostedAt: days(8) }), now)).toBe(false);
    expect(companyMatches(preset, company({ latestPostedAt: null }), now)).toBe(false);
  });
});
