import { INDIAN_DISTRICTS } from '../../data/indian-districts';
import {
  DISTRICTS,
  districtInText,
  districtKey,
  districtOf,
  placeLevelOf,
  placeNamesWithin,
} from '../geo/india-districts';
import { INDIA_STATES } from '../geo/india-places';
import { landingSlugFor } from '../../lib/slugs';

describe('the district list', () => {
  it('names each district once across India', () => {
    const names = DISTRICTS.map((d) => d.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('files every district under a state the resolver knows', () => {
    for (const state of Object.keys(INDIAN_DISTRICTS)) expect(INDIA_STATES).toContain(state);
  });

  it('gives every district an address that reads back as its name', () => {
    for (const district of DISTRICTS) expect(landingSlugFor(district.name)).not.toBeNull();
  });

  it('puts no town in two districts of one state', () => {
    const seen = new Map<string, string>();
    for (const district of DISTRICTS) {
      for (const town of district.towns) {
        const key = `${town.toLowerCase()}|${district.state}`;
        expect(seen.get(key) ?? district.name).toBe(district.name);
        seen.set(key, district.name);
      }
    }
  });
});

describe('districtOf', () => {
  it.each([
    ['Nelamangala', 'Karnataka', 'Bengaluru Rural'],
    ['Sanand', 'Gujarat', 'Ahmedabad'],
    ['Pallavaram', 'Tamil Nadu', 'Chengalpattu'],
    ['Noida', 'Uttar Pradesh', 'Gautam Buddh Nagar'],
    ['Ambernath', 'Maharashtra', 'Thane'],
    ['Pimpri-Chinchwad', 'Maharashtra', 'Pune'],
    ['Aurangabad', 'Maharashtra', 'Chhatrapati Sambhajinagar'],
  ])('%s, %s is in %s', (town, state, district) => {
    expect(districtOf(town, state)?.name).toBe(district);
  });

  it('places no town the list leaves out, and none in the wrong state', () => {
    expect(districtOf('Mumbai', 'Maharashtra')).toBeNull();
    expect(districtOf('Sanand', 'Maharashtra')).toBeNull();
    expect(districtOf(null, 'Gujarat')).toBeNull();
  });

  it('files a district with its state', () => {
    expect(districtKey(districtOf('Chakan', 'Maharashtra')!)).toBe('Pune, Maharashtra');
  });
});

describe('placeLevelOf', () => {
  it('reads a district, a state and a city', () => {
    expect(districtInText('Bengaluru Rural District')?.name).toBe('Bengaluru Rural');
    expect(placeLevelOf('Pune District')).toMatchObject({ level: 'district' });
    expect(placeLevelOf('Maharashtra')).toEqual({ level: 'state', state: 'Maharashtra' });
    expect(placeLevelOf('Tamil Nadu')).toEqual({ level: 'state', state: 'Tamil Nadu' });
    expect(placeLevelOf('Pune')).toMatchObject({ level: 'city', city: 'Pune' });
  });

  it('reads a name that is a city and a territory as the city', () => {
    expect(placeLevelOf('Delhi')).toMatchObject({ level: 'city', city: 'Delhi' });
  });

  it('knows a district by no other name', () => {
    expect(placeLevelOf('Financial District')).not.toMatchObject({ level: 'district' });
  });
});

describe('placeNamesWithin', () => {
  it("names a state's towns, hub cities and their other spellings", () => {
    const names = placeNamesWithin({ state: 'Karnataka' });
    expect(names).toEqual(expect.arrayContaining(['Bengaluru', 'Bangalore', 'Mysuru']));
    expect(names).not.toContain('Pune');
  });

  it("names a district's towns", () => {
    const names = placeNamesWithin({ district: districtOf('Nelamangala', 'Karnataka')! });
    expect(names).toEqual(expect.arrayContaining(['Nelamangala', 'Hoskote']));
    expect(names).not.toContain('Bengaluru');
  });
});
