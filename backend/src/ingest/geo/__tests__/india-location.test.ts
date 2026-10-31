/**
 * India location detection (ingest/geo/india-location.ts): the filter every
 * external-job source and the census share. The cases are the ones feeds
 * actually send — ISO codes, state codes that collide with US ones, remote
 * jobs, multi-location strings, and same-named places abroad.
 */
import {
  indiaHubOf,
  isIndiaCountry,
  isIndiaJob,
  isIndiaLocationText,
  placeVerdict,
} from '../india-location';

describe('isIndiaLocationText', () => {
  it.each([
    'Bengaluru',
    'Bangalore, Karnataka, India',
    'Chennai, TN',
    'Gurgaon, HR',
    'Hyderabad, TG',
    'Panaji, GA',
    'Bhubaneswar, OR',
    'Mumbai, Maharashtra, IN',
    'Remote - India',
    'India (Remote)',
    'Pan India',
    'London; Bengaluru',
    'IND Bangalore',
    'Mohali, Punjab',
    'New Delhi',
    'Bhimavaram',
  ])('treats %s as India', (text) => {
    expect(isIndiaLocationText(text)).toBe(true);
  });

  it.each([
    'Remote',
    'Hybrid',
    'Arlington, Virginia, United States; Pittsburgh, Pennsylvania, United States; Remote',
    'Hyderabad, Sindh, Pakistan',
    'Lahore, Punjab',
    'Delhi, NY',
    'Salem, Oregon',
    'Salem, OR',
    'Atlanta, GA',
    'Portland, OR',
    'Indianapolis, IN',
    'Kochi, Japan',
    'Surat Thani, Thailand',
    'Kota Kinabalu',
    'Dubai, UAE',
    'Singapore',
    'San Francisco, CA',
  ])('does not treat %s as India', (text) => {
    expect(isIndiaLocationText(text)).toBe(false);
  });

  it('is false for empty input', () => {
    expect(isIndiaLocationText('')).toBe(false);
    expect(isIndiaLocationText(null)).toBe(false);
  });
});

describe('isIndiaCountry', () => {
  it('accepts ISO codes and the name', () => {
    expect(isIndiaCountry('IN')).toBe(true);
    expect(isIndiaCountry('ind')).toBe(true);
    expect(isIndiaCountry('India')).toBe(true);
    expect(isIndiaCountry('US')).toBe(false);
    expect(isIndiaCountry(undefined)).toBe(false);
  });
});

describe('isIndiaJob', () => {
  it('trusts a country code, then any location', () => {
    expect(isIndiaJob({ countries: ['IN'] })).toBe(true);
    // Lever: a Dubai-led job that also lists Noida
    expect(isIndiaJob({ countries: ['AE'], texts: ['Dubai', 'Noida, Uttar Pradesh'] })).toBe(true);
    expect(isIndiaJob({ countries: ['US'], texts: ['Austin, TX'] })).toBe(false);
  });
});

describe('indiaHubOf', () => {
  it('names the hub in one spelling', () => {
    expect(indiaHubOf('Bangalore, KA')).toBe('Bengaluru');
    expect(indiaHubOf('Gurgaon, HR')).toBe('Gurugram');
    expect(indiaHubOf('London; Navi Mumbai')).toBe('Navi Mumbai');
    expect(indiaHubOf('Austin, TX')).toBeUndefined();
  });
});

describe('placeVerdict', () => {
  it.each([
    'Bangalore India',
    'Bengaluru',
    'IN KA BENGALURU NORTHGATE Sy No',
    'Noida',
    'Chennai TN',
  ])('reads %s as India', (text) => {
    expect(placeVerdict(text)).toBe('india');
  });

  it.each([
    'San Jose California US',
    'Minato Japan',
    'Krakow Poland',
    'US CT EAST HARTFORD ETC 400 Main St',
    'CA QC LONGUEUIL J01',
    'Boise ID Main Site',
    'Burlington NC',
    'Remote US',
    'Indianapolis Indiana United States',
  ])('is sure %s is elsewhere', (text) => {
    expect(placeVerdict(text)).toBe('elsewhere');
  });

  // These jobs get their pages read, so an Indian one is never lost to a guess.
  it.each([
    'Remote',
    'Multiple Locations',
    'Greenville',
    'Shanghai',
    'Bagmane Tech Park',
    'Sanand IN',
    'Salem TN',
    'IT Park Phase 2',
    '',
  ])('leaves %s unclear', (text) => {
    expect(placeVerdict(text)).toBe('unclear');
  });

  it('leaves no location at all unclear', () => {
    expect(placeVerdict(null)).toBe('unclear');
  });
});
