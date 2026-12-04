import { INDIA_DISTRICTS_ALL } from '../../../data/india-districts-all';
import { INDIAN_DISTRICTS } from '../../../data/indian-districts';
import { placeById, placeModel, placeModelVersion, widerPlace } from '../model';
import { resolvePlaceRequest, resolvePlaceText } from '../resolve';

/**
 * The place search reads what's typed or picked (services/places): India,
 * states, their codes and old names, districts with or without the word,
 * cities and their spellings, neighbourhoods, regions, pincodes, Remote,
 * Hybrid, places abroad, typos only when asked. Text no place answers
 * stays words.
 */

const ids = (text: string, correct = false) =>
  resolvePlaceText(text, { correct }).places.map((p) => p.id);

describe('the place model', () => {
  it('knows every state, every district and the regions', () => {
    const m = placeModel();
    const levels = new Map<string, number>();
    for (const p of m.byId.values()) levels.set(p.level, (levels.get(p.level) ?? 0) + 1);
    expect(levels.get('state')).toBe(36);
    // 789 districts, of which Mumbai's two, Delhi's eleven and Chandigarh's are their cities
    const all = Object.values(INDIA_DISTRICTS_ALL).flat();
    expect(all).toHaveLength(789);
    expect(levels.get('district')).toBe(all.filter((d) => !d.city).length);
    expect(levels.get('region')).toBe(3);
    expect(levels.get('city')).toBeGreaterThan(3500);
    expect(levels.get('locality')).toBeGreaterThan(150);
  });

  it("keeps the landing pages' district names", () => {
    for (const [state, districts] of Object.entries(INDIAN_DISTRICTS)) {
      for (const name of Object.keys(districts)) {
        expect(INDIA_DISTRICTS_ALL[state]?.some((d) => d.name === name)).toBe(true);
      }
    }
  });

  it('nests places: a neighbourhood in its city, district, state and India', () => {
    const hinjewadi = placeById('in.maharashtra.pune.hinjewadi');
    expect(hinjewadi?.parents).toEqual([
      'in.maharashtra.pune',
      'in.maharashtra.pune-district',
      'in.maharashtra',
      'in',
    ]);
    expect(widerPlace(placeById('in.maharashtra.pune')!)?.id).toBe('in.maharashtra.pune-district');
    expect(widerPlace(placeById('in.maharashtra.pune-district')!)?.id).toBe('in.maharashtra');
  });

  it('puts Noida, Gurugram and every Delhi place in Delhi NCR', () => {
    expect(placeById('in.uttar-pradesh.noida')?.regions).toContain('in.region.delhi-ncr');
    expect(placeById('in.haryana.gurugram')?.regions).toContain('in.region.delhi-ncr');
    expect(placeById('in.delhi.delhi')?.regions).toContain('in.region.delhi-ncr');
    expect(placeById('in.maharashtra.pune')?.regions ?? []).not.toContain('in.region.delhi-ncr');
  });

  it('has a stable version', () => {
    expect(placeModelVersion()).toMatch(/^[0-9a-f]{12}$/);
    expect(placeModelVersion()).toBe(placeModelVersion());
  });
});

describe('reading what is typed', () => {
  it.each([
    ['India', ['in']],
    ['Pan India', ['in']],
    ['pan-india', ['in']],
    ['All India', ['in']],
    ['Anywhere in India', ['in']],
    ['Maharashtra', ['in.maharashtra']],
    ['maharashtra', ['in.maharashtra']],
    ['MH', ['in.maharashtra']],
    ['UP', ['in.uttar-pradesh']],
    ['Orissa', ['in.odisha']],
    ['Pune', ['in.maharashtra.pune']],
    ['Pune District', ['in.maharashtra.pune-district']],
    ['pune district', ['in.maharashtra.pune-district']],
    ['Raigad', ['in.maharashtra.raigad-district']],
    ['Ernakulam', ['in.kerala.ernakulam-district']],
    ['Bengaluru Urban', ['in.karnataka.bengaluru-urban-district']],
    ['Gautam Buddh Nagar', ['in.uttar-pradesh.gautam-buddh-nagar-district']],
    ['Bombay', ['in.maharashtra.mumbai']],
    ['Bangalore', ['in.karnataka.bengaluru']],
    ['Gurgaon', ['in.haryana.gurugram']],
    ['Madras', ['in.tamil-nadu.chennai']],
    ['Gulbarga', ['in.karnataka.kalaburagi']],
    ['Mumbai Suburban', ['in.maharashtra.mumbai']],
    ['NCR', ['in.region.delhi-ncr']],
    ['Delhi NCR', ['in.region.delhi-ncr']],
    ['MMR', ['in.region.mumbai-metropolitan-region']],
    ['Tricity', ['in.region.chandigarh-tricity']],
    ['Delhi', ['in.delhi.delhi']],
    ['Pune, Maharashtra', ['in.maharashtra.pune']],
    ['Pune, Maharashtra, India', ['in.maharashtra.pune']],
    ['Aurangabad, Bihar', ['in.bihar.aurangabad']],
    ['Hinjewadi', ['in.maharashtra.pune.hinjewadi']],
    ['Hinjewadi, Pune', ['in.maharashtra.pune.hinjewadi']],
    ['Andheri', ['in.maharashtra.mumbai.andheri']],
    ['411057', ['pin.411057']],
    ['Remote', ['remote']],
    ['WFH', ['remote']],
    ['Work from home', ['remote']],
    ['Abroad', ['abroad']],
    ['Dubai', ['ae.dubai']],
    ['USA', ['us']],
    ['Lakshadweep', ['in.lakshadweep']],
  ])('%s', (text, expected) => {
    expect(ids(text)).toEqual(expected);
  });

  it('takes a name several towns share as all of them', () => {
    expect(ids('Aurangabad')).toEqual(
      expect.arrayContaining(['in.maharashtra.aurangabad', 'in.bihar.aurangabad'])
    );
  });

  it('reads "Hybrid" as the work mode, not a place', () => {
    expect(resolvePlaceText('Hybrid')).toEqual({ places: [], hybrid: true });
  });

  it('corrects a misspelt place only when asked, and says so', () => {
    expect(ids('maharastra')).toEqual([]);
    expect(resolvePlaceText('maharastra', { correct: true })).toMatchObject({
      places: [expect.objectContaining({ id: 'in.maharashtra' })],
      corrected: true,
    });
    expect(ids('Banglore', true)).toEqual(['in.karnataka.bengaluru']);
    expect(ids('Hydrabad', true)).toEqual(['in.telangana.hyderabad']);
  });

  it('never corrects numbers or nonsense into a place', () => {
    expect(ids('sector 62', true)).toEqual([]);
    expect(ids('xyzzy', true)).toEqual([]);
    expect(ids('', true)).toEqual([]);
  });
});

describe('a location box request', () => {
  it('reads picked ids aligned with their labels, and typed text', () => {
    const r = resolvePlaceRequest({
      location: 'Pune, Maharashtra|wakad junction|India',
      place: 'in.maharashtra.pune||',
    });
    expect(r.places.map((p) => [p.place.id, p.picked])).toEqual([
      ['in.maharashtra.pune', true],
      ['in', false],
    ]);
    expect(r.typed).toEqual(['wakad junction', 'India']);
    expect(r.unresolved).toEqual(['wakad junction']);
  });

  it('ignores ids that do not line up with the entries (an edited link)', () => {
    const r = resolvePlaceRequest({ location: 'Pune|Mumbai', place: 'in.goa' });
    expect(r.places.map((p) => p.place.id)).toEqual([
      'in.maharashtra.pune',
      'in.maharashtra.mumbai',
    ]);
  });

  it('takes ids alone (a link with no labels) and old links with text alone', () => {
    expect(resolvePlaceRequest({ place: 'in.goa' }).places[0]?.place.id).toBe('in.goa');
    expect(resolvePlaceRequest({ location: 'Maharashtra' }).places[0]?.place.id).toBe(
      'in.maharashtra'
    );
  });

  it('turns Hybrid into the work mode and keeps it out of the typed words', () => {
    const r = resolvePlaceRequest({ location: 'Pune|Hybrid' });
    expect(r.hybrid).toBe(true);
    expect(r.typed).toEqual(['Pune']);
  });

  it('drops unknown ids and keeps at most ten places', () => {
    expect(resolvePlaceRequest({ place: 'in.nowhere' }).places).toEqual([]);
    const many = Array.from({ length: 14 }, () => 'Pune').join('|');
    expect(resolvePlaceRequest({ location: many }).places.length).toBeLessThanOrEqual(10);
  });
});

describe('places written the way people write them', () => {
  const request = (location: string) => resolvePlaceRequest({ location }, { correct: true });
  const found = (location: string) => request(location).places.map((p) => p.place.id);

  it.each([
    // Old names of towns listed under their names of today
    ['Poona', ['in.maharashtra.pune']],
    ['Benares', ['in.uttar-pradesh.varanasi']],
    ['Banaras', ['in.uttar-pradesh.varanasi']],
    ['Gauhati', ['in.assam.guwahati']],
    ['Cawnpore', ['in.uttar-pradesh.kanpur']],
    ['Simla', ['in.himachal-pradesh.shimla']],
    ['New Bombay', ['in.maharashtra.navi-mumbai']],
    ['Panjim', ['in.goa.panaji']],
    ['Noida Extension', ['in.uttar-pradesh.greater-noida']],
    // A place and a place it is in, without commas
    ['Pune Maharashtra', ['in.maharashtra.pune']],
    ['Chennai Tamil Nadu', ['in.tamil-nadu.chennai']],
    ['Noida UP', ['in.uttar-pradesh.noida']],
    ['Indore MP', ['in.madhya-pradesh.indore']],
    ['Hinjewadi Pune', ['in.maharashtra.pune.hinjewadi']],
    ['Aurangabad Bihar', ['in.bihar.aurangabad']],
    ['Bijapur Karnataka', ['in.karnataka.vijayapura']],
    ['Pune India', ['in.maharashtra.pune']],
    ['Sector 62 Noida', ['in.uttar-pradesh.noida-sector-62']],
    // With its pincode
    ['Pune 411057', ['in.maharashtra.pune']],
    ['411057 Pune', ['in.maharashtra.pune']],
    ['Whitefield Bangalore 560066', ['in.karnataka.bengaluru.whitefield']],
    // Words around the name
    ['near Pune', ['in.maharashtra.pune']],
    ['in Mumbai', ['in.maharashtra.mumbai']],
    ['Pune area', ['in.maharashtra.pune']],
    ['Bangalore city', ['in.karnataka.bengaluru']],
    ['Andheri East', ['in.maharashtra.mumbai.andheri']],
    ['Andheri East Mumbai', ['in.maharashtra.mumbai.andheri']],
    ['Hinjewadi Phase 1 & 2', ['in.maharashtra.pune.hinjewadi']],
    // Names that start like the words above stay whole
    ['West Bengal', ['in.west-bengal']],
    ['North Goa', ['in.goa.north-goa-district']],
    // States' other names and codes
    ['mh', ['in.maharashtra']],
    ['up', ['in.uttar-pradesh']],
    ['J&K', ['in.jammu-and-kashmir']],
    ['A&N', ['in.andaman-and-nicobar-islands']],
    ['Andaman', ['in.andaman-and-nicobar-islands']],
    ['Jammu and Kashmir', ['in.jammu-and-kashmir']],
  ])('%s', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });

  it('reads places joined by "or", "and", "&" or "+" one by one', () => {
    for (const text of ['Pune or Mumbai', 'Pune and Mumbai', 'Pune & Mumbai', 'Pune + Mumbai']) {
      expect(found(text)).toEqual(['in.maharashtra.pune', 'in.maharashtra.mumbai']);
    }
    expect(found('Pune - Mumbai')).toEqual(['in.maharashtra.pune', 'in.maharashtra.mumbai']);
    // Each part found or searched as written on its own
    const r = request('Pune or Xyzzy');
    expect(r.places.map((p) => p.place.id)).toEqual(['in.maharashtra.pune']);
    expect(r.unresolved).toEqual(['Xyzzy']);
    expect(r.typed).toEqual(['Pune', 'Xyzzy']);
  });

  it('takes an old name another town owns as both towns ("Bijapur")', () => {
    expect(found('Bijapur')).toEqual(
      expect.arrayContaining(['in.chhattisgarh.bijapur', 'in.karnataka.vijayapura'])
    );
  });

  it('reads "Anywhere" as no place at all', () => {
    for (const text of ['Anywhere', 'any location', 'All locations']) {
      expect(request(text)).toEqual({ places: [], unresolved: [], hybrid: false, typed: [] });
    }
    expect(found('Pune|Anywhere')).toEqual(['in.maharashtra.pune']);
    // "Anywhere in India" is India, "Work from anywhere" remote work
    expect(found('Anywhere in India')).toEqual(['in']);
    expect(found('Work from anywhere')).toEqual(['remote']);
  });

  it('turns on Hybrid with the place written alongside it', () => {
    for (const text of ['Hybrid - Pune', 'Hybrid Pune', 'Pune (Hybrid)']) {
      const r = request(text);
      expect(r.hybrid).toBe(true);
      expect(r.places.map((p) => p.place.id)).toEqual(['in.maharashtra.pune']);
    }
  });

  it('reads remote work with the place written alongside it', () => {
    expect(found('Remote Bangalore')).toEqual(['remote', 'in.karnataka.bengaluru']);
    expect(found('pan india remote')).toEqual(['remote', 'in']);
  });

  it('keeps small codes that are words as words, and "UK" both places', () => {
    expect(found('as')).toEqual([]);
    expect(found('UK')).toEqual(['in.uttarakhand', 'gb']);
  });

  it('forgives swapped letters and prefers the bigger place', () => {
    expect(found('Pnue')).toEqual(['in.maharashtra.pune']);
    expect(found('Mumabi')).toEqual(['in.maharashtra.mumbai']);
    // Pen is a town one letter from "puen" too; Pune is the city meant
    expect(found('Puen')).toEqual(['in.maharashtra.pune']);
    // Chennai, not Chenani as well
    expect(found('Chenai')).toEqual(['in.tamil-nadu.chennai']);
    expect(request('Pnue').places[0]?.corrected).toBe(true);
  });

  it('corrects to a place abroad only for one slip', () => {
    expect(found('Dubay')).toEqual(['ae.dubai']);
    expect(found('Belarusss')).toEqual([]);
  });
});
