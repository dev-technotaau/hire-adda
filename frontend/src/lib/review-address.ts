import { pageFromQuery, queryValue, type ListQuery } from '@/lib/list-address';
import type { ReviewChip, ReviewSort } from '@/types/review';

/**
 * A company's reviews page's address (5 Dec 2026): the chip, order, page,
 * page size and job title it shows, read the same way by the page's server
 * render and its list (ReviewsClient), so the server's first view is the
 * list's. No 'use client': the server page imports it.
 */

/** Reviews on a page, unless the address asks for another size */
export const REVIEWS_PAGE_SIZE = 10;

const CHIPS: readonly ReviewChip[] = [
  'highly_rated',
  'critically_rated',
  'latest',
  'detailed',
  'work_life_balance',
  'salary',
  'promotions',
  'job_security',
  'skill_development',
  'work_satisfaction',
  'company_culture',
];

const SORTS: readonly ReviewSort[] = [
  'latest',
  'helpful',
  'highest_rated',
  'lowest_rated',
  'most_detailed',
];

export function parseReviewChip(value: string | null | undefined): ReviewChip | undefined {
  return value && CHIPS.includes(value as ReviewChip) ? (value as ReviewChip) : undefined;
}

export function parseReviewSort(value: string | null | undefined): ReviewSort {
  return value && SORTS.includes(value as ReviewSort) ? (value as ReviewSort) : 'latest';
}

/** What a reviews page's address asks the list for */
export interface ReviewListQuery {
  chip?: ReviewChip;
  sort: ReviewSort;
  page: number;
  pageSize: number;
  designation?: string;
  /** A chip, an order, a size or a job title: a view of the page, not a page of its own */
  filtered: boolean;
}

export function reviewListQuery(query: ListQuery): ReviewListQuery {
  const chip = parseReviewChip(queryValue(query, 'chip'));
  const sortAsked = queryValue(query, 'sort');
  const sort = parseReviewSort(sortAsked);
  const limit = queryValue(query, 'limit');
  const pageSize = Math.max(1, Math.floor(Number(limit ?? REVIEWS_PAGE_SIZE)) || REVIEWS_PAGE_SIZE);
  const designation = queryValue(query, 'designation') || undefined;
  return {
    chip,
    sort,
    page: pageFromQuery(query),
    pageSize,
    designation,
    filtered: Boolean(chip || sortAsked || limit || designation),
  };
}

/** The list's request for it: only what the address set */
export function reviewListParams(q: ReviewListQuery): Record<string, string> {
  return {
    page: String(q.page),
    limit: String(q.pageSize),
    sort: q.sort,
    ...(q.chip ? { chip: q.chip } : {}),
    ...(q.designation ? { designation: q.designation } : {}),
  };
}
