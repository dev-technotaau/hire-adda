import { DEFAULT_FIELD_POLICY } from '../../policy/field-policy';
import type { NormalisedJob } from '../../types';
import { applyEdits, contentFor, readingChanges, requirementFills } from '../job-data';
import { readRequirements } from '../../pipeline/requirements';

/**
 * What a description's reading fills on an imported job
 * (docs/candidate-career-stage/STAGE-FEATURES.md §5): only empty fields, only
 * where the field policy shows that kind of fact, never a locked field.
 */

const TEXT = [
  'Eligibility: B.Tech (CSE/IT) 2025 and 2026 batch',
  'Immediate joiners preferred',
  'CTC: 4-6 LPA',
  'Walk-in drive on 5th Dec 2026, 10 AM to 3 PM',
  'Venue: Hall 2, Cyber Towers, HITEC City, Hyderabad',
].join('\n');

const job = (over: Partial<NormalisedJob> = {}): NormalisedJob => ({
  externalId: 'x1',
  title: 'Graduate Engineer Trainee',
  companyName: 'Acme Tech',
  companyDomain: 'acme.example',
  companyWebsite: null,
  companyLogoUrl: null,
  companyIndustry: null,
  companySize: null,
  descriptionHtml: `<p>${TEXT.replace(/\n/g, '</p><p>')}</p>`,
  descriptionText: TEXT,
  snippetOnly: false,
  requirements: null,
  benefits: null,
  location: 'Hyderabad, Telangana',
  city: 'Hyderabad',
  region: 'Telangana',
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
  sourcePostedAt: '2026-11-26T09:00:00.000Z',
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

describe('contentFor and the description’s reading', () => {
  it('fills every empty field the description states', () => {
    expect(contentFor(job(), DEFAULT_FIELD_POLICY)).toMatchObject({
      specificDegrees: ['BTECH_BE'],
      degreeSpecializations: ['Computer Science', 'Information Technology'],
      eligibleBatches: [2025, 2026],
      noticePeriodPreference: ['IMMEDIATE'],
      descriptionPayMin: 400_000,
      descriptionPayMax: 600_000,
      isWalkIn: true,
      walkInStartDate: new Date('2026-12-05T00:00:00Z'),
      walkInTime: '10 AM to 3 PM',
      walkInVenue: 'Hall 2, Cyber Towers, HITEC City, Hyderabad',
    });
  });

  it('follows the field policy', () => {
    const c = contentFor(job(), {
      ...DEFAULT_FIELD_POLICY,
      education: false,
      requirements: false,
      salary: false,
      description: 'SNIPPET',
    });
    expect(c).toMatchObject({
      specificDegrees: [],
      degreeSpecializations: [],
      eligibleBatches: [],
      noticePeriodPreference: [],
      descriptionPayMin: null,
      descriptionPayMax: null,
      isWalkIn: false,
      walkInVenue: null,
    });
  });

  it('never reads pay over a salary the source gave', () => {
    const c = contentFor(
      job({ salaryMin: 300_000, salaryMax: 350_000, salaryType: 'ANNUAL', salaryDisclosed: true }),
      DEFAULT_FIELD_POLICY
    );
    expect(c.descriptionPayMin).toBeNull();
    expect(c.salaryMin).toBe(300_000);
  });

  it('keeps the source’s own walk-in details and fills only what it left empty', () => {
    const c = contentFor(
      job({ isWalkIn: true, walkInVenue: 'Our Hyderabad office', walkInTime: null }),
      DEFAULT_FIELD_POLICY
    );
    expect(c.walkInVenue).toBe('Our Hyderabad office');
    expect(c.walkInTime).toBe('10 AM to 3 PM');
  });

  it('leaves a job that says nothing as it was', () => {
    const c = contentFor(
      job({ descriptionText: 'Build features with a friendly team.', title: 'Engineer' }),
      DEFAULT_FIELD_POLICY
    );
    expect(c).toMatchObject({
      specificDegrees: [],
      eligibleBatches: [],
      noticePeriodPreference: [],
      isWalkIn: false,
      descriptionPayMin: null,
    });
  });
});

describe('requirementFills', () => {
  it('never fills a field a person locked', () => {
    const reading = readRequirements({
      title: 'x',
      description: TEXT,
      now: new Date('2026-11-27'),
    });
    const current = {
      ...contentFor(job({ descriptionText: '' }), DEFAULT_FIELD_POLICY),
    };
    const out = requirementFills(reading, current, {
      fields: DEFAULT_FIELD_POLICY,
      locked: new Set(['eligibleBatches', 'isWalkIn']),
    });
    expect(out.eligibleBatches).toBeUndefined();
    expect(out.isWalkIn).toBeUndefined();
    expect(out.walkInVenue).toBeUndefined();
    expect(out.specificDegrees).toEqual(['BTECH_BE']);
  });
});

describe('readingChanges', () => {
  it('writes only what differs, never a locked field', () => {
    const next = contentFor(job(), DEFAULT_FIELD_POLICY);
    const current = {
      specificDegrees: ['BTECH_BE'],
      degreeSpecializations: [],
      eligibleBatches: [],
      noticePeriodPreference: [],
      descriptionPayMin: null,
      descriptionPayMax: null,
      isWalkIn: false,
      walkInStartDate: null,
      walkInEndDate: null,
      walkInTime: null,
      walkInVenue: null,
    };
    const data = readingChanges(current, next, ['noticePeriodPreference']);
    expect(Object.keys(data).sort()).toEqual(
      [
        'degreeSpecializations',
        'descriptionPayMax',
        'descriptionPayMin',
        'eligibleBatches',
        'isWalkIn',
        'walkInStartDate',
        'walkInTime',
        'walkInVenue',
      ].sort()
    );
  });

  it('clears what a newer reading no longer finds', () => {
    const next = contentFor(job({ descriptionText: 'Nothing to read.' }), DEFAULT_FIELD_POLICY);
    const data = readingChanges({ eligibleBatches: [2024], isWalkIn: false }, next, []);
    expect(data.eligibleBatches).toEqual([]);
  });
});

describe('applyEdits for the read fields', () => {
  it('keeps only valid values', () => {
    const c = applyEdits(contentFor(job(), DEFAULT_FIELD_POLICY), {
      values: {
        specificDegrees: ['MBA_PGDM', 'NOT_A_DEGREE'],
        noticePeriodPreference: ['ONE_MONTH', 'SOON'],
        eligibleBatches: ['2025', 'x', 1800],
        degreeSpecializations: [' Finance ', ''],
        walkInStartDate: '2026-12-09T00:00:00.000Z',
        isWalkIn: 0,
      },
    });
    expect(c.specificDegrees).toEqual(['MBA_PGDM']);
    expect(c.noticePeriodPreference).toEqual(['ONE_MONTH']);
    expect(c.eligibleBatches).toEqual([2025]);
    expect(c.degreeSpecializations).toEqual(['Finance']);
    expect(c.walkInStartDate).toEqual(new Date('2026-12-09T00:00:00.000Z'));
    expect(c.isWalkIn).toBe(false);
  });
});
