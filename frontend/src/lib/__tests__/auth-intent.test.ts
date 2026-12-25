import { continueAddress } from '@/lib/auth-intent';

/** An address's query, as the page reads it */
const query = (address: string) =>
  Object.fromEntries(new URL(address, 'https://hireadda.test').searchParams);

describe('continueAddress', () => {
  it('adds what to finish to the page', () => {
    expect(continueAddress('/candidate/jobs/j1', 'apply')).toBe('/candidate/jobs/j1?action=apply');
  });

  it('keeps the page’s own query, and replaces an action already in it', () => {
    expect(query(continueAddress('/jobs?q=sales&location=Pune&action=save', 'fetch_more'))).toEqual(
      { q: 'sales', location: 'Pune', action: 'fetch_more' },
    );
  });

  it('names which button it was, and forgets one named before', () => {
    const one = continueAddress('/companies?industry=IT', 'follow', 'acme');
    expect(query(one)).toEqual({ industry: 'IT', action: 'follow', for: 'acme' });
    expect(query(continueAddress(one, 'follow'))).toEqual({ industry: 'IT', action: 'follow' });
  });
});
