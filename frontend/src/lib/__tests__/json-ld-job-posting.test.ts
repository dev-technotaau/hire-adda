/**
 * JobPosting markup (lib/json-ld.ts): our job types in schema.org's words
 * (Google rejects CONTRACT), no employment type when it isn't known, and
 * directApply/identifier for a job from another source.
 */
import {
  credentialCategoryFor,
  employerAggregateRatingSchema,
  employmentTypeFor,
  jobPostingSchema,
} from '../json-ld';

describe('employmentTypeFor', () => {
  it.each([
    ['FULL_TIME', 'FULL_TIME'],
    ['PART_TIME', 'PART_TIME'],
    ['CONTRACT', 'CONTRACTOR'],
    ['INTERNSHIP', 'INTERN'],
    ['FREELANCE', 'TEMPORARY'],
  ])('%s → %s', (type, expected) => {
    expect(employmentTypeFor(type)).toBe(expected);
  });

  it('is undefined for no type or an unknown one', () => {
    expect(employmentTypeFor(null)).toBeUndefined();
    expect(employmentTypeFor('SOMETHING')).toBeUndefined();
  });
});

describe('jobPostingSchema', () => {
  const input = {
    url: '/jobs/accountant-a1b2c3d4',
    title: 'Accountant',
    description: '<p>Books</p>',
    datePosted: '2026-10-20T00:00:00.000Z',
    hiringOrganization: { name: 'Acme', sameAs: ['https://acme.example'] },
    jobLocation: { addressLocality: 'Pune', addressRegion: 'Maharashtra', addressCountry: 'IN' },
  };

  it('leaves the employment type out when it isn’t known', () => {
    expect(jobPostingSchema(input)).not.toHaveProperty('employmentType');
    expect(jobPostingSchema({ ...input, employmentType: 'FULL_TIME' })).toHaveProperty(
      'employmentType',
      'FULL_TIME',
    );
  });

  it('carries directApply, the identifier and the region', () => {
    const schema = jobPostingSchema({
      ...input,
      directApply: false,
      identifier: { name: 'Acme', value: 'ACME-1042' },
    }) as Record<string, unknown>;
    expect(schema.directApply).toBe(false);
    expect(schema.identifier).toMatchObject({ name: 'Acme', value: 'ACME-1042' });
    expect(JSON.stringify(schema.jobLocation)).toContain('Maharashtra');
    expect(JSON.stringify(schema.hiringOrganization)).toContain('https://acme.example');
  });

  it('states experience and education the way Google reads them', () => {
    const schema = jobPostingSchema({
      ...input,
      experienceRequirements: { monthsOfExperience: 24 },
      educationRequirements: { credentialCategory: 'bachelor degree' },
    }) as Record<string, unknown>;
    expect(schema.experienceRequirements).toEqual({
      '@type': 'OccupationalExperienceRequirements',
      monthsOfExperience: 24,
    });
    expect(schema.educationRequirements).toEqual({
      '@type': 'EducationalOccupationalCredential',
      credentialCategory: 'bachelor degree',
    });
    // None needed is said, not left out.
    expect(
      jobPostingSchema({ ...input, experienceRequirements: { monthsOfExperience: 0 } }),
    ).toHaveProperty('experienceRequirements.monthsOfExperience', 0);
  });

  it('gives a salary range, or one figure as a single value', () => {
    const range = jobPostingSchema({
      ...input,
      baseSalary: { currency: 'INR', min: 300000, max: 500000 },
    }) as Record<string, unknown>;
    expect(range.baseSalary).toMatchObject({
      currency: 'INR',
      value: { minValue: 300000, maxValue: 500000, unitText: 'YEAR' },
    });
    const single = jobPostingSchema({
      ...input,
      baseSalary: { currency: 'INR', min: 25000, unitText: 'MONTH' },
    }) as Record<string, unknown>;
    expect(single.baseSalary).toMatchObject({ value: { value: 25000, unitText: 'MONTH' } });
    expect(jobPostingSchema({ ...input, baseSalary: { currency: 'INR' } })).not.toHaveProperty(
      'baseSalary',
    );
  });

  it('lists one place per city, a state alone when that is all it knows', () => {
    const schema = jobPostingSchema({
      ...input,
      jobLocation: [
        { addressLocality: 'Mumbai', addressRegion: 'Maharashtra', addressCountry: 'IN' },
        { addressLocality: 'Pune', addressRegion: 'Maharashtra', addressCountry: 'IN' },
      ],
    }) as { jobLocation: Array<{ address: Record<string, unknown> }> };
    expect(schema.jobLocation.map((p) => p.address.addressLocality)).toEqual(['Mumbai', 'Pune']);
    const state = jobPostingSchema({
      ...input,
      jobLocation: { addressRegion: 'Maharashtra', addressCountry: 'IN' },
    }) as { jobLocation: Array<{ address: Record<string, unknown> }> };
    expect(JSON.parse(JSON.stringify(state.jobLocation[0].address))).toEqual({
      '@type': 'PostalAddress',
      addressRegion: 'Maharashtra',
      addressCountry: 'IN',
    });
  });

  it('carries skills, industry and the number of openings', () => {
    const schema = jobPostingSchema({
      ...input,
      skills: ['Tally', 'GST'],
      industry: 'Accounting',
      totalJobOpenings: 3,
    }) as Record<string, unknown>;
    expect(schema.skills).toBe('Tally, GST');
    expect(schema.industry).toBe('Accounting');
    expect(schema.totalJobOpenings).toBe(3);
    expect(jobPostingSchema({ ...input, skills: [] })).not.toHaveProperty('skills');
  });
});

describe('credentialCategoryFor', () => {
  it.each([
    ['TENTH', 'high school'],
    ['TWELFTH', 'high school'],
    ['DIPLOMA', 'associate degree'],
    ['BACHELORS', 'bachelor degree'],
    ['MASTERS', 'postgraduate degree'],
    ['PHD', 'postgraduate degree'],
  ])('%s → %s', (level, expected) => {
    expect(credentialCategoryFor(level)).toBe(expected);
  });

  it('is undefined when the job names no level', () => {
    expect(credentialCategoryFor(null)).toBeUndefined();
  });
});

describe('employerAggregateRatingSchema', () => {
  it('rates the company page’s Organization, the type Google shows beside jobs', () => {
    const schema = employerAggregateRatingSchema({
      employerName: 'Acme',
      companyUrl: '/companies/acme',
      website: 'https://acme.example',
      ratingValue: 4.26,
      ratingCount: 12,
    });
    expect(schema).toMatchObject({
      '@type': 'EmployerAggregateRating',
      itemReviewed: { '@type': 'Organization', name: 'Acme', sameAs: 'https://acme.example' },
      ratingValue: 4.3,
      ratingCount: 12,
      bestRating: 5,
      worstRating: 1,
    });
    expect((schema.itemReviewed as Record<string, string>)['@id']).toMatch(
      /\/companies\/acme#organization$/,
    );
  });
});
