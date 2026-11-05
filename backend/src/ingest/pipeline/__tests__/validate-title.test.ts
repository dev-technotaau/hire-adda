/**
 * A title of any length is a title (owner decision, 5 Nov 2026): "SDE",
 * "SDET" and Cisco's 198-character titles are real jobs. What a title
 * mustn't carry still turns it away.
 */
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

const CISCO =
  'Software Engineer Technical Leader - Embedded C, Networking(L2/L3/OSPF/Network Processor/Optical Network/SFP/QSFP/Linux device drivers/Board bring-up/Hardware Software Integration) - 15+ Yrs';

describe('the title checks', () => {
  it.each(['SDE', 'SDET', 'HR', CISCO, `${CISCO} ${CISCO}`])('takes "%s"', (title) => {
    expect(validate(JobSourceCategory.ATS_PUBLIC, job({ title }))).toBeNull();
  });

  it('still turns away a title with a phone number or pay in it', () => {
    expect(
      validate(JobSourceCategory.ATS_PUBLIC, job({ title: 'Telecaller call 9876543210' }))?.code
    ).toBe('TITLE_HAS_PHONE');
    expect(
      validate(JobSourceCategory.ATS_PUBLIC, job({ title: 'Data Entry ₹25000 per month' }))?.code
    ).toBe('TITLE_HAS_PRICE');
  });
});
