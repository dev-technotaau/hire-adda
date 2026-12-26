/**
 * Crawler Log (PLAN.md §5.5): what a search may ask for. Each day's file is read
 * through, so a search covers a week at most.
 */
import { crawlRequestFilterSchema } from '../crawl-requests';

const search = (over: Record<string, unknown>) =>
  crawlRequestFilterSchema.safeParse({
    site: 'acme.in',
    from: '2026-12-20T00:00:00Z',
    to: '2026-12-27T00:00:00Z',
    ...over,
  });

it('takes a site and a week, as the page sends them', () => {
  const found = search({ limit: '100' });
  expect(found.success && found.data).toEqual({
    site: 'acme.in',
    from: new Date('2026-12-20T00:00:00Z'),
    to: new Date('2026-12-27T00:00:00Z'),
    limit: 100,
  });
  // Every site, when none is named
  expect(search({ site: undefined }).success).toBe(true);
});

it.each([
  ['more than a week', { from: '2026-12-19T23:00:00Z' }, 'to'],
  ['an end before its start', { to: '2026-12-01T00:00:00Z' }, 'from'],
  ['a time that isn’t one', { from: 'yesterday' }, 'from'],
  ['too many lines at once', { limit: '5000' }, 'limit'],
])('refuses %s', (_what, over, field) => {
  const refused = search(over);
  expect(refused.success).toBe(false);
  expect(refused.error?.issues[0]?.path).toEqual([field]);
});
