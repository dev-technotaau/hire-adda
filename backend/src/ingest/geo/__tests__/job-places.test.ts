/**
 * A job's places for its JobPosting addresses (ingest/geo/india-places.ts
 * jobPlacesOf): every city it names once, its location and its other
 * locations, each part read whole so a town's state still tells which town.
 */
import { jobPlacesOf } from '../india-places';

describe('jobPlacesOf', () => {
  it('reads the city and its state', () => {
    expect(jobPlacesOf('Bengaluru, Karnataka')).toEqual([
      { city: 'Bengaluru', state: 'Karnataka' },
    ]);
  });

  it('lists every city a job names, each once', () => {
    expect(jobPlacesOf('Mumbai / Pune', ['Pune, Maharashtra', 'Hyderabad, Telangana'])).toEqual([
      { city: 'Mumbai', state: 'Maharashtra' },
      { city: 'Pune', state: 'Maharashtra' },
      { city: 'Hyderabad', state: 'Telangana' },
    ]);
  });

  it('gives only a state when no city is named', () => {
    expect(jobPlacesOf('Maharashtra')).toEqual([{ city: null, state: 'Maharashtra' }]);
  });

  it('names no place for a remote job or the whole country', () => {
    expect(jobPlacesOf('Remote (India)')).toEqual([]);
    expect(jobPlacesOf('India')).toEqual([]);
    expect(jobPlacesOf(null)).toEqual([]);
  });
});
