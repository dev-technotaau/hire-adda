/**
 * JobPosting markup (lib/json-ld.ts): our job types in schema.org's words
 * (Google rejects CONTRACT), no employment type when it isn't known, and
 * directApply/identifier for a job from another source.
 */
import { employmentTypeFor, jobPostingSchema } from '../json-ld';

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
});
