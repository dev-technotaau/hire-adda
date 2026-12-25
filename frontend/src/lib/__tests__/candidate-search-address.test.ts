import { candidateSearchHref } from '@/lib/candidate-search-address';

/** An address's query, as the page reads it */
const query = (address: string) =>
  Object.fromEntries(new URL(address, 'https://hireadda.test').searchParams);

describe('candidateSearchHref', () => {
  it('gives the plain search for a list with no filters', () => {
    expect(candidateSearchHref({})).toBe('/candidate/jobs');
  });

  it('translates the filters the two searches name differently', () => {
    expect(
      query(
        candidateSearchHref({
          q: 'react developer',
          jobType: 'FULL_TIME,CONTRACT',
          experienceMin: '2',
          experienceMax: '5',
          location: 'Pune|Mumbai',
          place: 'p1|p2',
          salaryMin: '600000',
        }),
      ),
    ).toEqual({
      keyword: 'react developer',
      type: 'FULL_TIME,CONTRACT',
      experience: '2-5',
      location: 'Pune|Mumbai',
      place: 'p1|p2',
      salaryMin: '600000',
    });
  });

  it('reads an open-ended experience either way', () => {
    expect(query(candidateSearchHref({ experienceMin: '5' }))).toEqual({ experience: '5+' });
    expect(query(candidateSearchHref({ experienceMax: '1' }))).toEqual({ experience: '0-1' });
  });

  it('turns a landing page’s own filter into words, unless the visitor typed some', () => {
    expect(query(candidateSearchHref({ role: 'data-analyst', location: 'Pune' }))).toEqual({
      keyword: 'Data Analyst',
      location: 'Pune',
    });
    expect(query(candidateSearchHref({ role: 'logistics', company: 'meesho' })).keyword).toBe(
      'Logistics Meesho',
    );
    expect(query(candidateSearchHref({ curated: 'dept-finance-jobs' })).keyword).toBe('Finance');
    expect(query(candidateSearchHref({ role: 'data-analyst', q: 'sql' })).keyword).toBe('sql');
  });

  it('uses the filter where a curated list has one', () => {
    expect(query(candidateSearchHref({ curated: 'remote-jobs' }))).toEqual({ workMode: 'REMOTE' });
    expect(query(candidateSearchHref({ curated: 'fresher-jobs' }))).toEqual({
      fresherFriendly: 'true',
    });
  });

  it('leaves behind a date, an unknown filter and a sort the search doesn’t take', () => {
    expect(
      candidateSearchHref({ postedAfter: '2026-12-01T00:00:00Z', somethingNew: '1', sortBy: 'x' }),
    ).toBe('/candidate/jobs');
    expect(candidateSearchHref({ sortBy: 'distance' })).toBe('/candidate/jobs');
    expect(
      query(candidateSearchHref({ sortBy: 'distance', latitude: '18.5', longitude: '73.8' })),
    ).toEqual({ latitude: '18.5', longitude: '73.8', sortBy: 'distance' });
  });
});
