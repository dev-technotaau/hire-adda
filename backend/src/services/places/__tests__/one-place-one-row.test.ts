/**
 * One place, one suggestion, and counts that say what they count (8 Dec 2026).
 *
 * "suratgarh" used to bring the town (5 jobs), its two post offices and its
 * tehsil (18 each: the whole district's, since nothing is filed under those),
 * and villages of the name elsewhere (their districts' jobs). Now a town's own
 * post offices and its tehsil of its name come as the town; a tehsil, village,
 * pincode or post office that is suggested says which district it searches;
 * the lists' other names of a town ("Ganganagar", "Hisar Town") are the town;
 * LGD's sub-districts of one name in one district keep the word that tells
 * them apart; and a pincode stays in India Post's own district rather than a
 * namesake town's far away.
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

import { rememberPlaceListDecisions } from '../list-decisions';
import { jobPlaces } from '../locate';
import {
  pincodePlace,
  placeById,
  placeModel,
  subDistrictsNamed,
  townOfSameName,
  villagePlace,
  villagePlaceForIndex,
  type Place,
} from '../model';
import { compactKey } from '../normalize';
import { suggestPlaces } from '../place-index';
import { resolvePlaceRequest, resolvePlaceText } from '../resolve';
import { placeSummaryOf } from '../summary';
import { allVillages, villagesNamed } from '../villages';

const SURATGARH = 'in.rajasthan.suratgarh';
const SRI_GANGANAGAR = 'in.rajasthan.sri-ganganagar';
const SRI_GANGANAGAR_DISTRICT = 'in.rajasthan.sri-ganganagar-district';

const suratgarhTehsil = () =>
  subDistrictsNamed('Suratgarh').find((p) => p.district === 'Sri Ganganagar') as Place;

const ids = async (q: string) => (await suggestPlaces(q)).map((s) => s.id);

beforeEach(() => {
  mockHits.ids = [];
  rememberPlaceListDecisions({ rejected: new Set(), merged: new Map() });
});

describe('a town under the lists other names is one town', () => {
  it('Ganganagar is Sri Ganganagar: one place, its jobs filed together', () => {
    expect(placeById('in.rajasthan.ganganagar')?.id).toBe(SRI_GANGANAGAR);
    expect(resolvePlaceText('Ganganagar').places.map((p) => p.id)).toEqual([SRI_GANGANAGAR]);
    const filed = jobPlaces({ location: 'Ganganagar' }).placeIds;
    expect(filed).toContain(SRI_GANGANAGAR);
    expect(filed).not.toContain('in.rajasthan.ganganagar');
  });

  it('"Hisar Town" and "Patna City" are Hisar and Patna', () => {
    expect(placeById('in.haryana.hisar-town')?.id).toBe('in.haryana.hisar');
    expect(placeById('in.bihar.patna-city')?.id).toBe('in.bihar.patna');
    expect(resolvePlaceText('Hisar Town').places.map((p) => p.id)).toEqual(['in.haryana.hisar']);
  });

  it('a cantonment stays a place of its own (the owner, 8 Dec 2026)', () => {
    expect(placeById('in.haryana.ambala-cantt')).toMatchObject({
      id: 'in.haryana.ambala-cantt',
      name: 'Ambala Cantt',
      district: 'Ambala',
    });
    expect(placeById('in.maharashtra.pune-cantt')?.id).toBe('in.maharashtra.pune-cantt');
    expect(resolvePlaceText('Ambala Cantt').places.map((p) => p.id)).toEqual([
      'in.haryana.ambala-cantt',
    ]);
    // Its jobs are its own, not Ambala's
    const filed = jobPlaces({ location: 'Ambala Cantt, Haryana' }).placeIds;
    expect(filed).toContain('in.haryana.ambala-cantt');
    expect(filed).not.toContain('in.haryana.ambala');
  });

  it("a district's other names are its headquarters, where they share a name", () => {
    expect(placeById('in.bihar.purnea')?.id).toBe('in.bihar.purnia');
    expect(placeById('in.punjab.ropar')?.id).toBe('in.punjab.rupnagar');
  });

  it('a name folded into its town still stands for the village of that name there', () => {
    // LGD's village "Mahesana" (Mehsana district) is the town: no second row
    const village = villagesNamed('Mahesana').find(
      (row) => villagePlace(row.code)?.district === 'Mehsana'
    );
    expect(village).toBeDefined();
    expect(villagePlaceForIndex(village!)).toBeNull();
  });

  it('a town of its own stays itself', () => {
    // Gangapur City (Sawai Madhopur) is not Gangapur (Bhilwara)
    expect(placeById('in.rajasthan.gangapur-city')).toMatchObject({
      id: 'in.rajasthan.gangapur-city',
      district: 'Sawai Madhopur',
    });
    // Kanniyakumari district's Kanyakumari is not its headquarters, Nagercoil
    expect(placeById('in.tamil-nadu.kanyakumari')?.id).toBe('in.tamil-nadu.kanyakumari');
    expect(placeById('in.telangana.medchal')?.id).toBe('in.telangana.medchal');
  });

  it('no town is another of its district with "Town" or "City" after its name', () => {
    const cities = [...placeModel().byId.values()].filter(
      (p) => p.level === 'city' && p.country === 'IN'
    );
    const where = (p: Place) => p.parents.find((id) => id.endsWith('-district')) ?? '';
    const named = new Set(cities.map((p) => `${where(p)}|${compactKey(p.name)}`));
    const twins = cities.filter((p) => {
      const stem = /^(.+?)\s+(?:town|city)$/i.exec(p.name)?.[1];
      return stem && where(p) && named.has(`${where(p)}|${compactKey(stem)}`);
    });
    expect(twins.map((p) => p.label)).toEqual([]);
  });
});

describe('sub-districts', () => {
  it('two of one name in one district keep the word that tells them apart', () => {
    expect(placeById('sub.4031')?.name).toBe('Nagpur Rural Taluka');
    expect(placeById('sub.4032')?.name).toBe('Nagpur Urban Taluka');
    expect(placeById('sub.43')?.name).toBe('Srinagar North Tehsil');
  });

  it('the name namesakes share still names them all, as before they were told apart', () => {
    const both = (text: string) =>
      resolvePlaceText(text)
        .places.map((p) => p.id)
        .sort();
    expect(both('Nagpur Taluka')).toEqual(['sub.4031', 'sub.4032']);
    expect(both('Shankarampet')).toEqual(['sub.4454', 'sub.4467']);
    expect(both('Sambalpur Tehsil')).toEqual(['sub.2799', 'sub.7464']);
    // "Nagpur" alone is still the city
    expect(resolvePlaceText('Nagpur').places.map((p) => p.id)).toEqual(['in.maharashtra.nagpur']);
  });

  it('one LGD lists twice is one place, by either code, villages and all', () => {
    expect(placeById('sub.7592')?.id).toBe('sub.6086');
    const row = [...allVillages()].find((v) => v.sub === 7592);
    if (row) expect(villagePlace(row.code)?.parents[0]).toBe('sub.6086');
  });

  it('no two read the same', () => {
    const seen = new Map<string, string>();
    const alike: string[] = [];
    for (const p of placeModel().byId.values()) {
      if (p.level !== 'subdistrict') continue;
      const reads = `${p.label}|${p.kind}`;
      if (seen.has(reads)) alike.push(`${seen.get(reads)} = ${p.id}: ${p.label}`);
      seen.set(reads, p.id);
    }
    expect(alike).toEqual([]);
  });
});

describe("pincodes, in India Post's district", () => {
  it('a sub office named like a far-off town stays where India Post files it', () => {
    // "Suraj Pur SO", Mau: not Surajpur, Gautam Buddh Nagar
    expect(pincodePlace('276306')?.filterId).toBe('in.uttar-pradesh.mau-district');
    // Alambagh and Aminabad are Lucknow's
    expect(pincodePlace('226005')?.district).toBe('Lucknow');
    expect(pincodePlace('226018')?.district).toBe('Lucknow');
  });

  it("India Post's own slips are put right", () => {
    expect(pincodePlace('334002')).toMatchObject({ state: 'Rajasthan', district: 'Bikaner' });
    expect(pincodePlace('799001')).toMatchObject({ state: 'Tripura', district: 'West Tripura' });
  });
});

describe('the suggestions', () => {
  it('bring a town once: its post offices and its tehsil of its name are the town', async () => {
    mockHits.ids = [
      SURATGARH,
      'pin.335804.suratgarh',
      suratgarhTehsil().id,
      'pin.335804.suratgarh-city',
    ];
    expect(await ids('suratgarh')).toEqual([SURATGARH]);
  });

  it("bring the town for its post office's name alone", async () => {
    mockHits.ids = ['pin.335804.suratgarh-city'];
    expect(await ids('suratgarh city')).toEqual([SURATGARH]);
    expect(townOfSameName(placeById('pin.335804.suratgarh') as Place)?.id).toBe(SURATGARH);
  });

  it('keep a tehsil asked for by its word, saying it searches its district', async () => {
    const tehsil = suratgarhTehsil();
    mockHits.ids = [tehsil.id];
    const counted = await suggestPlaces('suratgarh tehsil', {
      count: async (places) => new Map(places.map((p) => [p.id, 18])),
    });
    expect(counted).toEqual([
      expect.objectContaining({
        id: tehsil.id,
        count: 18,
        searches: expect.objectContaining({
          id: SRI_GANGANAGAR_DISTRICT,
          name: 'Sri Ganganagar District',
        }),
      }),
    ]);
    // On its way to the word, too
    expect(await ids('suratgarh teh')).toEqual([tehsil.id]);
  });

  it("keep a part of a town that isn't the town, saying it searches its district", async () => {
    mockHits.ids = ['pin.125001.hisar-kty'];
    const [kty] = await suggestPlaces('hisar kty');
    expect(kty).toMatchObject({
      id: 'pin.125001.hisar-kty',
      searches: { id: 'in.haryana.hisar-district', name: 'Hisar District' },
    });
  });

  it('say whose district a village of the name elsewhere searches', async () => {
    const alwar = villagesNamed('Suratgarh')
      .map((row) => villagePlace(row.code))
      .find((p) => p?.district === 'Alwar') as Place;
    mockHits.ids = [alwar.id];
    const [village] = await suggestPlaces('suratgarh');
    expect(village).toMatchObject({
      id: alwar.id,
      searches: { id: 'in.rajasthan.alwar-district', name: 'Alwar District' },
    });
  });

  it('say nothing more of a town, which searches itself', async () => {
    mockHits.ids = [SURATGARH];
    const [town] = await suggestPlaces('suratgarh');
    expect(town.id).toBe(SURATGARH);
    expect(town.searches).toBeUndefined();
  });
});

describe("the results' header", () => {
  it('names the district a picked tehsil searched', () => {
    const tehsil = suratgarhTehsil();
    const [entry] = placeSummaryOf(
      resolvePlaceRequest({ location: tehsil.label, place: tehsil.id })
    ).resolved;
    expect(entry.searches).toMatchObject({
      id: SRI_GANGANAGAR_DISTRICT,
      name: 'Sri Ganganagar District',
    });
  });

  it("names nothing more for a town's search", () => {
    const [entry] = placeSummaryOf(resolvePlaceRequest({ location: 'Suratgarh' })).resolved;
    expect(entry.id).toBe(SURATGARH);
    expect(entry.searches).toBeUndefined();
  });
});
