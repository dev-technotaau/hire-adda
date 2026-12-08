/**
 * How the site's counts are read and printed (lib/public-count-text.ts): a
 * count that can't be read is a dash, never 0, and "+" never overstates.
 */
import {
  PUBLIC_COUNT_FIELDS,
  UNKNOWN_COUNT,
  publicCountText,
  readPublicCounts,
} from '../public-count-text';

describe('readPublicCounts', () => {
  it('reads the four counts as whole numbers', () => {
    expect(
      readPublicCounts({
        activeJobs: 12600,
        companies: 850.9,
        cities: 0,
        roles: 41,
        candidates: 7,
        applications: 9,
      }),
    ).toEqual({ activeJobs: 12600, companies: 850, cities: 0, roles: 41 });
  });

  it('leaves out a count that is missing or not a number, never making it 0', () => {
    expect(
      readPublicCounts({ activeJobs: '12600', companies: null, cities: Number.NaN, roles: 5 }),
    ).toEqual({ roles: 5 });
    expect(readPublicCounts({ activeJobs: -1, companies: Infinity, cities: 3 })).toEqual({
      cities: 3,
    });
  });

  it('is null when nothing can be read', () => {
    expect(readPublicCounts(undefined)).toBeNull();
    expect(readPublicCounts(null)).toBeNull();
    expect(readPublicCounts('stats')).toBeNull();
    expect(readPublicCounts({})).toBeNull();
    expect(readPublicCounts({ candidates: 4 })).toBeNull();
  });

  it('knows the four counts the pages print', () => {
    expect([...PUBLIC_COUNT_FIELDS]).toEqual(['activeJobs', 'companies', 'cities', 'roles']);
  });
});

describe('publicCountText', () => {
  it.each([
    [0, '0'],
    [1, '1+'],
    [999, '999+'],
    [1000, '1k+'],
    [1099, '1k+'],
    [1100, '1.1k+'],
    // Rounded down: "+" says "at least"
    [1960, '1.9k+'],
    [9999, '9.9k+'],
    [10_000, '10k+'],
    [12_600, '12k+'],
    [123_456, '123k+'],
    [850.7, '850+'],
  ])('prints %p as %p', (n, text) => {
    expect(publicCountText(n)).toBe(text);
  });

  it.each([undefined, null, Number.NaN, -1, Infinity])('prints %p as a dash', (n) => {
    expect(publicCountText(n)).toBe(UNKNOWN_COUNT);
  });
});
