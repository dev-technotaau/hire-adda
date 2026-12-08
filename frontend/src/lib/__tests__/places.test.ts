import {
  isHybridText,
  placeCountText,
  placeEntriesOf,
  placeLabelFromId,
  placeParamsOf,
  placesText,
  placeSuggestionLines,
} from '@/lib/places';

/** A location box's entries in a search's address (lib/places.ts, backend services/places). */

describe('placeEntriesOf', () => {
  it('pairs picked ids with their labels and keeps typed text', () => {
    expect(placeEntriesOf('Pune, Maharashtra|wakad', 'in.maharashtra.pune|')).toEqual([
      { id: 'in.maharashtra.pune', label: 'Pune, Maharashtra' },
      { label: 'wakad' },
    ]);
  });

  it('reads an old link with text alone', () => {
    expect(placeEntriesOf('Pune', undefined)).toEqual([{ label: 'Pune' }]);
  });

  it('names picks a link gives by id alone until their names load', () => {
    expect(placeEntriesOf(undefined, 'in.maharashtra.pune-district|pin.411057|in')).toEqual([
      { id: 'in.maharashtra.pune-district', label: 'Pune District' },
      { id: 'pin.411057', label: '411057' },
      { id: 'in', label: 'India' },
    ]);
  });

  it('ignores ids that do not line up with the entries', () => {
    expect(placeEntriesOf('Pune|Mumbai', 'in.goa')).toEqual([
      { label: 'Pune' },
      { label: 'Mumbai' },
    ]);
  });

  it('is empty for nothing', () => {
    expect(placeEntriesOf('', '')).toEqual([]);
    expect(placeEntriesOf(undefined, undefined)).toEqual([]);
  });
});

describe('placeParamsOf', () => {
  it('writes the entries, and ids only when something was picked', () => {
    expect(
      placeParamsOf([
        { id: 'in.maharashtra.pune', label: 'Pune, Maharashtra' },
        { label: 'wakad' },
      ]),
    ).toEqual({ location: 'Pune, Maharashtra|wakad', place: 'in.maharashtra.pune|' });
    expect(placeParamsOf([{ label: 'Pune' }])).toEqual({ location: 'Pune' });
    expect(placeParamsOf([])).toEqual({});
  });

  it('round-trips with placeEntriesOf', () => {
    const entries = [{ id: 'in', label: 'India' }, { label: 'Remote' }];
    const { location, place } = placeParamsOf(entries);
    expect(placeEntriesOf(location, place)).toEqual(entries);
  });

  it('never lets a label hold the separator', () => {
    expect(placeParamsOf([{ label: 'Pune|Mumbai' }])).toEqual({ location: 'Pune Mumbai' });
  });
});

describe('helpers', () => {
  it('knows "Hybrid" as the work mode', () => {
    expect(isHybridText('Hybrid')).toBe(true);
    expect(isHybridText(' hybrid work ')).toBe(true);
    expect(isHybridText('Hyderabad')).toBe(false);
  });

  it('makes a readable name from an id', () => {
    expect(placeLabelFromId('in.uttar-pradesh.greater-noida')).toBe('Greater Noida');
    expect(placeLabelFromId('remote')).toBe('Remote');
  });
});

describe('placesText', () => {
  it('shows a search\'s places as words, never the address\'s "|"', () => {
    expect(placesText('Pune, Maharashtra|Mumbai, Maharashtra')).toBe(
      'Pune, Maharashtra · Mumbai, Maharashtra',
    );
    expect(placesText('Pune|Mumbai', null, ' or ')).toBe('Pune or Mumbai');
    expect(placesText('Wakad')).toBe('Wakad');
  });

  it('names a picked place from its id when the label is missing', () => {
    expect(placesText('', 'in.maharashtra.pune-district')).toBe('Pune District');
    expect(placesText(undefined)).toBe('');
  });
});

describe('placeSuggestionLines', () => {
  const district = {
    id: 'in.rajasthan.sri-ganganagar-district',
    name: 'Sri Ganganagar District',
    label: 'Sri Ganganagar District, Rajasthan',
    level: 'district' as const,
  };

  it("shows a town's own count beside it", () => {
    expect(
      placeSuggestionLines(
        { kind: 'City in Sri Ganganagar District, Rajasthan', count: 5 },
        'jobs',
      ),
    ).toEqual({ description: 'City in Sri Ganganagar District, Rajasthan', count: 5 });
  });

  it('says in words that a tehsil, village or post office counts its district', () => {
    expect(
      placeSuggestionLines(
        { kind: 'Tehsil in Sri Ganganagar District, Rajasthan', count: 18, searches: district },
        'jobs',
      ),
    ).toEqual({
      description:
        'Tehsil in Sri Ganganagar District, Rajasthan · 18 jobs in Sri Ganganagar District',
    });
    expect(
      placeSuggestionLines(
        { kind: 'Village in Thanagazi Tehsil', count: 1, searches: district },
        'candidates',
      ).description,
    ).toBe('Village in Thanagazi Tehsil · 1 candidate in Sri Ganganagar District');
  });

  it('shows the kind alone when nothing is counted', () => {
    expect(placeSuggestionLines({ kind: 'Tehsil in X', searches: district }, 'any')).toEqual({
      description: 'Tehsil in X',
    });
  });
});

describe('placeCountText', () => {
  it("names what the box's search counts", () => {
    expect(placeCountText('jobs', 1)).toBe('1 job');
    expect(placeCountText('companies', 3)).toBe('3 companies');
    expect(placeCountText('candidates', 2)).toBe('2 candidates');
  });
});
