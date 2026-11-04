import {
  curatedSlugCandidates,
  curatedSlugFromMatch,
  defaultHeroFromSlug,
  displayName,
  indiaRedirect,
  parseJobSearchSlug,
  placeLevel,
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

describe('places at every level', () => {
  it('reads a state, a district and a city from the place in the address', () => {
    expect(parse('in/maharashtra')).toEqual({ kind: 'state', city: 'maharashtra' });
    expect(parse('in/pune-district')).toEqual({ kind: 'district', city: 'pune-district' });
    expect(parse('in/pune')).toEqual({ kind: 'city', city: 'pune' });
    // Delhi is a city as much as a territory: its page is the city's.
    expect(parse('in/delhi')).toEqual({ kind: 'city', city: 'delhi' });
  });

  it('searches a district or a state by its name, which the API reads', () => {
    expect(presetOf('in/tamil-nadu')).toEqual({ location: 'Tamil Nadu' });
    expect(presetOf('in/bengaluru-rural-district')).toEqual({
      location: 'Bengaluru Rural District',
    });
    expect(presetOf('it-jobs-in-maharashtra')).toEqual({ role: 'it', location: 'Maharashtra' });
  });

  it('never reads a district page as a job', () => {
    expect(parse('sales-jobs-in-thane-district')).toEqual({
      kind: 'role-city',
      role: 'sales',
      city: 'thane-district',
    });
  });

  it.each([
    ['in/maharashtra', 'Jobs in Maharashtra'],
    ['in/pune-district', 'Jobs in Pune District'],
    ['in/ntr-district', 'Jobs in NTR District'],
    ['it-jobs-in-karnataka', 'IT Jobs in Karnataka'],
  ])('/jobs/%s reads "%s"', (path, heading) => {
    expect(headingOf(path)).toBe(heading);
  });
});

describe('experience pages', () => {
  it('reads experience alone, with a place, and with a role and a place', () => {
    expect(parse('jobs-for-5-years-experience')).toEqual({
      kind: 'experience',
      experienceYears: 5,
    });
    expect(parse('jobs-for-5-years-experience-in-pune')).toEqual({
      kind: 'experience',
      experienceYears: 5,
      city: 'pune',
    });
    expect(parse('it-jobs-for-2-years-experience-in-gurugram')).toEqual({
      kind: 'role-experience',
      role: 'it',
      experienceYears: 2,
      city: 'gurugram',
    });
    // A role with "recruitment" in it is still a role by experience.
    expect(parse('hr-recruitment-executive-jobs-for-2-years-experience')).toMatchObject({
      kind: 'role-experience',
      role: 'hr-recruitment-executive',
    });
  });

  it('asks the API for the level and the place', () => {
    expect(presetOf('jobs-for-8-years-experience-in-maharashtra')).toEqual({
      experienceMin: '8',
      location: 'Maharashtra',
    });
    expect(presetOf('it-jobs-for-0-years-experience-in-pune')).toEqual({
      role: 'it',
      experienceMin: '0',
      experienceMax: '1',
      location: 'Pune',
    });
  });

  it.each([
    ['jobs-for-5-years-experience', 'Jobs for 5+ Years Experience'],
    ['jobs-for-5-years-experience-in-pune', 'Jobs for 5+ Years Experience in Pune'],
    ['it-jobs-for-0-years-experience-in-pune', 'IT Jobs for Freshers in Pune'],
  ])('/jobs/%s reads "%s"', (path, heading) => {
    expect(headingOf(path)).toBe(heading);
  });
});

describe('India', () => {
  it('is the page without a place', () => {
    expect(indiaRedirect(parse('in/india'))).toBe('/jobs');
    expect(indiaRedirect(parse('it-jobs-in-india'))).toBe('/jobs/it-jobs');
    expect(indiaRedirect(parse('jobs-for-5-years-experience-in-india'))).toBe(
      '/jobs/jobs-for-5-years-experience',
    );
    expect(indiaRedirect(parse('it-jobs-for-2-years-experience-in-india'))).toBe(
      '/jobs/it-jobs-for-2-years-experience',
    );
    expect(indiaRedirect(parse('it-jobs-in-pune'))).toBeNull();
  });

  it('knows a place by its level', () => {
    expect(placeLevel('karnataka')).toBe('state');
    expect(placeLevel('mysuru-district')).toBe('district');
    expect(placeLevel('mysuru')).toBe('city');
  });
});
