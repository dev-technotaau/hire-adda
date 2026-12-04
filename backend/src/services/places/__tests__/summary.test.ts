import { placeById } from '../model';
import { resolvePlaceRequest } from '../resolve';
import { narrowerPlaces, placeSummaryOf } from '../summary';

/**
 * The results' place line and chips (services/places/summary): the places
 * inside the one searched ("Narrow to: Mumbai 80 · Pune 50"), read from the
 * same search's Location counts.
 */

const FACETS = {
  topPlaces: [
    { key: 'in.maharashtra.pune', count: 50 },
    { key: 'in.maharashtra.mumbai', count: 80 },
    { key: 'in.karnataka.bengaluru', count: 100 },
    { key: 'in.haryana.gurugram', count: 40 },
    { key: 'in.delhi.delhi', count: 0 },
  ],
  topPlaceStates: [
    { key: 'in.maharashtra', count: 130 },
    { key: 'in.karnataka', count: 100 },
    { key: 'in.haryana', count: 40 },
  ],
};

const narrow = (location: string) =>
  narrowerPlaces(resolvePlaceRequest({ location }), FACETS)?.map((n) => [n.name, n.count]);

describe('narrowerPlaces', () => {
  it("offers a state's cities with the most results first", () => {
    expect(narrow('Maharashtra')).toEqual([
      ['Mumbai', 80],
      ['Pune', 50],
    ]);
  });

  it("offers India's states", () => {
    expect(narrow('India')).toEqual([
      ['Maharashtra', 130],
      ['Karnataka', 100],
      ['Haryana', 40],
    ]);
  });

  it("offers a district's and a region's cities, never one with nothing", () => {
    expect(narrow('Pune District')).toEqual([['Pune', 50]]);
    // Delhi has no results here: Gurugram alone
    expect(narrow('Delhi NCR')).toEqual([['Gurugram', 40]]);
  });

  it('offers nothing for a city, several places or no counts', () => {
    expect(narrow('Pune')).toBeUndefined();
    expect(narrow('Pune|Mumbai')).toBeUndefined();
    expect(narrowerPlaces(resolvePlaceRequest({ location: 'Maharashtra' }), undefined)).toBe(
      undefined
    );
  });

  it('gives each narrower place its id, label and level', () => {
    const [first] = narrowerPlaces(resolvePlaceRequest({ location: 'Maharashtra' }), FACETS) ?? [];
    expect(first).toEqual({
      id: 'in.maharashtra.mumbai',
      name: 'Mumbai',
      label: 'Mumbai, Maharashtra',
      level: 'city',
      count: 80,
    });
  });
});

describe('the regions', () => {
  it('say which cities they are', () => {
    expect(placeById('in.region.delhi-ncr')?.kind).toBe(
      'Delhi, Gurugram, Noida, Ghaziabad, Faridabad'
    );
    expect(placeById('in.region.chandigarh-tricity')?.kind).toBe('Chandigarh, Mohali, Panchkula');
    const [ncr] = placeSummaryOf(resolvePlaceRequest({ location: 'NCR' })).resolved;
    expect(ncr.kind).toContain('Gurugram');
  });
});
