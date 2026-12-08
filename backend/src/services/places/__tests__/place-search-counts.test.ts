/**
 * The place search's own numbers for the Suggestion lists page (8 Dec 2026):
 * its places come from government data, not the lists, so the page shows
 * them apart, read from the places index by kind.
 */
import type * as PlaceIndex from '../place-index';

const mockSearch = jest.fn();
jest.mock('../../../config/elasticsearch', () => ({
  searchAs: () => ({ search: (body: unknown) => mockSearch(body) }),
}));
jest.mock('../../../config/prisma', () => ({
  prisma: { suggestionEntry: { findMany: jest.fn().mockResolvedValue([]) } },
}));
jest.mock('../../search-index-lifecycle', () => ({ bulkWrite: jest.fn() }));

type Counts = typeof PlaceIndex;

/** A fresh copy of the module: the counts are kept between calls */
const fresh = (): Counts['placeSearchCounts'] => {
  let fn: Counts['placeSearchCounts'] | undefined;
  jest.isolateModules(() => {
    fn = (jest.requireActual('../place-index') as Counts).placeSearchCounts;
  });
  return fn as Counts['placeSearchCounts'];
};

const INDEX_ANSWER = {
  hits: { total: { value: 780377 } },
  aggregations: {
    levels: {
      buckets: [
        { key: 'village', doc_count: 656150 },
        { key: 'area', doc_count: 89781 },
        { key: 'pincode', doc_count: 19586 },
        { key: 'subdistrict', doc_count: 7311 },
        { key: 'city', doc_count: 6538 },
        { key: 'district', doc_count: 789 },
      ],
    },
    towns: { doc_count: 5935 },
  },
};

beforeEach(() => mockSearch.mockReset());

describe('placeSearchCounts', () => {
  it('counts the places by kind, with India’s towns apart from the world’s', async () => {
    mockSearch.mockResolvedValue(INDEX_ANSWER);
    expect(await fresh()()).toEqual({
      total: 780377,
      villages: 656150,
      postOffices: 89781,
      pincodes: 19586,
      subDistricts: 7311,
      towns: 5935,
      others: 780377 - 656150 - 89781 - 19586 - 7311 - 5935,
    });
    const asked = mockSearch.mock.calls[0][0] as { size: number; track_total_hits: boolean };
    expect(asked).toMatchObject({ size: 0, track_total_hits: true });
  });

  it('keeps the counts for a while rather than asking again', async () => {
    mockSearch.mockResolvedValue(INDEX_ANSWER);
    const count = fresh();
    await count();
    await count();
    expect(mockSearch).toHaveBeenCalledTimes(1);
  });

  it('gives nothing when the index can’t be read or is empty', async () => {
    mockSearch.mockRejectedValue(new Error('no index'));
    expect(await fresh()()).toBeNull();
    mockSearch.mockResolvedValue({ hits: { total: { value: 0 } }, aggregations: {} });
    expect(await fresh()()).toBeNull();
  });
});
