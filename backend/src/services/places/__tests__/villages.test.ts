import { subDistrictRows } from '../admin';
import { candidatePlaces, jobPlaces } from '../locate';
import {
  filterIdOf,
  placeById,
  placeModel,
  placeText,
  subDistrictsNamed,
  villagePlace,
  villagesNamedAs,
  type Place,
} from '../model';
import { placeDocuments } from '../place-index';
import { resolvePlaceText } from '../resolve';
import { villageByCode, villageCount, villageOrderHolds, villagesNamed } from '../villages';

/**
 * Tehsils, towns and villages from the Local Government Directory
 * (data/india-admin.json, data/india-villages.json; scripts/build-place-data.ts).
 */

const LUCKNOW_DISTRICT = 'in.uttar-pradesh.lucknow-district';
const MADHUBANI_DISTRICT = 'in.bihar.madhubani-district';
const ANGUL_DISTRICT = 'in.odisha.angul-district';

const placesOf = (text: string) => resolvePlaceText(text).places;

describe('the village data', () => {
  it('holds every village, listed in the order its name search halves', () => {
    expect(villageCount()).toBeGreaterThan(600_000);
    expect(villageOrderHolds()).toBe(true);
  });

  it('finds a village by its LGD code and by its name, written apart or together', () => {
    const [row] = villagesNamed('Bagha Kusmar');
    expect(row).toMatchObject({ name: 'Bagha Kusmar' });
    expect(villageByCode(row.code)).toMatchObject({ code: row.code, name: 'Bagha Kusmar' });
    expect(villagesNamed('baghakusmar').map((r) => r.code)).toContain(row.code);
    expect(villagesNamed('Nowhere Such Village')).toEqual([]);
  });
});

describe('a village as a place', () => {
  it('is in its sub-district, district, state and India, and searches its district', () => {
    const [row] = villagesNamed('Bagha Kusmar');
    const village = villagePlace(row.code);
    expect(village).toMatchObject({
      id: `vil.${row.code}`,
      level: 'village',
      name: 'Bagha Kusmar',
      label: 'Bagha Kusmar, Madhubani District',
      state: 'Bihar',
      district: 'Madhubani',
      filterId: MADHUBANI_DISTRICT,
    });
    expect(village?.parents[0]).toMatch(/^sub\.\d+$/);
    expect(village?.parents.slice(1)).toEqual([MADHUBANI_DISTRICT, 'in.bihar', 'in']);
    expect(village?.kind).toMatch(/^Village in .+ Block, Bihar/);
    // A picked village comes back by its id
    expect(placeById(`vil.${row.code}`)?.id).toBe(`vil.${row.code}`);
  });

  it('leaves out a village a town or neighbourhood of its name stands for', () => {
    // Kakori is a town of Lucknow District (a nagar panchayat), and villages elsewhere
    expect(villagesNamedAs('Kakori').every((v) => v.filterId !== LUCKNOW_DISTRICT)).toBe(true);
    // Mumbai's "village" of Andheri is its neighbourhood
    expect(villagesNamedAs('Andheri').some((v) => v.city === 'Mumbai')).toBe(false);
  });
});

describe('sub-districts and towns', () => {
  it('every sub-district in its district, named as its state names them', () => {
    const subs = [...placeModel().byId.values()].filter((p) => p.level === 'subdistrict');
    expect(subs.length).toBeGreaterThan(7000);
    // Each row is a place, or another code of one (LGD lists Dwarka twice)
    const twins = [...placeModel().aliasIds.keys()].filter((id) => id.startsWith('sub.'));
    expect(subs.length + twins.length).toBe(subDistrictRows().length);
    for (const sub of subs) {
      expect(sub.filterId).toBe(sub.parents[0]);
      expect(sub.parents).toContain('in');
    }
    const [phulpur] = subDistrictsNamed('Phulpur').filter((p) => p.state === 'Uttar Pradesh');
    expect(phulpur?.name).toBe('Phulpur Tehsil');
  });

  it('reads a sub-district with its word, whatever its state calls it', () => {
    const tehsils = placesOf('Phulpur Tehsil');
    expect(tehsils.length).toBeGreaterThan(0);
    expect(tehsils.every((p) => p.level === 'subdistrict')).toBe(true);
    expect(placesOf('Tehsil Phulpur').map((p) => p.id)).toEqual(tehsils.map((p) => p.id));
    expect(placesOf('Phulpur Taluka').map((p) => p.id)).toEqual(tehsils.map((p) => p.id));
  });

  it('knows the towns with a municipal body, in their district', () => {
    const [kakori] = placesOf('Kakori');
    expect(kakori).toMatchObject({ level: 'city', name: 'Kakori', state: 'Uttar Pradesh' });
    expect(kakori.parents[0]).toBe(LUCKNOW_DISTRICT);
  });

  it('keeps a city its own name ("Pune City" taluka is the city)', () => {
    expect(placesOf('Pune City').map((p) => p.id)).toEqual(['in.maharashtra.pune']);
  });
});

describe('reading a typed village', () => {
  it('a village one district holds every village of the name of', () => {
    const [village] = placesOf('Bagha Kusmar');
    expect(village).toMatchObject({ level: 'village', filterId: MADHUBANI_DISTRICT });
  });

  it('a village with the place it is in, when villages of its name are elsewhere too', () => {
    // Mayurbhanj's and Angul's
    expect(placesOf('Bhurukundi')).toEqual([]);
    const [angul] = placesOf('Bhurukundi Angul');
    expect(angul).toMatchObject({ level: 'village', filterId: ANGUL_DISTRICT });
  });

  it('a name thousands of villages share is the town', () => {
    const rampur = placesOf('Rampur');
    expect(rampur.length).toBeGreaterThan(0);
    expect(rampur.some((p) => p.level === 'village')).toBe(false);
  });
});

describe('filing records that name a village', () => {
  it('a candidate whose city is a village of the state named', () => {
    const { lives } = candidatePlaces({ city: 'Bagha Kusmar', state: 'Bihar' });
    expect(lives.placeIds).toEqual(expect.arrayContaining([MADHUBANI_DISTRICT, 'in.bihar', 'in']));
    expect(lives.placeIds.some((id) => /^vil\.\d+$/.test(id))).toBe(true);
    expect(lives.placeScope).toBe('locality');
  });

  it('a job at a village and the district town named alongside', () => {
    const fields = jobPlaces({ location: 'Bhurukundi, Angul, Odisha' });
    expect(fields.placeIds).toEqual(expect.arrayContaining([ANGUL_DISTRICT, 'in.odisha']));
    expect(fields.placeIds.some((id) => /^vil\.\d+$/.test(id))).toBe(true);
  });

  it('a bare village name, which says too little, adds nothing', () => {
    const fields = jobPlaces({ location: 'Bhurukundi' });
    expect(fields.placeIds.some((id) => /^vil\.\d+$/.test(id))).toBe(false);
  });
});

describe('a place written out for a form (the location fields)', () => {
  const place = (id: string) => placeById(id) as Place;
  const bagha = () => villagePlace(villagesNamed('Bagha Kusmar')[0].code) as Place;
  const phulpur = () =>
    subDistrictsNamed('Phulpur').find((p) => p.district === 'Prayagraj') as Place;

  it('names where it is, down to the state', () => {
    expect(placeText(place('in.maharashtra.pune'))).toBe('Pune, Maharashtra');
    expect(placeText(place('in.maharashtra.pune-district'))).toBe('Pune District, Maharashtra');
    expect(placeText(place('in.maharashtra.pune.hinjewadi'))).toBe('Hinjewadi, Pune, Maharashtra');
    expect(placeText(place('in.delhi.delhi'))).toBe('Delhi');
    expect(placeText(place('in.maharashtra'))).toBe('Maharashtra');
    expect(placeText(bagha())).toBe('Bagha Kusmar, Madhubani District, Bihar');
    expect(placeText(phulpur())).toBe('Phulpur Tehsil, Prayagraj District, Uttar Pradesh');
  });

  it('reads back as the same place when a record keeps it', () => {
    for (const p of [
      place('in.maharashtra.pune'),
      place('in.maharashtra.pune-district'),
      place('in.maharashtra.pune.hinjewadi'),
      bagha(),
      phulpur(),
    ]) {
      expect(jobPlaces({ location: placeText(p) }).placeIds).toContain(p.id);
    }
  });
});

describe('the places index', () => {
  it('has a document for every village no town stands for, with its names and places', () => {
    let villages = 0;
    let sample: Record<string, unknown> | null = null;
    for (const doc of placeDocuments()) {
      if (doc.level !== 'village') continue;
      villages++;
      if ((doc.names as string[])[0] === 'Bagha Kusmar') sample = doc;
    }
    expect(villages).toBeGreaterThan(600_000);
    expect(sample).toMatchObject({
      level: 'village',
      filterId: MADHUBANI_DISTRICT,
      district: 'Madhubani',
      state: 'Bihar',
    });
    expect(sample?.context).toEqual(expect.arrayContaining(['Madhubani District', 'Bihar', 'BR']));
    expect(filterIdOf(placeById(String(sample?.id)) as never)).toBe(MADHUBANI_DISTRICT);
    // Every place documented, about a million: give it time
  }, 120_000);
});
