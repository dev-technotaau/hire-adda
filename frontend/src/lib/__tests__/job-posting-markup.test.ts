/**
 * A public job page's JobPosting input (lib/job-posting-markup.ts): which pages
 * carry one, and what each field says for a job posted here and for one from
 * another source.
 */
import { jobPostingInputFor } from '../job-posting-markup';
import type { PublicJobDetailResult } from '@/services/public-jobs.service';
import type { ExternalJobInfo } from '@/types/job';

type Job = PublicJobDetailResult['job'];

const native = (over: Partial<Job> = {}): Job => ({
  id: 'job-1',
  slug: 'accountant-pune-a1b2c3d4',
  title: 'Accountant',
  description: '<p>Keep the books.</p>',
  location: 'Pune, Maharashtra',
  experienceMin: 2,
  experienceMax: 5,
  createdAt: '2026-11-01T00:00:00.000Z',
  type: 'FULL_TIME',
  workMode: 'ON_SITE',
  applyMethod: 'IN_PLATFORM',
  places: [{ city: 'Pune', state: 'Maharashtra' }],
  company: { companyName: 'Acme', slug: 'acme', website: 'https://acme.example' },
  ...over,
});

const external = (over: Partial<ExternalJobInfo> = {}): ExternalJobInfo => ({
  attribution: null,
  sourceKey: 'greenhouse',
  applyPath: '/go/job/job-1',
  softHidden: false,
  seoMode: 'INDEX_MARKUP',
  canonicalUrl: null,
  postedAt: '2026-10-30T00:00:00.000Z',
  experienceKnown: true,
  jobTypeKnown: true,
  unclaimedCompany: false,
  identifier: 'GH-77',
  validThrough: '2026-12-30T00:00:00.000Z',
  ...over,
});

const url = '/jobs/accountant-pune-a1b2c3d4';

describe('which job pages carry JobPosting', () => {
  it('every job posted here with an employer it can name', () => {
    expect(jobPostingInputFor(native(), url)).not.toBeNull();
    expect(jobPostingInputFor(native({ company: undefined }), url)).toBeNull();
  });

  it('a job from another source only when its page shows the whole posting', () => {
    expect(jobPostingInputFor(native({ external: external() }), url)).not.toBeNull();
    expect(
      jobPostingInputFor(native({ external: external({ seoMode: 'INDEX_NO_MARKUP' }) }), url),
    ).toBeNull();
    expect(
      jobPostingInputFor(native({ external: external({ softHidden: true }) }), url),
    ).toBeNull();
  });
});

describe('a job posted here', () => {
  it('is applied to here, under its own id', () => {
    const input = jobPostingInputFor(native(), url)!;
    expect(input.directApply).toBe(true);
    expect(input.identifier).toEqual({ name: 'Acme', value: 'job-1' });
    expect(jobPostingInputFor(native({ applyMethod: 'EXTERNAL_URL' }), url)!.directApply).toBe(
      false,
    );
  });

  it('asks for its experience in months, and its education in Google’s words', () => {
    const input = jobPostingInputFor(native({ educationRequired: 'BACHELORS' }), url)!;
    expect(input.experienceRequirements).toEqual({ monthsOfExperience: 24 });
    expect(input.educationRequirements).toEqual({ credentialCategory: 'bachelor degree' });
  });

  it('says no experience only when the job says so', () => {
    const fresher = native({ experienceMin: 0, experienceMax: 1 });
    expect(jobPostingInputFor(fresher, url)!.experienceRequirements).toEqual({
      monthsOfExperience: 0,
    });
    // 0 with nothing else is what a form left blank stores.
    const blank = native({ experienceMin: 0, experienceMax: null, experienceLevel: null });
    expect(jobPostingInputFor(blank, url)!.experienceRequirements).toBeUndefined();
  });

  it('carries skills, industry and its number of openings', () => {
    const input = jobPostingInputFor(
      native({ skillsRequired: ['Tally', 'GST'], industry: 'Accounting', numberOfOpenings: 1 }),
      url,
    )!;
    expect(input.skills).toEqual(['Tally', 'GST']);
    expect(input.industry).toBe('Accounting');
    expect(input.totalJobOpenings).toBe(1);
  });

  it('gives one figure as the salary when only one is set, and none when it is hidden', () => {
    const input = jobPostingInputFor(
      native({ salaryMin: '25000.00', salaryType: 'MONTHLY' }),
      url,
    )!;
    expect(input.baseSalary).toEqual({
      currency: 'INR',
      min: 25000,
      max: undefined,
      unitText: 'MONTH',
    });
    expect(
      jobPostingInputFor(native({ salaryMin: '25000', salaryNotDisclosed: true }), url)!.baseSalary,
    ).toBeUndefined();
  });

  // An imported job carried currency "&AM" (7 Dec 2026): invalid markup, so no salary
  it('leaves out a salary whose currency is not a real code', () => {
    expect(
      jobPostingInputFor(native({ salaryMin: '25000', currency: '&AM' }), url)!.baseSalary,
    ).toBeUndefined();
    expect(
      jobPostingInputFor(native({ salaryMin: '25000', currency: 'usd' }), url)!.baseSalary
        ?.currency,
    ).toBe('USD');
  });
});

describe('where the job is', () => {
  it('lists one place per city it names', () => {
    const input = jobPostingInputFor(
      native({
        places: [
          { city: 'Mumbai', state: 'Maharashtra' },
          { city: 'Pune', state: 'Maharashtra' },
        ],
      }),
      url,
    )!;
    expect(input.jobLocation).toEqual([
      { addressLocality: 'Mumbai', addressRegion: 'Maharashtra', addressCountry: 'IN' },
      { addressLocality: 'Pune', addressRegion: 'Maharashtra', addressCountry: 'IN' },
    ]);
  });

  it('makes up no place for a remote job', () => {
    const input = jobPostingInputFor(
      native({ location: 'Remote (India)', workMode: 'REMOTE', places: [] }),
      url,
    )!;
    expect(input.jobLocation).toBeUndefined();
    expect(input.jobLocationType).toBe('TELECOMMUTE');
    expect(input.applicantLocationRequirements).toEqual([{ name: 'India' }]);
  });

  it('never calls "India" a town', () => {
    const input = jobPostingInputFor(native({ location: 'India', places: [] }), url)!;
    expect(input.jobLocation).toEqual([{ addressCountry: 'IN' }]);
  });

  it('keeps the job’s own words when the API sends no places', () => {
    const input = jobPostingInputFor(native({ places: undefined, region: 'Maharashtra' }), url)!;
    expect(input.jobLocation).toEqual([
      { addressLocality: 'Pune, Maharashtra', addressRegion: 'Maharashtra', addressCountry: 'IN' },
    ]);
  });
});

describe('a job from another source with markup', () => {
  it('is applied to at the source, under the source’s id', () => {
    const input = jobPostingInputFor(native({ external: external() }), url)!;
    expect(input.directApply).toBe(false);
    expect(input.identifier).toEqual({ name: 'Acme', value: 'GH-77' });
    expect(input.validThrough).toBe('2026-12-30T00:00:00.000Z');
  });

  it('leaves out what its source didn’t say', () => {
    const input = jobPostingInputFor(
      native({
        external: external({ experienceKnown: false, jobTypeKnown: false }),
        numberOfOpenings: 1,
      }),
      url,
    )!;
    expect(input.experienceRequirements).toBeUndefined();
    expect(input.employmentType).toBeUndefined();
    // A source's job says 1 when it says nothing.
    expect(input.totalJobOpenings).toBeUndefined();
  });
});

describe('what the job offers (28 Nov 2026)', () => {
  it('names the job’s own items and its company’s it shows', () => {
    const input = jobPostingInputFor(
      native({
        benefitItems: [{ key: 'health_insurance', note: '₹5 lakh cover' }, { key: 'pf' }],
        companyBenefitItems: [{ key: 'pf' }, { key: 'free_meals' }],
      }),
      url,
    );
    expect(input?.jobBenefits).toBe('Health insurance, Provident Fund (PF), Free meals');
  });

  it('reads an older job’s perks and switches', () => {
    const input = jobPostingInputFor(
      native({ benefitItems: null, jobPerks: ['Cab Facility'], accommodationProvided: true }),
      url,
    );
    expect(input?.jobBenefits).toBe('Cab pick-up and drop, Accommodation provided');
  });

  it('none for a job from another source, or a job with nothing listed', () => {
    expect(
      jobPostingInputFor(native({ external: external(), benefitItems: [{ key: 'pf' }] }), url)
        ?.jobBenefits,
    ).toBeUndefined();
    expect(jobPostingInputFor(native(), url)?.jobBenefits).toBeUndefined();
  });
});
