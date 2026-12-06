/**
 * @jest-environment node
 */
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { getQueryClient } from '../query-client';

/**
 * A server render leaves no timer behind (lib/query-client.ts). Each TanStack
 * gc timer a render started kept that render in memory until it fired, up to
 * an hour later, and the frontend pods ran out of memory (6 Dec 2026).
 */

const HOUR = 60 * 60 * 1000;

/** Queries as the app's hooks make them: their own gcTime, page data, off */
function Page() {
  useQuery({ queryKey: ['an-hour'], queryFn: () => Promise.resolve(1), gcTime: HOUR });
  useQuery({
    queryKey: ['page-data'],
    queryFn: () => Promise.resolve([1]),
    initialData: [1, 2, 3],
    gcTime: HOUR / 2,
  });
  useQuery({ queryKey: ['off'], queryFn: () => Promise.resolve(1), enabled: false, gcTime: 300_000 });
  useMutation({ mutationFn: () => Promise.resolve(1), gcTime: HOUR });
  return <p>page</p>;
}

const render = (client: QueryClient) =>
  renderToString(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );

describe('the server query client', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('is a new client for every render', () => {
    expect(getQueryClient()).not.toBe(getQueryClient());
  });

  it('leaves no timer behind after a render, whatever gcTime a query names', () => {
    const client = getQueryClient();
    expect(render(client)).toContain('page');

    expect(jest.getTimerCount()).toBe(0);
    const queries = client.getQueryCache().getAll();
    expect(queries.map((q) => q.queryKey[0]).sort()).toEqual(['an-hour', 'off', 'page-data']);
    for (const query of queries) expect(query.gcTime).toBe(Infinity);
  });

  it('is what stops it: a plain client leaves one timer per query', () => {
    render(new QueryClient());
    expect(jest.getTimerCount()).toBe(3);
  });

  it('starts no timer for a mutation either', () => {
    const client = getQueryClient();
    client.getMutationCache().build(client, { mutationFn: () => Promise.resolve(1), gcTime: HOUR });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps every other option as the query set it', () => {
    const options = getQueryClient().defaultQueryOptions({
      queryKey: ['k'],
      staleTime: 1000,
      gcTime: HOUR,
    });
    expect(options).toMatchObject({ queryKey: ['k'], staleTime: 1000, gcTime: Infinity });
    expect(typeof options.retry).toBe('function');
  });
});
