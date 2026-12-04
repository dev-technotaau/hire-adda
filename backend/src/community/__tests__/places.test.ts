import { askedPlaceName, placeNamesAsked, readPlaces } from '../places';

/**
 * The Community Feed's places (community/places.ts): a place asked for is
 * read as the place search reads it (services/places), and matches every
 * name a post's places can hold within it.
 */

describe('a place asked for in the feed', () => {
  it('is named by the place it is', () => {
    expect(askedPlaceName('Bangalore')).toBe('Bengaluru');
    expect(askedPlaceName('Bengaluru, Karnataka')).toBe('Bengaluru');
    expect(askedPlaceName('work from home')).toBe('Remote');
    expect(askedPlaceName('maharastra')).toBe('Maharashtra');
    expect(askedPlaceName('Pune District')).toBe('Pune District');
    // Several towns of one name, or none: as typed
    expect(askedPlaceName('Aurangabad')).toBe('Aurangabad');
    expect(askedPlaceName('Xyzzy')).toBe('Xyzzy');
  });

  it("matches the names within it: a district's towns, a city's neighbourhoods", () => {
    expect(placeNamesAsked(['Pune District'])).toEqual(
      expect.arrayContaining(['Pune District', 'Pune', 'Baramati'])
    );
    expect(placeNamesAsked(['Pune'])).toEqual(expect.arrayContaining(['Pune', 'Hinjewadi']));
    expect(placeNamesAsked(['Delhi NCR'])).toEqual(
      expect.arrayContaining(['Gurugram', 'Noida', 'Delhi'])
    );
    expect(placeNamesAsked(['Remote'])).toEqual(['Remote']);
  });

  it('narrows nothing for all of India', () => {
    expect(placeNamesAsked(['India'])).toBeNull();
    expect(placeNamesAsked(['Pune', 'Pan India'])).toBeNull();
  });

  it('keeps a name no place answers as typed', () => {
    expect(placeNamesAsked(['Xyzzy'])).toEqual(['Xyzzy']);
  });
});

describe("a post's places", () => {
  it("hold a neighbourhood's city, so the city's filter and count find the post", () => {
    expect(readPlaces('Hinjewadi')).toEqual([
      { name: 'Hinjewadi', state: 'Maharashtra', within: 'Pune' },
    ]);
  });
});
