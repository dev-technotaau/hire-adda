jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import { JobSourceCategory } from '@prisma/client';
import type { SourcePolicy } from '../../policy/source-policy';
import type { NormalisedJob } from '../../types';
import { Blocklist } from '../blocklist';
import { validateJob } from '../validate';

const job = (over: Partial<NormalisedJob> = {}): NormalisedJob => ({
  externalId: 'R1',
  title: 'Advanced Software Engineer',
  companyName: 'Honeywell',
  companyDomain: 'honeywell.com',
  companyWebsite: null,
  companyLogoUrl: null,
  companyIndustry: null,
  companySize: null,
  descriptionHtml: '<p>Design and build avionics software.</p>',
  descriptionText: 'Design and build avionics software.',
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
  jobTypeKnown: true,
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
  applyUrl: 'https://careers.honeywell.com/job/R1',
  applyHost: 'honeywell.com',
  sourceUrl: 'https://careers.honeywell.com/job/R1',
  originalSource: null,
  isWalkIn: false,
  walkInVenue: null,
  walkInStartDate: null,
  walkInEndDate: null,
  walkInTime: null,
  numberOfOpenings: null,
  referenceCode: null,
  flags: ['LOCATION_UNMAPPED'],
  unmapped: { location: 'India' },
  ...over,
});

const filters = (over: Partial<SourcePolicy['filters']> = {}): SourcePolicy['filters'] => ({
  countries: ['IN'],
  minDescriptionChars: 0,
  requireSalary: false,
  remote: 'include',
  ...over,
});

const validate = (j: NormalisedJob, f = filters()) =>
  validateJob(j, {
    policy: { filters: f } as SourcePolicy,
    category: JobSourceCategory.ATS_PUBLIC,
    blocklist: new Blocklist([]),
  });

describe("validateJob's place rule", () => {
  it('passes a job in India that names no city or state, shown as "India"', () => {
    expect(validate(job())).toBeNull();
  });

  it('still passes a job with a city, a state or remote', () => {
    expect(
      validate(job({ location: 'Pune, Maharashtra', city: 'Pune', region: 'Maharashtra' }))
    ).toBeNull();
    expect(validate(job({ location: 'Karnataka', region: 'Karnataka' }))).toBeNull();
    expect(validate(job({ location: 'Remote (India)', isRemote: true }))).toBeNull();
  });

  it("quotes what the source sent when there's no place at all", () => {
    expect(validate(job({ location: '', unmapped: { location: 'IND BNGL FL2-3 TWR 3' } }))).toEqual(
      {
        code: 'LOCATION_UNRESOLVED',
        message: 'No Indian city or state in "IND BNGL FL2-3 TWR 3"',
      }
    );
  });

  it('leaves a city-less job out of a source that lists its cities', () => {
    expect(validate(job(), filters({ includeCities: ['Pune'] }))).toMatchObject({
      code: 'CITY_NOT_INCLUDED',
      filter: true,
    });
  });
});
