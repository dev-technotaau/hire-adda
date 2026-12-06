import { getQueryClient } from '../query-client';

/**
 * In the browser the page keeps one query client, and a query keeps its own
 * gcTime (only the server's client never times anything:
 * query-client.server.test.tsx).
 */
describe('the browser query client', () => {
  it('is one client for the whole page', () => {
    expect(getQueryClient()).toBe(getQueryClient());
  });

  it("keeps a query's own gcTime", () => {
    const options = getQueryClient().defaultQueryOptions({ queryKey: ['k'], gcTime: 60_000 });
    expect(options.gcTime).toBe(60_000);
  });

  it("keeps a mutation's own gcTime", () => {
    expect(getQueryClient().defaultMutationOptions({ gcTime: 60_000 }).gcTime).toBe(60_000);
  });
});
