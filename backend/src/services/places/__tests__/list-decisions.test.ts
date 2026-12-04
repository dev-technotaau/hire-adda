/**
 * What staff decided in the Places suggestion list, as the place search reads
 * it (services/places/list-decisions): a merged spelling finds the place of
 * the entry it was merged into; a rejected place isn't suggested. Read, never
 * written, and at most once in ten minutes.
 */

const mockFindMany = jest.fn();
jest.mock('../../../config/prisma', () => ({
  prisma: { suggestionEntry: { findMany: (...args: unknown[]) => mockFindMany(...args) } },
}));
// The places index unreachable: suggestions come from the model in memory
jest.mock('../../../config/elasticsearch', () => ({
  searchAs: () => ({ search: () => Promise.reject(new Error('search is down')) }),
}));
jest.mock('../../search-index-lifecycle', () => ({ bulkWrite: jest.fn() }));

import {
  heldPlaceListDecisions,
  placeListDecisions,
  placeListKey,
  rememberPlaceListDecisions,
} from '../list-decisions';
import { suggestPlaces } from '../place-index';
import { resolvePlaceText } from '../resolve';

const NONE = { rejected: new Set<string>(), merged: new Map<string, string>() };

describe('placeListDecisions', () => {
  it('reads rejected and merged entries once, then holds them', async () => {
    expect(heldPlaceListDecisions().rejected.size).toBe(0);
    mockFindMany.mockResolvedValueOnce([
      { key: 'atlantis', status: 'REJECTED', mergedInto: null },
      { key: 'banglore', status: 'MERGED', mergedInto: { text: 'Bengaluru', status: 'APPROVED' } },
      // Merged into an entry since rejected: no other name for anything
      { key: 'bombay city', status: 'MERGED', mergedInto: { text: 'Mumbia', status: 'REJECTED' } },
    ]);
    const decisions = await placeListDecisions();
    expect([...decisions.rejected]).toEqual(['atlantis']);
    expect([...decisions.merged]).toEqual([['banglore', 'Bengaluru']]);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { category: 'location', status: { in: ['REJECTED', 'MERGED'] } },
      })
    );
    // Held: no second read within ten minutes
    await placeListDecisions();
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    expect(heldPlaceListDecisions()).toBe(decisions);
  });
});

describe('a spelling merged in the Places list', () => {
  afterEach(() => rememberPlaceListDecisions(NONE));

  it('finds the place of the entry it was merged into', () => {
    rememberPlaceListDecisions(NONE);
    expect(resolvePlaceText('Silicon Valley of India').places).toEqual([]);
    rememberPlaceListDecisions({
      rejected: new Set(),
      merged: new Map([[placeListKey('Silicon Valley of India'), 'Bengaluru, Karnataka']]),
    });
    expect(resolvePlaceText('Silicon Valley of India').places.map((p) => p.id)).toEqual([
      'in.karnataka.bengaluru',
    ]);
    // A place's own name never goes through the list
    expect(resolvePlaceText('Pune').places.map((p) => p.id)).toEqual(['in.maharashtra.pune']);
  });

  it('never follows a merge into text no place answers', () => {
    rememberPlaceListDecisions({
      rejected: new Set(),
      merged: new Map([[placeListKey('Old Town Name'), 'Nowhere Land']]),
    });
    expect(resolvePlaceText('Old Town Name').places).toEqual([]);
  });
});

describe('suggestions while the places index is unreachable', () => {
  it('still offer a place for an old name or a whole written form', async () => {
    rememberPlaceListDecisions(NONE);
    expect((await suggestPlaces('Poona')).map((s) => s.id)).toContain('in.maharashtra.pune');
    expect((await suggestPlaces('Pune, Maharashtra')).map((s) => s.id)).toContain(
      'in.maharashtra.pune'
    );
    expect((await suggestPlaces('Noida UP')).map((s) => s.id)).toContain('in.uttar-pradesh.noida');
  });
});

describe('a place rejected in the Places list', () => {
  afterEach(() => rememberPlaceListDecisions(NONE));

  it("isn't suggested by the location boxes", async () => {
    rememberPlaceListDecisions(NONE);
    const before = (await suggestPlaces('Pune')).map((s) => s.id);
    expect(before).toContain('in.maharashtra.pune');

    rememberPlaceListDecisions({
      rejected: new Set([placeListKey('Pune, Maharashtra')]),
      merged: new Map(),
    });
    const after = (await suggestPlaces('Pune')).map((s) => s.id);
    expect(after).not.toContain('in.maharashtra.pune');
    // Its district is another entry
    expect(after).toContain('in.maharashtra.pune-district');
  });
});
