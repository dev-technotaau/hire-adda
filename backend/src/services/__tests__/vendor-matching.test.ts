import {
  coversAllIndia,
  normaliseValue,
  placeWeight,
  relevanceOf,
  sameOrWithin,
} from '../vendor-matching';

/**
 * Auto-match sends a requirement only to vendors that share something with
 * it (4 Nov 2026: a uniform "priority" +5 used to pass every listed vendor).
 */
describe('vendor matching', () => {
  const vendor = {
    services: ['Permanent staffing', 'IT recruitment'],
    locations: ['Bangalore', 'Pune'],
    industries: ['Information Technology'],
  };

  it('compares free text loosely: case, punctuation, whole words', () => {
    expect(normaliseValue('  IT-Recruitment, (Contract) ')).toBe('it recruitment contract');
    expect(sameOrWithin('Permanent staffing', 'permanent STAFFING')).toBe(true);
    expect(sameOrWithin('Permanent staffing', 'Staffing')).toBe(true);
    expect(sameOrWithin('Staffing', 'Permanent staffing')).toBe(true);
    // Whole words only: "IT" is not inside "Recruitment"
    expect(sameOrWithin('Recruitment', 'IT')).toBe(false);
    expect(sameOrWithin('C++ developers', 'C#')).toBe(false);
    expect(sameOrWithin('', 'Staffing')).toBe(false);
  });

  it('knows the same Indian city by another name, and a city inside a state', () => {
    expect(placeWeight('Bangalore', 'Bengaluru')).toBe(2);
    expect(placeWeight('Mumbai', 'Mumbai, Maharashtra')).toBe(2);
    expect(placeWeight('Maharashtra', 'Pune')).toBe(1);
    expect(placeWeight('Chennai', 'Pune')).toBe(0);
    expect(placeWeight('Dubai', 'Pune')).toBe(0);
  });

  it('lets an all-India vendor match any place, at a lower weight', () => {
    expect(coversAllIndia('Pan-India')).toBe(true);
    expect(coversAllIndia('All India')).toBe(true);
    expect(coversAllIndia('Mumbai')).toBe(false);
    expect(placeWeight('PAN India', 'Kochi')).toBe(1);
  });

  it('scores services 3, places 2, industries 1, and says what matched', () => {
    const fit = relevanceOf(vendor, {
      services: ['staffing'],
      locations: ['Bengaluru', 'Delhi'],
      industries: ['information technology'],
    });
    expect(fit.score).toBe(3 + 2 + 1);
    expect(fit.matched).toEqual({
      services: ['staffing'],
      locations: ['Bengaluru'],
      industries: ['information technology'],
    });
  });

  it('gives a vendor with nothing in common no score, so it is never matched', () => {
    const fit = relevanceOf(vendor, {
      services: ['Executive search'],
      locations: ['Kolkata'],
      industries: ['Healthcare'],
    });
    expect(fit.score).toBe(0);
    expect(fit.matched).toEqual({ services: [], locations: [], industries: [] });
  });

  it('counts each requested value once, however many of the vendor values match it', () => {
    const fit = relevanceOf(
      { services: ['Staffing', 'IT staffing', 'Contract staffing'], locations: [], industries: [] },
      { services: ['Staffing', 'staffing '] }
    );
    expect(fit.score).toBe(3);
  });
});
