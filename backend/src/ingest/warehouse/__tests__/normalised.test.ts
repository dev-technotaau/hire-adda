import type { ExternalJobLink } from '@prisma/client';
import { contentFor } from '../../persist/job-data';
import { DEFAULT_FIELD_POLICY } from '../../policy/field-policy';
import type { NormalisedJob } from '../../types';
import { normalisedOf } from '../normalised';

const stored = (normalised: unknown) =>
  ({ normalised }) as unknown as Pick<ExternalJobLink, 'normalised'>;

const job: NormalisedJob = {
  externalId: 'x1',
  title: 'Relationship Manager',
  companyName: 'Kotak Mahindra Bank',
  companyDomain: 'kotak.com',
  companyWebsite: null,
  companyLogoUrl: null,
  companyIndustry: null,
  companySize: null,
  descriptionHtml: '<p>Sell gold loans.</p>',
  descriptionText: 'Sell gold loans.',
  snippetOnly: false,
  requirements: 'Graduate',
  benefits: 'Provident fund',
  location: 'Chennai, Tamil Nadu',
  city: 'Chennai',
  region: 'Tamil Nadu',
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
};

/** What retention leaves of a record past its source's retention (housekeeping.ts). */
const retained = (): Record<string, unknown> => {
  const kept: Record<string, unknown> = { ...job };
  for (const key of ['descriptionHtml', 'descriptionText', 'requirements', 'benefits']) {
    delete kept[key];
  }
  return kept;
};

describe('normalisedOf', () => {
  it('returns a complete stored job as it is', () => {
    expect(normalisedOf(stored(job))).toBe(job);
  });

  it('gives a job whose description retention removed empty text, not undefined', () => {
    const read = normalisedOf(stored(retained()));
    expect(read).toEqual({
      ...job,
      descriptionHtml: '',
      descriptionText: '',
      requirements: null,
      benefits: null,
    });
    // The description walk and the duplicates page read these.
    expect(read?.descriptionText.length).toBe(0);
    expect(read?.descriptionText.trim()).toBe('');
  });

  it('lets the page content be built from such a job, as a job with no description', () => {
    const read = normalisedOf(stored(retained()));
    expect(read).not.toBeNull();
    const content = contentFor(read as NormalisedJob, DEFAULT_FIELD_POLICY);
    expect(content.description).toContain("Kotak Mahindra Bank hasn't published a description");
  });

  it('keeps what a partly emptied record still has', () => {
    const partial = { ...job, requirements: undefined, benefits: undefined };
    const read = normalisedOf(stored(partial));
    expect(read?.descriptionText).toBe('Sell gold loans.');
    expect(read?.requirements).toBeNull();
    expect(read?.benefits).toBeNull();
  });

  it('is null when the record holds no job', () => {
    expect(normalisedOf(stored(null))).toBeNull();
    expect(normalisedOf(stored('a job'))).toBeNull();
    expect(normalisedOf(stored({ descriptionText: 'Sell gold loans.' }))).toBeNull();
  });
});
