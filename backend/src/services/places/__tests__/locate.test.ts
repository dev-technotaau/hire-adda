import { panIndiaApplies, PAN_INDIA_JOBS, placeClause, placeShould } from '../clauses';
import { cityNamesCondition, placeNamesOf, placeStatesOf } from '../db';
import {
  candidatePlaces,
  companyPlaces,
  jobPlaces,
  placesInText,
  saysAllOfIndia,
  splitJoined,
  withoutRemoteWords,
} from '../locate';
import { placeById, placeModel } from '../model';
import { placeDocuments, placesIndexBody } from '../place-index';
import { pincodeInfo } from '../pincodes';
import { resolvePlaceRequest } from '../resolve';

/**
 * Where the search indices file a job, a candidate or a company
 * (services/places locate.ts), and the clauses a place search makes.
 */

describe('placing a job', () => {
  it('files a neighbourhood under its city, district, state and India', () => {
    const f = jobPlaces({ location: 'Hinjewadi, Pune' });
    expect(f.placeScope).toBe('locality');
    expect(f.placeIds).toEqual(
      expect.arrayContaining([
        'in.maharashtra.pune.hinjewadi',
        'in.maharashtra.pune',
        'in.maharashtra.pune-district',
        'in.maharashtra',
        'in',
      ])
    );
    expect(f.placeCityIds).toEqual(['in.maharashtra.pune']);
    expect(f.placeStateIds).toEqual(['in.maharashtra']);
    expect(f.placeCountries).toEqual(['IN']);
  });

  it('files "Andheri" under Mumbai and the Mumbai Metropolitan Region (it was a state called Mumbai)', () => {
    const f = jobPlaces({ location: 'Andheri' });
    expect(f.placeIds).toEqual(
      expect.arrayContaining([
        'in.maharashtra.mumbai',
        'in.maharashtra',
        'in.region.mumbai-metropolitan-region',
      ])
    );
  });

  it('files India-only jobs under India alone (the 3 Nov 2026 rule: no city or state)', () => {
    for (const location of ['India', 'Pan India', 'Anywhere in India']) {
      const f = jobPlaces({ location });
      expect(f.placeIds).toEqual(['in']);
      expect(f.placeScope).toBe('country');
    }
  });

  it('marks remote work from its address, work mode or switch', () => {
    expect(jobPlaces({ location: 'Remote - India' }).placeIds).toEqual(
      expect.arrayContaining(['remote', 'in'])
    );
    expect(jobPlaces({ location: 'Bengaluru', workMode: 'REMOTE' }).placeIds).toContain('remote');
    expect(jobPlaces({ location: 'Bengaluru', isRemote: true }).placeIds).toContain('remote');
    expect(jobPlaces({ location: 'Bengaluru' }).placeIds).not.toContain('remote');
  });

  it('reads several cities in one address, and the other locations', () => {
    const f = jobPlaces({
      location: 'Pune, Mumbai, Bengaluru',
      additionalLocations: ['Hyderabad'],
    });
    expect(f.placeCityIds).toEqual(
      expect.arrayContaining([
        'in.maharashtra.pune',
        'in.maharashtra.mumbai',
        'in.karnataka.bengaluru',
        'in.telangana.hyderabad',
      ])
    );
  });

  it('takes the state named beside a town to pick the town ("Aurangabad, Bihar")', () => {
    expect(jobPlaces({ location: 'Aurangabad, Bihar' }).placeIds).toContain('in.bihar.aurangabad');
    expect(jobPlaces({ location: 'Aurangabad, Bihar' }).placeIds).not.toContain('in.maharashtra');
  });

  it('puts Noida in Delhi NCR, and a district name alone in its district', () => {
    expect(jobPlaces({ location: 'Noida, Uttar Pradesh' }).placeIds).toContain(
      'in.region.delhi-ncr'
    );
    expect(jobPlaces({ location: 'Raigad' }).placeIds).toContain('in.maharashtra.raigad-district');
  });

  it('files places abroad under their country and "abroad"', () => {
    const f = jobPlaces({ location: 'Dubai, UAE' });
    expect(f.placeIds).toEqual(expect.arrayContaining(['ae.dubai', 'ae', 'abroad']));
    expect(f.placeIds).not.toContain('in');
    expect(f.placeCountries).toEqual(['AE']);
  });

  it('leaves a bare ambiguous town alone, and nothing for an empty address', () => {
    expect(placesInText('Salem').places).toEqual([]);
    expect(jobPlaces({ location: '' })).toMatchObject({ placeIds: [], placeScope: 'none' });
  });
});

describe('placing candidates and companies', () => {
  it("reads a candidate's home and the places they'd work", () => {
    const c = candidatePlaces({
      currentLocation: 'Baner, Pune',
      pincode: '411045',
      preferredLocations: ['Anywhere in India', 'Remote', 'Bangalore'],
    });
    expect(c.lives.placeIds).toEqual(
      expect.arrayContaining(['in.maharashtra.pune', 'in.maharashtra', 'pin.411045'])
    );
    expect(c.prefers.placeIds).toEqual(
      expect.arrayContaining(['in', 'remote', 'in.karnataka.bengaluru'])
    );
    expect(c.anywhereInIndia).toBe(true);
    expect(candidatePlaces({ preferredLocations: ['Pune'] }).anywhereInIndia).toBe(false);
  });

  it("reads a company's address, head office and offices", () => {
    const c = companyPlaces({
      city: 'Gurgaon',
      state: 'Haryana',
      locations: ['Pune', 'Hyderabad'],
    });
    expect(c.placeIds).toEqual(
      expect.arrayContaining([
        'in.haryana.gurugram',
        'in.region.delhi-ncr',
        'in.maharashtra.pune',
        'in.telangana.hyderabad',
      ])
    );
  });
});

describe('the clauses of a place search', () => {
  it('searches a place as one term on the place ids', () => {
    expect(placeClause('jobs', placeById('in.maharashtra')!)).toEqual({
      term: { placeIds: 'in.maharashtra' },
    });
    expect(placeClause('candidates', placeById('in.maharashtra')!)).toEqual({
      bool: {
        should: [
          { term: { livePlaceIds: 'in.maharashtra' } },
          { term: { preferredPlaceIds: 'in.maharashtra' } },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('searches a pincode as its district', () => {
    const pin = resolvePlaceRequest({ location: '411057' }).places[0]!.place;
    expect(placeClause('jobs', pin)).toEqual({
      term: { placeIds: 'in.maharashtra.pune-district' },
    });
  });

  it('finds remote jobs by any of their signs', () => {
    expect(placeClause('jobs', placeModel().remote)).toEqual({
      bool: {
        should: [
          { term: { placeIds: 'remote' } },
          { term: { workMode: 'REMOTE' } },
          { term: { isRemote: true } },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('offers the pan-India jobs to a narrower search only', () => {
    const pune = resolvePlaceRequest({ location: 'Pune' });
    expect(panIndiaApplies(pune)).toBe(true);
    expect(placeShould('jobs', pune, { panIndia: true })).toContainEqual(PAN_INDIA_JOBS);
    expect(placeShould('jobs', pune)).not.toContainEqual(PAN_INDIA_JOBS);
    expect(panIndiaApplies(resolvePlaceRequest({ location: 'India' }))).toBe(false);
    expect(panIndiaApplies(resolvePlaceRequest({ location: 'Remote' }))).toBe(false);
  });
});

describe('the database searches', () => {
  it('gives every town within a state, and none for India', () => {
    const names = placeNamesOf('Maharashtra', 3000) ?? [];
    expect(names).toEqual(expect.arrayContaining(['Pune', 'Mumbai', 'Kolhapur']));
    expect(placeNamesOf('India')).toBeNull();
    expect(placeNamesOf('wakad junction')).toEqual([]);
    expect(placeStatesOf('Maharashtra|Pune')).toEqual(['Maharashtra']);
  });

  it('gives a city its spellings and neighbourhoods', () => {
    expect(placeNamesOf('Bangalore') ?? []).toEqual(
      expect.arrayContaining(['Bengaluru', 'Whitefield'])
    );
  });
});

describe('the places index', () => {
  it('carries the place data version in its layout', () => {
    expect(placesIndexBody().mappings._meta).toEqual({
      places: expect.stringMatching(/^[0-9a-f]{12}$/),
      pincodes: expect.any(String),
    });
  });

  it('holds every place, pincode and post-office area', () => {
    let count = 0;
    const seen = new Set<string>();
    for (const doc of placeDocuments()) {
      count++;
      expect(seen.has(String(doc.id))).toBe(false);
      seen.add(String(doc.id));
    }
    expect(seen.has('in')).toBe(true);
    expect(seen.has('pin.411057')).toBe(true);
    expect(count).toBeGreaterThan(40_000);
    expect(pincodeInfo('411057')?.district).toBe('Pune');
  });
});

describe('saysAllOfIndia', () => {
  it('is true for text that says all of India, with or without remote work', () => {
    for (const text of ['India', 'Pan India', 'Pan-India', 'Anywhere in India', 'Remote - India']) {
      expect(saysAllOfIndia(text)).toBe(true);
    }
  });

  it('is false for a place in India, an address it cannot place, or nothing', () => {
    for (const text of ['Pune, India', 'Xyzzyville, India', 'Remote', 'Maharashtra', '', null]) {
      expect(saysAllOfIndia(text)).toBe(false);
    }
  });
});

describe('places joined in one text', () => {
  const ids = (text: string) => placesInText(text).places.map((p) => p.id);

  it('files a job written "Bengaluru & Chennai" or "Pune - Mumbai" under both', () => {
    expect(ids('Bengaluru & Chennai')).toEqual(['in.karnataka.bengaluru', 'in.tamil-nadu.chennai']);
    expect(ids('Pune and Mumbai, Maharashtra')).toEqual([
      'in.maharashtra.pune',
      'in.maharashtra.mumbai',
    ]);
    expect(ids('Pune - Mumbai')).toEqual(['in.maharashtra.pune', 'in.maharashtra.mumbai']);
    expect(ids('Mumbai/Pune/Bangalore')).toEqual([
      'in.maharashtra.mumbai',
      'in.maharashtra.pune',
      'in.karnataka.bengaluru',
    ]);
  });

  it('keeps a name that holds "and" whole', () => {
    expect(ids('Jammu and Kashmir')).toEqual(['in.jammu-and-kashmir']);
    expect(ids('Jammu & Kashmir, India')).toEqual(['in.jammu-and-kashmir']);
    expect(ids('Trinidad & Tobago')).toEqual(['tt']);
    expect(splitJoined('Jammu and Kashmir & Delhi')).toEqual(['Jammu and Kashmir', 'Delhi']);
    expect(splitJoined('Pune or Mumbai')).toEqual(['Pune', 'Mumbai']);
  });

  it('reads past words that are no place', () => {
    expect(ids('Sales and Marketing, Pune')).toEqual(['in.maharashtra.pune']);
    expect(ids('R&D Centre, Bangalore')).toEqual(['in.karnataka.bengaluru']);
  });

  it('takes remote-work words out of a text', () => {
    expect(withoutRemoteWords('Remote Bangalore')).toEqual({ remote: true, rest: 'Bangalore' });
    expect(withoutRemoteWords('Pune')).toEqual({ remote: false, rest: 'Pune' });
  });
});

describe('the suggestion index: what is typed after a name', () => {
  const docs = new Map<string, Record<string, unknown>>();
  for (const doc of placeDocuments()) {
    if (
      ['in.maharashtra', 'in.maharashtra.pune', 'in.uttar-pradesh.noida'].includes(String(doc.id))
    ) {
      docs.set(String(doc.id), doc);
    }
  }

  it('gives a state its codes as names ("mh" suggests Maharashtra)', () => {
    expect(docs.get('in.maharashtra')?.names).toEqual(
      expect.arrayContaining(['Maharashtra', 'MH'])
    );
  });

  it('gives a place the names of the places it is in ("Pune, Maharashtra", "Noida UP")', () => {
    expect(docs.get('in.maharashtra.pune')?.names).toEqual(
      expect.arrayContaining(['Pune', 'Poona'])
    );
    expect(docs.get('in.maharashtra.pune')?.context).toEqual(
      expect.arrayContaining(['Maharashtra', 'MH', 'Pune District'])
    );
    expect(docs.get('in.uttar-pradesh.noida')?.context).toEqual(
      expect.arrayContaining(['Uttar Pradesh', 'UP', 'Delhi NCR'])
    );
  });

  it('lays the context out as typed words', () => {
    const mapping = placesIndexBody().mappings as { properties: Record<string, unknown> };
    expect(mapping.properties.context).toEqual(
      expect.objectContaining({ type: 'text', analyzer: 'place_typed' })
    );
  });
});

describe("the database searches' city names", () => {
  it('matches a place by any of its spellings, and a district or state by its towns', () => {
    expect(cityNamesCondition('Bangalore')?.in).toEqual(
      expect.arrayContaining(['Bangalore', 'Bengaluru'])
    );
    expect(cityNamesCondition('Pune District')?.in).toEqual(
      expect.arrayContaining(['Pune', 'Baramati'])
    );
    expect(cityNamesCondition('Bangalore')?.mode).toBe('insensitive');
  });

  it('keeps text no place answers as typed, and narrows nothing for India or "Anywhere"', () => {
    expect(cityNamesCondition('Xyzzy')).toEqual({ in: ['Xyzzy'], mode: 'insensitive' });
    expect(cityNamesCondition('India')).toBeNull();
    expect(cityNamesCondition('Anywhere')).toBeNull();
    expect(placeNamesOf('Anywhere')).toBeNull();
    expect(cityNamesCondition('  ')).toBeNull();
  });
});
