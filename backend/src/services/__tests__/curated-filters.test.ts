import { CURATED_LISTINGS } from '../../data/curated-listings';
import {
  companyPresetFrom,
  curatedPresetProblem,
  isCompanyListing,
  jobSearchFromPreset,
  titleClause,
} from '../curated-filters';

/** The clause's pattern as JavaScript reads it: the syntax used is common to both. */
function titleMatches(words: string, title: string): boolean {
  const clause = titleClause(words) as {
    regexp: { 'title.keyword': { value: string } };
  };
  return new RegExp(`^${clause.regexp['title.keyword'].value}$`, 'i').test(title);
}

describe('every curated listing', () => {
  it('has a unique slug', () => {
    const slugs = CURATED_LISTINGS.map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it.each(CURATED_LISTINGS.map((e) => [e.slug, e] as const))('%s has a readable filter', (_, e) => {
    expect(curatedPresetProblem(e.type, e.filterPreset)).toBeNull();
  });

  it('shows nothing only where it says so', () => {
    for (const e of CURATED_LISTINGS) {
      const read = isCompanyListing(e.type)
        ? companyPresetFrom(e.filterPreset)
        : jobSearchFromPreset(e.filterPreset);
      expect(read === null).toBe(e.filterPreset.noData === true);
    }
  });

  it('never filters by free text', () => {
    for (const e of CURATED_LISTINGS) expect(e.filterPreset).not.toHaveProperty('q');
  });

  it('points its canonical at a page that exists', () => {
    const job = CURATED_LISTINGS.filter((e) => typeof e.filterPreset.canonical === 'string');
    expect(job.length).toBeGreaterThan(0);
    const categories = new Set(
      CURATED_LISTINGS.filter((e) => e.type === 'JOB_CATEGORY').map(
        (e) => `/jobs/category/${e.slug.replace(/-jobs$/, '')}`
      )
    );
    for (const e of job) {
      const path = e.filterPreset.canonical as string;
      if (path === '/jobs/remote-jobs') continue;
      expect(categories.has(path)).toBe(true);
    }
  });
});

describe('titleClause', () => {
  it('matches whole words in any case', () => {
    expect(titleMatches('driver', 'Delivery Driver')).toBe(true);
    expect(titleMatches('driver', 'DRIVER - Pune')).toBe(true);
    expect(titleMatches('driver', 'Drivers')).toBe(true);
    expect(titleMatches('driver', 'Screwdriver Operator')).toBe(false);
    expect(titleMatches('intern', 'Internal Auditor')).toBe(false);
    expect(titleMatches('intern', 'International Sales')).toBe(false);
    expect(titleMatches('intern', 'Finance Intern')).toBe(true);
  });

  it('takes a phrase as one phrase', () => {
    expect(titleMatches('front desk', 'Front Desk Executive')).toBe(true);
    expect(titleMatches('front desk', 'front-desk associate')).toBe(true);
    expect(titleMatches('delivery associate', 'Product Delivery - Associate')).toBe(false);
    expect(titleMatches('r&d', 'R&D Engineer')).toBe(true);
    expect(titleMatches('sales executive', 'Executive, Sales')).toBe(false);
  });

  it('keeps pattern characters out of the pattern', () => {
    const clause = titleClause('.*(a|b)+ {1,99}') as {
      regexp: { 'title.keyword': { value: string; flags: string } };
    };
    expect(clause.regexp['title.keyword'].value).toContain('a[ &/_\\-]b[ &/_\\-]1[ &/_\\-]99s?');
    expect(clause.regexp['title.keyword'].flags).toBe('NONE');
    expect(titleClause('!!!')).toBeNull();
  });

  it('caps what a visitor can make it compile', () => {
    const clause = titleClause(Array.from({ length: 50 }, () => 'x'.repeat(500)).join(' ')) as {
      regexp: { 'title.keyword': { value: string } };
    };
    expect(clause.regexp['title.keyword'].value.length).toBeLessThan(400);
  });
});

describe('jobSearchFromPreset', () => {
  it('turns clause keys into clauses', () => {
    const search = jobSearchFromPreset({ functionalArea: ['SALES', 'MARKETING'] });
    expect(search?.clauses).toEqual([{ terms: { functionalArea: ['SALES', 'MARKETING'] } }]);
  });

  it('keeps what a visitor can change apart from what they cannot', () => {
    const search = jobSearchFromPreset({ workMode: 'REMOTE', isWalkIn: true, isVerified: true });
    expect(search?.params).toEqual({ workMode: 'REMOTE' });
    expect(search?.filters).toEqual({ isWalkIn: true });
    expect(search?.clauses).toEqual([{ term: { companyIsVerified: true } }]);
  });

  it('lets the sidebar replace a page’s company type', () => {
    expect(jobSearchFromPreset({ companyType: 'MNC' })?.params).toEqual({ companyType: 'MNC' });
  });

  it('reads anyOf as any one group', () => {
    const search = jobSearchFromPreset({
      anyOf: [{ experienceLevel: ['FRESHER'] }, { titles: ['trainee'] }],
    });
    const clause = search?.clauses[0] as { bool: { should: unknown[]; minimum_should_match: 1 } };
    expect(clause.bool.should).toHaveLength(2);
    expect(clause.bool.minimum_should_match).toBe(1);
  });

  it('sends titlesNot to must_not', () => {
    const search = jobSearchFromPreset({ titles: ['driver'], titlesNot: ['device driver'] });
    expect(search?.clauses).toHaveLength(1);
    expect(search?.mustNot).toHaveLength(1);
  });

  it('floors a recent window to the hour, so its cache key holds', () => {
    const search = jobSearchFromPreset(
      { postedWithinDays: 7 },
      new Date('2026-11-10T10:37:12.000Z')
    );
    expect(search?.params.postedAfter).toBe('2026-11-03T10:00:00.000Z');
  });

  it.each([
    ['an unknown key', { roleCategory: 'IT' }],
    ['a value no job can hold', { functionalArea: ['ROCKET_SCIENCE'] }],
    ['a value of the wrong kind', { functionalArea: 'SALES' }],
    ['a seed value that was never in the enum', { genderPreference: 'WOMEN_PREFERRED' }],
    ['free text', { q: 'driver' }],
    ['nothing at all', {}],
    ['only a canonical', { canonical: '/jobs/remote-jobs' }],
    ['only an order', { sortBy: 'date' }],
    ['a page with nothing to match yet', { noData: true }],
    ['not an object', 'IT'],
  ])('shows nothing for %s', (_, preset) => {
    expect(jobSearchFromPreset(preset)).toBeNull();
  });
});

describe('companyPresetFrom', () => {
  it('reads its keys, words in lower case', () => {
    expect(
      companyPresetFrom({ industries: ['Banking'], names: ['Bank'], jobAreas: ['BANKING'] })
    ).toEqual({ industries: ['banking'], names: ['bank'], jobAreas: ['BANKING'] });
  });

  it.each([
    ['an unknown key', { sponsored: true }],
    ['a type that is not in the enum', { companyType: 'UNICORN' }],
    ['an area that is not in the enum', { jobAreas: ['ROCKET_SCIENCE'] }],
    ['nothing at all', {}],
    ['a page with nothing to match yet', { noData: true }],
  ])('shows nothing for %s', (_, preset) => {
    expect(companyPresetFrom(preset)).toBeNull();
  });
});

describe('curatedPresetProblem', () => {
  it('says what to use, by the kind of page', () => {
    expect(curatedPresetProblem('JOB_CATEGORY', { roleCategory: 'IT' })).toContain(
      'functionalArea'
    );
    expect(curatedPresetProblem('COMPANY_CATEGORY', { sponsored: true })).toContain('jobAreas');
  });

  it('accepts a page that says it has nothing to match yet', () => {
    expect(curatedPresetProblem('COMPANY_COLLECTION', { noData: true })).toBeNull();
  });
});
