/**
 * Employers added to fingerprint go in batches the database de-duplicates
 * (INSERT … ON CONFLICT DO NOTHING). A create per seed took 10–30 s for a
 * 5,000-row request: two sheets ran past the 30 s request limit on
 * 18 Nov 2026, and the rest of their files was never sent.
 */
const mockSeeds = { createMany: jest.fn() };

jest.mock('../../../config/prisma', () => ({
  __esModule: true,
  prisma: { ingestDiscoverySeed: mockSeeds },
  default: { ingestDiscoverySeed: mockSeeds },
}));

import { addSeeds } from '../boards';

beforeEach(() => {
  mockSeeds.createMany.mockReset();
});

describe('addSeeds', () => {
  it('inserts in batches of 1,000 and counts the known ones as skipped', async () => {
    // Every batch but the last has one domain already known
    mockSeeds.createMany.mockImplementation(async ({ data }: { data: unknown[] }) => ({
      count: data.length === 1000 ? 999 : data.length,
    }));
    const seeds = Array.from({ length: 2500 }, (_, i) => ({
      name: `Employer ${i}`,
      website: `employer${i}.in`,
      scope: 'INDIA' as const,
    }));
    const result = await addSeeds({ seeds }, 'staff-1');
    expect(mockSeeds.createMany).toHaveBeenCalledTimes(3);
    expect(mockSeeds.createMany.mock.calls.map(([args]) => args.data.length)).toEqual([
      1000, 1000, 500,
    ]);
    expect(mockSeeds.createMany.mock.calls[0][0]).toMatchObject({ skipDuplicates: true });
    expect(mockSeeds.createMany.mock.calls[0][0].data[0]).toEqual({
      name: 'Employer 0',
      website: 'https://employer0.in/',
      domain: 'employer0.in',
      scope: 'INDIA',
      origin: 'admin',
      submittedBy: 'staff-1',
    });
    expect(result).toEqual({ added: 2498, skipped: 2, refused: [] });
  });

  it('refuses job boards and sends nothing when nothing is left', async () => {
    const result = await addSeeds(
      { seeds: [{ name: 'Naukri', website: 'https://www.naukri.com', scope: 'INDIA' }] },
      'staff-1'
    );
    expect(result).toEqual({ added: 0, skipped: 0, refused: ['Naukri'] });
    expect(mockSeeds.createMany).not.toHaveBeenCalled();
  });
});
