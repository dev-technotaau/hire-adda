jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import { JobSourceCategory } from '@prisma/client';
import { categoryDefaults } from '../../policy/source-policy';
import type { NormalisedJob } from '../../types';
import { Blocklist } from '../blocklist';
import { validateJob } from '../validate';

const job = (over: Partial<NormalisedJob> = {}): NormalisedJob => ({
  externalId: 'R1',
  title: 'Relationship Manager',
  companyName: 'Kotak Mahindra Bank',
  companyDomain: 'kotak.com',
  companyWebsite: null,
  companyLogoUrl: null,
  companyIndustry: null,
  companySize: null,
  descriptionHtml: '',
  descriptionText: '',
  snippetOnly: false,
  requirements: null,
  benefits: null,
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
  applyUrl: 'https://hcbt.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/1',
  applyHost: 'oraclecloud.com',
  sourceUrl: 'https://hcbt.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/1',
  originalSource: 'kotak.com',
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

const validate = (category: JobSourceCategory, j: NormalisedJob) =>
  validateJob(j, {
    policy: categoryDefaults(category),
    category,
    blocklist: new Blocklist([]),
  });

const EMPLOYERS_OWN = [
  JobSourceCategory.ATS_PUBLIC,
  JobSourceCategory.ATS_PARTNER,
  JobSourceCategory.EMPLOYER_FEED,
  JobSourceCategory.CAREERS_SITE,
  JobSourceCategory.GOVERNMENT,
];
const RESELLERS = [JobSourceCategory.AGGREGATOR, JobSourceCategory.STAFFING_FEED];

describe('the description minimum (owner decision, 3 Nov 2026)', () => {
  it.each(EMPLOYERS_OWN)('publishes a %s job whatever its description', (category) => {
    expect(validate(category, job())).toBeNull();
    expect(validate(category, job({ descriptionText: 'Shrink Wrap Operator' }))).toBeNull();
  });

  it.each(RESELLERS)('keeps 200 characters for a %s listing', (category) => {
    expect(validate(category, job({ descriptionText: 'Shrink Wrap Operator' }))).toEqual({
      code: 'DESCRIPTION_TOO_SHORT',
      message: 'The description is 20 characters; the minimum is 200',
    });
  });

  it('indexes every category whatever the length', () => {
    for (const category of Object.values(JobSourceCategory)) {
      expect(categoryDefaults(category).seo.minDescriptionCharsForIndex).toBe(0);
    }
  });
});
