/**
 * The public lists' addresses (lib/list-address.ts, 5 Dec 2026): what a list
 * reads from its address, the address search engines credit for each page,
 * and a list's server view (its first view in the page's HTML).
 */
import {
  COMPANY_FILTER_KEYS,
  filtersFromQuery,
  JOB_FILTER_KEYS,
  lastListPage,
  listCanonical,
  listNeighbours,
  listPageHref,
  pageFromQuery,
  pagedListMeta,
  readListView,
  sameFilters,
} from '../list-address';

describe('reading an address', () => {
  it('takes the list’s own filters, the first of repeated ones, and nothing empty', () => {
    expect(
      filtersFromQuery(
        { q: 'sales', location: ['Pune', 'Mumbai'], utm_source: 'x', workMode: '' },
        JOB_FILTER_KEYS,
      ),
    ).toEqual({ q: 'sales', location: 'Pune' });
    expect(
      filtersFromQuery(new URLSearchParams('industry=IT&page=2'), COMPANY_FILTER_KEYS),
    ).toEqual({ industry: 'IT' });
  });

  it('reads the page as a whole number from 1, whatever the address says', () => {
    expect(pageFromQuery({ page: '3' })).toBe(3);
    expect(pageFromQuery({ page: '2.7' })).toBe(2);
    expect(pageFromQuery({ page: '-4' })).toBe(1);
    expect(pageFromQuery({ page: 'abc' })).toBe(1);
    expect(pageFromQuery(null)).toBe(1);
  });

  it('compares filters whatever their order', () => {
    expect(sameFilters({ a: '1', b: '2' }, { b: '2', a: '1' })).toBe(true);
    expect(sameFilters({ a: '1' }, { a: '1', b: '2' })).toBe(false);
  });
});

describe('the address search engines credit', () => {
  it('is each page’s own from page 2 on', () => {
    expect(listCanonical('/jobs', {}, JOB_FILTER_KEYS)).toBe('/jobs');
    expect(listCanonical('/jobs', { page: '1' }, JOB_FILTER_KEYS)).toBe('/jobs');
    expect(listCanonical('/jobs', { page: '4' }, JOB_FILTER_KEYS)).toBe('/jobs?page=4');
    expect(listPageHref('/jobs/in/pune', 2)).toBe('/jobs/in/pune?page=2');
  });

  it('is the list for a filtered or searched view, on any page', () => {
    expect(listCanonical('/jobs', { location: 'Pune', page: '3' }, JOB_FILTER_KEYS)).toBe('/jobs');
    expect(listCanonical('/jobs', { q: 'driver' }, JOB_FILTER_KEYS)).toBe('/jobs');
  });

  it('says which page it is from page 2 on', () => {
    expect(
      pagedListMeta(
        { page: 3, lastPage: 12, pageUrl: '/jobs?page=3', filtered: false },
        { title: 'Jobs', description: 'All jobs.' },
      ),
    ).toEqual({
      title: 'Jobs — Page 3 of 12',
      description: 'Page 3 of 12: All jobs.',
      url: '/jobs?page=3',
    });
    expect(
      pagedListMeta(
        { page: 1, lastPage: 12, pageUrl: '/jobs', filtered: false },
        { title: 'Jobs', description: 'All jobs.' },
      ),
    ).toEqual({ title: 'Jobs', description: 'All jobs.', url: '/jobs' });
  });
});

describe('a list’s last page', () => {
  it('counts pages, at least one, never past the search engine’s window', () => {
    expect(lastListPage({ total: 0 }, 20)).toBe(1);
    expect(lastListPage({ total: 41 }, 20)).toBe(3);
    expect(lastListPage({ total: 40_604, maxPage: 500 }, 20)).toBe(500);
  });

  it('is the window’s last page when a page past it was asked for', () => {
    expect(lastListPage({ total: 0, maxPage: 500, cursorRequired: true }, 20)).toBe(500);
  });
});

describe('a list’s server view', () => {
  const answer = (total: number) => ({
    items: [],
    pagination: { page: 1, limit: 20, total },
  });

  it('fetches the page with the landing’s filters, then the address’s', async () => {
    const fetchPage = jest.fn(async () => answer(95));
    const view = await readListView({
      preset: { location: 'Pune' },
      query: { page: '2' },
      keys: JOB_FILTER_KEYS,
      canonical: '/jobs/in/pune',
      pageSize: 20,
      fetchPage,
    });
    expect(fetchPage).toHaveBeenCalledWith({ location: 'Pune' }, 2);
    expect(view).toMatchObject({
      page: 2,
      filtered: false,
      lastPage: 5,
      pageUrl: '/jobs/in/pune?page=2',
      missing: false,
    });
    expect(view.initialResults).toEqual({
      filters: { location: 'Pune' },
      page: 2,
      result: answer(95),
    });
    expect(listNeighbours(view, '/jobs/in/pune')).toEqual({
      prev: '/jobs/in/pune',
      next: '/jobs/in/pune?page=3',
    });
  });

  it('leaves a search by words to the browser (a guest’s is capped there)', async () => {
    const fetchPage = jest.fn();
    const view = await readListView({
      preset: {},
      query: { q: 'sales manager' },
      keys: JOB_FILTER_KEYS,
      canonical: '/jobs',
      pageSize: 20,
      fetchPage,
    });
    expect(fetchPage).not.toHaveBeenCalled();
    expect(view).toMatchObject({ list: null, filtered: true, pageUrl: '/jobs', missing: false });
    expect(view.initialResults).toBeUndefined();
    expect(listNeighbours(view, '/jobs')).toEqual({});
  });

  it('is no page past the list’s own end, and a filtered view goes to its last itself', async () => {
    const own = await readListView({
      preset: {},
      query: { page: '9' },
      keys: JOB_FILTER_KEYS,
      canonical: '/jobs',
      pageSize: 20,
      fetchPage: async () => answer(41),
    });
    expect(own.missing).toBe(true);
    const filtered = await readListView({
      preset: {},
      query: { page: '9', workMode: 'REMOTE' },
      keys: JOB_FILTER_KEYS,
      canonical: '/jobs',
      pageSize: 20,
      fetchPage: async () => answer(41),
    });
    expect(filtered.missing).toBe(false);
    expect(filtered.initialResults).toBeUndefined();
  });

  it('renders without a first view when the list can’t be read', async () => {
    const view = await readListView({
      preset: {},
      query: { page: '2' },
      keys: JOB_FILTER_KEYS,
      canonical: '/jobs',
      pageSize: 20,
      fetchPage: async () => null,
    });
    expect(view).toMatchObject({ list: null, lastPage: null, missing: false });
    expect(view.initialResults).toBeUndefined();
  });
});
