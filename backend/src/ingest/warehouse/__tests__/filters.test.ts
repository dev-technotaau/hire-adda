import { warehouseFilterSchema, warehouseWhere } from '../filters';

/**
 * The external jobs' records filter (Super Admin → External Jobs → Records):
 * its City box reads places as the place search does (services/places).
 */

const where = (input: Record<string, unknown>) =>
  warehouseWhere(warehouseFilterSchema.parse(input)) as { city?: { in: string[]; mode: string } };

describe('the records City filter', () => {
  it('finds a city by any of its spellings', () => {
    const { city } = where({ city: 'Bangalore' });
    expect(city?.in).toEqual(expect.arrayContaining(['Bangalore', 'Bengaluru']));
    expect(city?.mode).toBe('insensitive');
  });

  it("finds a district's or a state's towns", () => {
    expect(where({ city: 'Pune District' }).city?.in).toEqual(
      expect.arrayContaining(['Pune', 'Baramati'])
    );
    expect(where({ city: 'Maharashtra' }).city?.in).toEqual(
      expect.arrayContaining(['Mumbai', 'Pune', 'Nagpur'])
    );
  });

  it('keeps a name no place answers as typed, and India narrows nothing', () => {
    expect(where({ city: 'Xyzzy' }).city).toEqual({ in: ['Xyzzy'], mode: 'insensitive' });
    expect(where({ city: 'India' }).city).toBeUndefined();
    expect(where({}).city).toBeUndefined();
  });
});
