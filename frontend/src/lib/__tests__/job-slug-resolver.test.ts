import {
  curatedSlugCandidates,
  curatedSlugFromMatch,
  defaultHeroFromSlug,
  displayName,
  parseJobSearchSlug,
  presetFromSlug,
} from '../job-slug-resolver';

const parse = (path: string) => parseJobSearchSlug(path.split('/').filter(Boolean));
const presetOf = (path: string) => presetFromSlug(parse(path));
const headingOf = (path: string) => defaultHeroFromSlug(parse(path)).h1;

describe('a curated page asks for its saved filter', () => {
  it.each([
    ['category/it', 'it-jobs'],
    ['category/data-science', 'data-science-jobs'],
    ['department/customer-support', 'dept-customer-support-jobs'],
    ['qualification/btech', 'btech-jobs'],
    ['qualification/10th-pass', '10th-pass-jobs'],
    ['collection/urgent-hiring', 'urgent-hiring'],
    ['collection/marketing-sales-jobs', 'marketing-sales-jobs'],
    ['work-from-home', 'work-from-home'],
    ['fresher-jobs', 'fresher-jobs'],
    ['mnc-jobs', 'mnc-jobs'],
    ['remote-jobs', 'remote-jobs'],
    ['women-jobs', 'women-jobs'],
    ['night-shift', 'night-shift'],
    // Short addresses of the same pages
    ['fresher', 'fresher-jobs'],
    ['remote', 'remote-jobs'],
    ['women', 'women-jobs'],
    ['mnc', 'mnc-jobs'],
    ['startup', 'startup-jobs'],
  ])('/jobs/%s', (path, slug) => {
    expect(presetOf(path)).toEqual({ curated: slug });
  });

  it('never fills the search box', () => {
    for (const path of ['fresher-jobs', 'data-analyst', 'category/it', 'it-jobs-in-pune']) {
      expect(presetOf(path)).not.toHaveProperty('q');
    }
  });
});

describe('a role page', () => {
  it('goes by role, without the "-jobs" its address may end in', () => {
    expect(presetOf('data-analyst')).toEqual({ role: 'data-analyst' });
    expect(presetOf('hotel-jobs')).toEqual({ role: 'hotel' });
  });

  it('keeps its city', () => {
    expect(presetOf('it-jobs-in-bengaluru')).toEqual({ role: 'it', location: 'Bengaluru' });
    expect(presetOf('hiring-frontend-developer-in-delhi-ncr')).toEqual({
      role: 'frontend-developer',
      location: 'Delhi NCR',
    });
  });

  it('takes an 8-letter city for a city, not a job’s short id', () => {
    expect(presetOf('it-jobs-in-gurugram')).toEqual({ role: 'it', location: 'Gurugram' });
    expect(presetOf('hiring-data-analyst-in-gurugram')).toEqual({
      role: 'data-analyst',
      location: 'Gurugram',
    });
    expect(parse('senior-analyst-a1b2c3d4').kind).toBe('detail');
  });

  it('keeps its years, and makes 0 a fresher’s page', () => {
    expect(presetOf('it-jobs-for-5-years-experience')).toEqual({
      role: 'it',
      experienceMin: '5',
    });
    expect(presetOf('it-jobs-for-0-years-experience')).toEqual({
      role: 'it',
      experienceMin: '0',
      experienceMax: '1',
    });
  });

  it('might be a curated page by another name', () => {
    expect(curatedSlugCandidates(parse('sales-jobs'))).toEqual(['sales-jobs', 'sales']);
    expect(curatedSlugCandidates(parse('it-jobs-in-pune'))).toEqual([]);
  });
});

describe('a city page', () => {
  it('asks for its place, by the name people write', () => {
    expect(presetOf('in/delhi-ncr')).toEqual({ location: 'Delhi NCR' });
    expect(curatedSlugFromMatch(parse('in/delhi-ncr'))).toBe('jobs-in-delhi-ncr');
  });
});

describe('headings', () => {
  it.each([
    ['category/it', 'IT Jobs'],
    ['category/hr', 'HR Jobs'],
    ['category/bpo', 'BPO Jobs'],
    ['department/hr', 'HR Jobs'],
    ['qualification/btech', 'B.Tech Jobs'],
    ['qualification/mba', 'MBA Jobs'],
    ['fresher-jobs-in-pune', 'Fresher Jobs in Pune'],
    ['it-jobs-in-delhi-ncr', 'IT Jobs in Delhi NCR'],
    ['hotel-jobs', 'Hotel Jobs'],
    ['it-jobs-for-5-years-experience', 'IT Jobs for 5+ Years Experience'],
    ['it-jobs-for-0-years-experience', 'IT Jobs for Freshers'],
    // A department's role: never "Dept Finance", never the finance category's title.
    ['dept-finance-jobs-in-pune', 'Finance Department Jobs in Pune'],
    ['dept-finance-jobs-for-0-years-experience', 'Finance Department Jobs for Freshers'],
  ])('/jobs/%s reads "%s"', (path, heading) => {
    expect(headingOf(path)).toBe(heading);
  });

  it('never says jobs twice', () => {
    for (const path of ['hotel-jobs', 'category/it', 'it-jobs-in-pune']) {
      expect(headingOf(path)).not.toMatch(/jobs jobs/i);
    }
  });
});

describe('displayName', () => {
  it('writes words as people do', () => {
    expect(displayName('sales-and-marketing')).toBe('Sales and Marketing');
    expect(displayName('work-from-home')).toBe('Work From Home');
    expect(displayName('IT-services')).toBe('IT Services');
  });
});
