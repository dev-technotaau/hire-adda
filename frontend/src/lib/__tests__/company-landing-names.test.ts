/**
 * Company landing pages' addresses and names (19 Nov 2026): every name has an
 * address, a plain name keeps the one it always had, and a page finds the
 * name with punctuation its address stands for ("oil-and-energy" is "Oil &
 * Energy"), so its companies show and it can be listed.
 */
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));

import { industryForAddress, nameToAddress, placeForAddress } from '@/lib/company-landing-names';

const fetchMock = jest.fn();
let industries: Array<{ value: string; label: string; count: number }> = [];
let places: Array<{ name: string; count: number }> = [];

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/public/companies/industries')) {
      return { ok: true, status: 200, json: async () => ({ data: { items: industries } }) };
    }
    if (url.includes('/public/sitemap/company-landings')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { cities: places, regions: [] } }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  industries = [];
  places = [];
});

/** The rule company landing addresses had until 19 Nov 2026 (plain names only) */
const oldAddress = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '-');

describe('nameToAddress', () => {
  it.each([
    ['Oil & Energy', 'oil-and-energy'],
    ['E-Learning', 'e-learning'],
    ['Electrical/Electronic Manufacturing', 'electrical-electronic-manufacturing'],
    ['Health, Wellness and Fitness', 'health-wellness-and-fitness'],
    ['Bhubaneswar, Odisha', 'bhubaneswar-odisha'],
    ['Café Coffee Day', 'cafe-coffee-day'],
  ])('gives "%s" an address: %s', (name, address) => {
    expect(nameToAddress(name)).toBe(address);
  });

  it('keeps the address every plain name always had', () => {
    for (const name of [
      'Software Development',
      'Pune District',
      'Maharashtra',
      'IT Services',
      ' Delhi NCR ',
    ]) {
      expect(nameToAddress(name)).toBe(oldAddress(name));
    }
  });

  it('has none for a name with nothing to address it by', () => {
    expect(nameToAddress(' & ')).toBeNull();
    expect(nameToAddress('भारत')).toBeNull();
  });
});

describe('industryForAddress', () => {
  it('finds an industry with punctuation as companies give it', async () => {
    industries = [{ value: 'Oil & Energy', label: 'Oil & Energy', count: 2 }];
    await expect(industryForAddress('oil-and-energy')).resolves.toEqual({
      label: 'Oil & Energy',
      filter: 'Oil & Energy',
    });
  });

  it('leaves an industry that reads back from its address as it was', async () => {
    industries = [{ value: 'software development', label: 'Software development', count: 9 }];
    await expect(industryForAddress('software-development')).resolves.toEqual({
      label: 'Software Development',
      filter: 'Software Development',
    });
  });

  it('asks for every name at one address: "E-Learning" and "E Learning" are one page', async () => {
    industries = [
      { value: 'E Learning', label: 'E Learning', count: 3 },
      { value: 'E-Learning', label: 'E-Learning', count: 2 },
    ];
    await expect(industryForAddress('e-learning')).resolves.toEqual({
      label: 'E Learning',
      filter: 'E Learning|E-Learning',
    });
  });

  it('stays as it was when the list cannot be read', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(industryForAddress('oil-and-energy')).resolves.toEqual({
      label: 'Oil and Energy',
      filter: 'Oil and Energy',
    });
  });
});

describe('placeForAddress', () => {
  it('finds a place only a spelling with punctuation has, the spelling most companies give', async () => {
    places = [
      { name: 'Bhubaneswar, Odisha', count: 2 },
      { name: 'Bhubaneswar,Odisha', count: 1 },
    ];
    await expect(placeForAddress('bhubaneswar-odisha')).resolves.toEqual({
      label: 'Bhubaneswar, Odisha',
      filter: 'Bhubaneswar, Odisha',
    });
  });

  it('leaves a place a name reads back from as it was', async () => {
    places = [
      { name: 'Pune District', count: 30 },
      { name: 'Pune, District', count: 1 },
    ];
    await expect(placeForAddress('pune-district')).resolves.toEqual({
      label: 'Pune District',
      filter: 'Pune District',
    });
  });

  it('reads the place names as the sitemap does, with the server-render headers', async () => {
    await placeForAddress('pune');
    const call = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/public/sitemap/company-landings'),
    );
    expect((call?.[1] as RequestInit & { next?: { revalidate?: number } })?.next?.revalidate).toBe(
      600,
    );
  });
});
