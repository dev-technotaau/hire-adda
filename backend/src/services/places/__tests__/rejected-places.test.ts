/**
 * A Places list entry staff rejected hides its place from the location
 * boxes' suggestions, whichever way the entry writes it: the place's label
 * ("Pune, Maharashtra"), its name, or the text a form keeps for it, which for
 * a village or tehsil names its district and state ("Bagha Kusmar, Madhubani
 * District, Bihar": what the Places list holds once someone saves it).
 */

const mockHits: { ids: string[] } = { ids: [] };
// The places index answers with the places the test sets
jest.mock('../../../config/elasticsearch', () => ({
  searchAs: () => ({
    search: () =>
      Promise.resolve({ hits: { hits: mockHits.ids.map((id) => ({ _id: id, _score: 1 })) } }),
  }),
}));
jest.mock('../../../config/prisma', () => ({
  prisma: { suggestionEntry: { findMany: jest.fn().mockResolvedValue([]) } },
}));
jest.mock('../../search-index-lifecycle', () => ({ bulkWrite: jest.fn() }));

import { placeListKey, rememberPlaceListDecisions } from '../list-decisions';
import { placeText, subDistrictsNamed, villagePlace, type Place } from '../model';
import { suggestPlaces } from '../place-index';
import { villagesNamed } from '../villages';

const NONE = { rejected: new Set<string>(), merged: new Map<string, string>() };

const rejecting = (...texts: string[]) =>
  rememberPlaceListDecisions({
    rejected: new Set(texts.map((t) => placeListKey(t))),
    merged: new Map(),
  });

describe('a place rejected in the Places list, as a form keeps it', () => {
  afterEach(() => rememberPlaceListDecisions(NONE));

  it('hides a village whose entry names its district and state', async () => {
    const village = villagePlace(villagesNamed('Bagha Kusmar')[0].code) as Place;
    mockHits.ids = [village.id];

    rememberPlaceListDecisions(NONE);
    const before = await suggestPlaces('Bagha Kusmar');
    expect(before.map((s) => s.id)).toEqual([village.id]);
    expect(before[0].text).toBe('Bagha Kusmar, Madhubani District, Bihar');

    rejecting('Bagha Kusmar, Madhubani District, Bihar');
    expect(await suggestPlaces('Bagha Kusmar')).toEqual([]);
  });

  it('hides a tehsil the same way', async () => {
    const tehsil = subDistrictsNamed('Phulpur').find((p) => p.district === 'Prayagraj') as Place;
    mockHits.ids = [tehsil.id];

    rejecting(placeText(tehsil));
    expect(placeText(tehsil)).toBe('Phulpur Tehsil, Prayagraj District, Uttar Pradesh');
    expect(await suggestPlaces('Phulpur Tehsil')).toEqual([]);
  });

  it('leaves the places other entries name alone', async () => {
    const village = villagePlace(villagesNamed('Bagha Kusmar')[0].code) as Place;
    mockHits.ids = [village.id, 'in.maharashtra.pune'];

    rejecting('Some Other Village, Madhubani District, Bihar');
    expect((await suggestPlaces('Bagha Kusmar')).map((s) => s.id)).toContain(village.id);
  });
});
