import { DEFAULT_FIELD_POLICY } from '../../policy/field-policy';
import { levelForYears } from '../../pipeline/experience';
import { readTitle } from '../../pipeline/title';
import type { NormalisedJob } from '../../types';
import {
  contentFor,
  diffContent,
  titleFills,
  type JobContent,
  type TitleFillable,
} from '../job-data';

const KOTAK =
  'Gold Loan Relationship Officer_Loans Against Gold-Marketing Branches Operations_Chennai';
const KOTAK_UNIT = 'Loans Against Gold, Marketing Branches Operations';
const CHENNAI = { location: 'Chennai, Tamil Nadu', latitude: 13.0827, longitude: 80.2707 };

const job = (over: Partial<NormalisedJob> = {}): NormalisedJob => ({
  externalId: 'x1',
  title: KOTAK,
  companyName: 'Kotak Mahindra Bank',
  companyDomain: 'kotak.com',
  companyWebsite: null,
  companyLogoUrl: null,
  companyIndustry: null,
  companySize: null,
  descriptionHtml: '<p>Offer gold loans to customers.</p>',
  descriptionText: 'Offer gold loans to customers.',
  snippetOnly: false,
  requirements: null,
  benefits: null,
  location: 'India',
  city: null,
  region: null,
  country: 'IN',
  additionalLocations: [],
  isRemote: false,
  workMode: null,
  latitude: null,
  longitude: null,
  jobType: 'FULL_TIME',
  jobTypeKnown: false,
  experienceMin: 0,
  experienceMax: null,
  experienceLevel: null,
  experienceKnown: false,
  salaryMin: null,
  salaryMax: null,
  salaryType: null,
  currency: 'INR',
  salaryDisclosed: false,
  functionalArea: null,
  department: null,
  roleCategory: null,
  industry: null,
  skills: [],
  educationRequired: null,
  sourcePostedAt: null,
  sourceUpdatedAt: null,
  sourceExpiresAt: null,
  applyUrl: 'https://jobs.example.com/apply/x1',
  applyHost: 'example.com',
  sourceUrl: 'https://jobs.example.com/x1',
  originalSource: null,
  isWalkIn: false,
  walkInVenue: null,
  walkInStartDate: null,
  walkInEndDate: null,
  walkInTime: null,
  numberOfOpenings: null,
  referenceCode: null,
  flags: [],
  unmapped: {},
  ...over,
});

/** A job whose source said nothing the title could fill. */
const EMPTY: TitleFillable = {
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
};

const fills = (
  title: string,
  current: Partial<TitleFillable> = {},
  opts: { experience: boolean; locked?: ReadonlySet<string> } = { experience: true }
) => titleFills(readTitle(title), { ...EMPTY, ...current }, opts);

describe('titleFills', () => {
  it('names the city where the source said only India', () => {
    expect(fills(KOTAK)).toEqual({ ...CHENNAI, department: KOTAK_UNIT });
  });

  it('sharpens a state to the city in it, and never names another place', () => {
    expect(fills(KOTAK, { location: 'Tamil Nadu' })).toEqual({
      ...CHENNAI,
      department: KOTAK_UNIT,
    });
    // Elsewhere, the title's city is one more place the job is in.
    expect(fills(KOTAK, { location: 'Karnataka' })).toEqual({
      additionalLocations: ['Chennai, Tamil Nadu'],
      department: KOTAK_UNIT,
    });
    expect(fills(KOTAK, { location: 'Pune, Maharashtra', latitude: 18.52 })).toEqual({
      additionalLocations: ['Chennai, Tamil Nadu'],
      department: KOTAK_UNIT,
    });
    expect(fills(KOTAK, { location: 'Remote (India)' }).location).toBeUndefined();
  });

  it("keeps the source's coordinates", () => {
    expect(fills(KOTAK, { latitude: 13, longitude: 80 })).toEqual({
      location: 'Chennai, Tamil Nadu',
      department: KOTAK_UNIT,
    });
  });

  it('adds the other cities a title names, each once', () => {
    expect(fills('Sales Executive - Pune / Mumbai / Delhi')).toEqual({
      location: 'Pune, Maharashtra',
      latitude: 18.5204,
      longitude: 73.8567,
      additionalLocations: ['Mumbai, Maharashtra', 'Delhi'],
    });
    expect(
      fills('Sales Executive - Pune / Mumbai / Delhi', {
        location: 'Mumbai, Maharashtra',
        additionalLocations: ['Pune, Maharashtra'],
      })
    ).toEqual({ additionalLocations: ['Pune, Maharashtra', 'Delhi'] });
  });

  it('fills the work mode only when the source gave none', () => {
    expect(fills('Java Developer - Remote')).toEqual({ workMode: 'REMOTE', isRemote: true });
    expect(fills('Lead Engineer - Systems (Hybrid)')).toEqual({ workMode: 'HYBRID' });
    expect(fills('Java Developer - Remote', { workMode: 'HYBRID' })).toEqual({});
  });

  it("fills the job type only when the source's was a default", () => {
    expect(fills('Data Analyst - Internship')).toEqual({ type: 'INTERNSHIP', jobTypeKnown: true });
    expect(fills('Data Analyst - Internship', { jobTypeKnown: true })).toEqual({});
  });

  it('fills experience only when unknown and shown under the field policy', () => {
    const title = 'AI Operations Engineer - 8 to 12 yrs';
    expect(fills(title)).toEqual({
      experienceMin: 8,
      experienceMax: 12,
      experienceKnown: true,
      experienceLevel: levelForYears(8),
    });
    expect(fills(title, { experienceLevel: 'MID' })).toEqual({
      experienceMin: 8,
      experienceMax: 12,
      experienceKnown: true,
    });
    expect(fills(title, { experienceKnown: true, experienceMin: 2, experienceMax: 4 })).toEqual({});
    expect(fills(title, {}, { experience: false })).toEqual({});
  });

  it('fills the department only when the source gave none', () => {
    const title = 'Area Sales Manager - HF_HOUSING FINANCE_0412_8087_1058005';
    expect(fills(title)).toEqual({ department: 'Housing Finance' });
    expect(fills(title, { department: 'Sales' })).toEqual({});
  });

  it('never fills a field a person edited', () => {
    const locked = (...fields: string[]) => ({ experience: true, locked: new Set(fields) });
    expect(fills(KOTAK, {}, locked('location', 'department'))).toEqual({});
    expect(fills(KOTAK, {}, locked('additionalLocations'))).toEqual({
      ...CHENNAI,
      department: KOTAK_UNIT,
    });
    expect(fills('Java Developer - Remote', {}, locked('workMode'))).toEqual({});
    expect(fills('Java Developer - Remote', {}, locked('isRemote'))).toEqual({
      workMode: 'REMOTE',
    });
    expect(fills('Data Analyst - Internship', {}, locked('type'))).toEqual({});
    expect(fills('AI Operations Engineer - 8 to 12 yrs', {}, locked('experienceMax'))).toEqual({});
  });

  it('fills nothing from a title that says nothing more', () => {
    expect(fills('Senior Payroll Specialist -11944')).toEqual({});
  });
});

describe('contentFor', () => {
  it('shows the title clean and fills what it says where the source said nothing', () => {
    expect(contentFor(job(), DEFAULT_FIELD_POLICY)).toMatchObject({
      title: 'Gold Loan Relationship Officer',
      ...CHENNAI,
      department: KOTAK_UNIT,
    });
  });

  it("never puts the title's values over the source's", () => {
    expect(
      contentFor(
        job({
          location: 'Pune, Maharashtra',
          city: 'Pune',
          latitude: 18.52,
          longitude: 73.86,
          department: 'Gold Loans',
        }),
        DEFAULT_FIELD_POLICY
      )
    ).toMatchObject({
      location: 'Pune, Maharashtra',
      latitude: 18.52,
      longitude: 73.86,
      department: 'Gold Loans',
      additionalLocations: ['Chennai, Tamil Nadu'],
    });
  });

  it('fills experience only where the field policy shows it', () => {
    const j = job({
      title: 'Staff Site Reliability Engineer - Bangalore | 10+ Yrs',
      companyName: 'Acme',
    });
    expect(contentFor(j, DEFAULT_FIELD_POLICY)).toMatchObject({
      title: 'Staff Site Reliability Engineer',
      location: 'Bengaluru, Karnataka',
      experienceMin: 10,
      experienceMax: null,
      experienceKnown: true,
      experienceLevel: levelForYears(10),
    });
    expect(contentFor(j, { ...DEFAULT_FIELD_POLICY, experience: false })).toMatchObject({
      experienceMin: 0,
      experienceMax: null,
      experienceKnown: false,
      experienceLevel: null,
    });
  });

  it("keeps the source's title where nothing else reads as one", () => {
    expect(contentFor(job({ title: '12345' }), DEFAULT_FIELD_POLICY).title).toBe('12345');
  });
});

describe('diffContent', () => {
  const content = contentFor(job(), DEFAULT_FIELD_POLICY);
  const live = (over: Partial<JobContent> = {}): Record<string, unknown> => ({
    ...content,
    ...over,
  });

  it('leaves a live title that is only shown clean now to the retitle walk', () => {
    const { data, diff } = diffContent(live({ title: KOTAK }), content, []);
    expect(data).toEqual({});
    expect(diff).toEqual({});
  });

  it('reports a title the source changed', () => {
    const before = 'Branch Manager_BRANCH BANKING_0466_1280_1010640';
    const { data, diff } = diffContent(live({ title: before }), content, []);
    expect(data).toEqual({ title: 'Gold Loan Relationship Officer' });
    expect(diff.title).toEqual({ before, after: 'Gold Loan Relationship Officer' });
  });

  it('never touches a locked title', () => {
    expect(diffContent(live({ title: 'Gold Loan Officer' }), content, ['title']).data).toEqual({});
  });

  it('reads the live title knowing the employer', () => {
    const company = 'Kotak Mahindra Bank Ltd';
    const next = contentFor(
      job({ title: 'Manager - Kotak Mahindra Bank', companyName: company }),
      DEFAULT_FIELD_POLICY
    );
    expect(next.title).toBe('Manager');
    const current = { ...next, title: 'Manager - Kotak Mahindra Bank' };
    expect(diffContent(current, next, [], { companyName: company }).data).toEqual({});
  });
});
