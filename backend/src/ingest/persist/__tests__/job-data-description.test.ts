import { DEFAULT_FIELD_POLICY } from '../../policy/field-policy';
import type { NormalisedJob } from '../../types';
import { contentFor, noDescriptionHtml, recordFlags, snippetHtml } from '../job-data';

const job = (over: Partial<NormalisedJob> = {}): NormalisedJob => ({
  externalId: 'x1',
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

const NOTE =
  "<p>Kotak Mahindra Bank hasn't published a description for this job. Apply on Kotak Mahindra Bank's site to find out more.</p>";

describe('a job whose employer published no description', () => {
  it('says so on its page, whatever the field policy shows', () => {
    expect(contentFor(job(), DEFAULT_FIELD_POLICY).description).toBe(NOTE);
    expect(contentFor(job(), { ...DEFAULT_FIELD_POLICY, description: 'SNIPPET' }).description).toBe(
      NOTE
    );
    // Whitespace alone is no description either.
    expect(contentFor(job({ descriptionText: '  \n ' }), DEFAULT_FIELD_POLICY).description).toBe(
      NOTE
    );
  });

  it('keeps the description a job has, however short', () => {
    const short = job({
      descriptionHtml: '<p>Shrink Wrap Operator</p>',
      descriptionText: 'Shrink Wrap Operator',
    });
    expect(contentFor(short, DEFAULT_FIELD_POLICY).description).toBe('<p>Shrink Wrap Operator</p>');
  });

  it('names an employer whose name ends in s the right way', () => {
    expect(noDescriptionHtml('Varun Beverages')).toContain("Apply on Varun Beverages' site");
    expect(
      snippetHtml(job({ companyName: 'Varun Beverages', descriptionText: 'Shrink Wrap Operator' }))
    ).toBe("<p>Shrink Wrap Operator</p><p>Read the full description on Varun Beverages' site.</p>");
    expect(snippetHtml(job({ descriptionText: 'Sell gold loans.' }))).toBe(
      "<p>Sell gold loans.</p><p>Read the full description on Kotak Mahindra Bank's site.</p>"
    );
  });

  it('escapes the name', () => {
    expect(noDescriptionHtml('A & B <Co>')).toContain('A &amp; B &lt;Co&gt; hasn');
  });

  it('is flagged on its warehouse record, not on the job', () => {
    const empty = job({ flags: ['EXPERIENCE_UNKNOWN'] });
    expect(recordFlags(empty)).toEqual(['EXPERIENCE_UNKNOWN', 'DESCRIPTION_MISSING']);
    expect(empty.flags).toEqual(['EXPERIENCE_UNKNOWN']);
    expect(recordFlags(job({ descriptionText: 'Sell gold loans.' }))).toEqual([]);
  });
});
