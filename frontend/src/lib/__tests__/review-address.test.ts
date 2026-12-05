/**
 * A company's reviews page's address (lib/review-address.ts, 5 Dec 2026),
 * read the same way by its server render and its list.
 */
import { REVIEWS_PAGE_SIZE, reviewListParams, reviewListQuery } from '../review-address';

describe('the reviews page’s address', () => {
  it('is the latest reviews, page 1, ten a page, by default: the page’s own view', () => {
    expect(reviewListQuery({})).toEqual({
      chip: undefined,
      sort: 'latest',
      page: 1,
      pageSize: REVIEWS_PAGE_SIZE,
      designation: undefined,
      filtered: false,
    });
  });

  it('keeps a page number its own page', () => {
    expect(reviewListQuery({ page: '3' })).toMatchObject({ page: 3, filtered: false });
  });

  it('is a view of the page with a chip, an order, a size or a job title', () => {
    expect(reviewListQuery({ chip: 'salary' }).filtered).toBe(true);
    expect(reviewListQuery({ sort: 'helpful' })).toMatchObject({ sort: 'helpful', filtered: true });
    expect(reviewListQuery({ limit: '20' })).toMatchObject({ pageSize: 20, filtered: true });
    expect(reviewListQuery({ designation: 'Engineer' }).filtered).toBe(true);
  });

  it('ignores what it doesn’t know', () => {
    expect(reviewListQuery({ chip: 'nope', sort: 'random', page: 'x' })).toMatchObject({
      chip: undefined,
      sort: 'latest',
      page: 1,
    });
  });

  it('asks the list for only what the address set', () => {
    expect(reviewListParams(reviewListQuery({ page: '2', chip: 'salary' }))).toEqual({
      page: '2',
      limit: '10',
      sort: 'latest',
      chip: 'salary',
    });
  });
});
