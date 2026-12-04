import {
  locationPillFacet,
  locationPillIndex,
  locationPillMatch,
  pillsOfText,
} from '../location-pills';

/**
 * The company page's Location pills by place (services/places/location-pills):
 * one pill per city whatever its spellings, counts that match what picking
 * the pill finds, and links with a location's text from before still working.
 */

const BENGALURU = 'in.karnataka.bengaluru';
const PUNE = 'in.maharashtra.pune';

describe('pillsOfText', () => {
  it('puts every spelling of a city in one pill', () => {
    expect(pillsOfText('Bangalore')).toEqual([BENGALURU]);
    expect(pillsOfText('Bengaluru, Karnataka')).toEqual([BENGALURU]);
    expect(pillsOfText(' Bengaluru ')).toEqual([BENGALURU]);
  });

  it('counts a neighbourhood in its city and a pincode in its district', () => {
    expect(pillsOfText('Hinjewadi, Pune')).toEqual([PUNE]);
    expect(pillsOfText('Wakad')).toEqual([PUNE]);
    expect(pillsOfText('411057')).toEqual(['in.maharashtra.pune-district']);
  });

  it('gives Delhi one pill, whether written as the territory or the city', () => {
    expect(pillsOfText('Delhi NCR')).toEqual(['in.delhi.delhi']);
    expect(pillsOfText('New Delhi')).toEqual(['in.delhi.delhi']);
    expect(pillsOfText('Connaught Place, New Delhi')).toEqual(['in.delhi.delhi']);
  });

  it('keeps states, several cities, Remote and places abroad', () => {
    expect(pillsOfText('Maharashtra')).toEqual(['in.maharashtra']);
    expect(pillsOfText('Pune / Mumbai')).toEqual([PUNE, 'in.maharashtra.mumbai']);
    expect(pillsOfText('Work from home')).toEqual(['remote']);
    expect([...pillsOfText('Remote, Pune')].sort()).toEqual([PUNE, 'remote']);
    expect(pillsOfText('London, UK')).toEqual(['gb.london']);
  });

  it('gives India only for text that says all of India', () => {
    expect(pillsOfText('Pan India')).toEqual(['in']);
    expect(pillsOfText('Anywhere in India')).toEqual(['in']);
    expect([...pillsOfText('Remote - India')].sort()).toEqual(['in', 'remote']);
    // An Indian address no place answers is no "Pan India" job
    expect(pillsOfText('Xyzzyville, India')).toEqual([]);
    expect(pillsOfText('Client site')).toEqual([]);
    expect(pillsOfText('   ')).toEqual([]);
  });
});

describe('the Location facet and what picking a pill finds', () => {
  const index = locationPillIndex(
    [
      { location: 'Bangalore', count: 3 },
      { location: 'Bengaluru, Karnataka', count: 2 },
      { location: 'Pune', count: 4 },
      { location: 'Client site', count: 1 },
      { location: '', count: 9 },
    ],
    [
      // Counted in Bengaluru too, through its other location
      { id: 'j1', location: 'Pune', additionalLocations: ['Bengaluru'] },
      // Its other location is its own city again: nothing added
      { id: 'j2', location: 'Bangalore', additionalLocations: ['Bengaluru, Karnataka'] },
    ]
  );

  it('counts each place once, whatever its spellings, the most first', () => {
    expect(locationPillFacet(index)).toEqual([
      { value: BENGALURU, count: 6, label: 'Bengaluru' },
      { value: PUNE, count: 4, label: 'Pune' },
      // A location no place answers, as written (no label)
      { value: 'Client site', count: 1 },
    ]);
  });

  it('finds exactly the jobs a pill counts', () => {
    expect(locationPillMatch(index, [BENGALURU])).toEqual({
      locations: ['Bangalore', 'Bengaluru, Karnataka'],
      ids: ['j1'],
    });
    expect(locationPillMatch(index, [PUNE])).toEqual({ locations: ['Pune'], ids: [] });
    expect(locationPillMatch(index, ['Client site'])).toEqual({
      locations: ['Client site'],
      ids: [],
    });
  });

  it("keeps a link with a location's text working, by the places it names", () => {
    const match = locationPillMatch(index, ['Bangalore']);
    expect([...match.locations].sort()).toEqual(['Bangalore', 'Bengaluru, Karnataka']);
    expect(match.ids).toEqual(['j1']);
    // Text no job has and no place answers finds nothing more than itself
    expect(locationPillMatch(index, ['Somewhere else'])).toEqual({
      locations: ['Somewhere else'],
      ids: [],
    });
  });

  it('labels Remote and Pan India', () => {
    const pills = locationPillFacet(
      locationPillIndex(
        [
          { location: 'Remote', count: 2 },
          { location: 'Pan India', count: 1 },
        ],
        []
      )
    );
    expect(pills).toEqual([
      { value: 'remote', count: 2, label: 'Remote' },
      { value: 'in', count: 1, label: 'Pan India' },
    ]);
  });
});
