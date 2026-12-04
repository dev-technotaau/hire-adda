import { queryToReplace } from '../query-sync';

/** A listing's own parameters, as the job and company shells have them */
const OWN = new Set(['q', 'location', 'experienceMin', 'experienceMax', 'postedAfter', 'page']);
const own = (key: string) => OWN.has(key);
const params = (query: string) => new URLSearchParams(query);

describe('queryToReplace', () => {
  it('leaves the address alone when it has the same filters in another order (Back)', () => {
    // Sentry, 1 Dec 2026: the history entry's order, then the order the shell rebuilt them in
    const rebuilt = params(
      'location=Remote+(India)&experienceMin=0&experienceMax=1&postedAfter=2026-11-28T06:46:34.040Z',
    );
    const address = params(
      'location=Remote+(India)&postedAfter=2026-11-28T06:46:34.040Z&experienceMin=0&experienceMax=1',
    );
    expect(queryToReplace(rebuilt, address, own)).toBeNull();
  });

  it('leaves tracking parameters alone when the filters already match', () => {
    expect(queryToReplace(params(''), params('utm_source=google&gclid=abc'), own)).toBeNull();
    expect(
      queryToReplace(params('location=Noida'), params('fbclid=x&location=Noida'), own),
    ).toBeNull();
  });

  it('writes changed filters, keeping what is not the page’s', () => {
    expect(
      queryToReplace(
        params('location=Pune&page=2'),
        params('utm_source=google&location=Noida'),
        own,
      ),
    ).toBe('location=Pune&page=2&utm_source=google');
  });

  it('clears filters that went, keeping the rest', () => {
    expect(queryToReplace(params(''), params('location=Noida&utm_medium=cpc'), own)).toBe(
      'utm_medium=cpc',
    );
    expect(queryToReplace(params(''), params('location=Noida'), own)).toBe('');
  });

  it('tells keys with several values apart by their values, in any order', () => {
    const all = () => true;
    expect(
      queryToReplace(params('skills=a&skills=b'), params('skills=b&skills=a'), all),
    ).toBeNull();
    expect(queryToReplace(params('skills=a&skills=c'), params('skills=a&skills=b'), all)).toBe(
      'skills=a&skills=c',
    );
  });

  it('takes no address as an empty one', () => {
    expect(queryToReplace(params(''), null, own)).toBeNull();
    expect(queryToReplace(params('location=Noida'), undefined, own)).toBe('location=Noida');
  });

  it('compares every parameter when all are the page’s own (the candidate search)', () => {
    const all = () => true;
    expect(
      queryToReplace(
        params('keyword=sales&location=Pune'),
        params('location=Pune&keyword=sales'),
        all,
      ),
    ).toBeNull();
    // A hero link's ?q= becomes the keyword filter
    expect(queryToReplace(params('keyword=sales'), params('q=sales'), all)).toBe('keyword=sales');
  });
});
