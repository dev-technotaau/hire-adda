'use client';

import { useCallback, useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
  useUrlState,
  type UrlPatch,
} from '@/hooks/use-url-state';
import { communityAdmin } from '@/services/community-admin.service';
import {
  LIST_SORTS,
  type ListFilters,
  type ListSort,
  type PostStatus,
} from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';

/**
 * One of the panel's lists of posts (docs/community-feed/PLAN.md 6.5). Its
 * search, filters, sort, view and page are in the page's address, so a
 * reload, Back or a shared link opens it the same way.
 */

export type ChosenFilters = Omit<ListFilters, 'status' | 'q' | 'sort' | 'dir'>;

const TEXT = ['publisher', 'label', 'place', 'source'] as const;
const YES_NO = ['media', 'open', 'pinned', 'reported', 'problem'] as const;
const IDS = ['author', 'batch'] as const;
const DAYS = ['from', 'to'] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The filters in an address. Anything that isn't one is left out. */
export function readFilters(params: URLSearchParams): ChosenFilters {
  const found: ChosenFilters = {};
  const type = params.get('type');
  if (type === 'SOCIAL' || type === 'REQUIREMENT') found.type = type;
  for (const key of TEXT) {
    const value = params.get(key)?.trim();
    if (value) found[key] = value;
  }
  for (const key of YES_NO) {
    const value = params.get(key);
    if (value === 'yes' || value === 'no') found[key] = value;
  }
  for (const key of IDS) {
    const value = params.get(key);
    if (value && UUID.test(value)) found[key] = value;
  }
  for (const key of DAYS) {
    const value = params.get(key);
    if (value && DAY.test(value)) found[key] = value;
  }
  return found;
}

const ALL_KEYS = ['type', ...TEXT, ...YES_NO, ...IDS, ...DAYS] as const;

const writeFilters = (filters: ChosenFilters): UrlPatch =>
  Object.fromEntries(ALL_KEYS.map((key) => [key, filters[key] ?? null]));

export type ListView = 'cards' | 'table';

export function usePostList(status: PostStatus) {
  const [search, setSearch, q] = useUrlSearch('q', { resetKeys: ['page'] });
  const [filters, setFilters] = useUrlState<ChosenFilters>({
    read: readFilters,
    write: writeFilters,
  });
  const [sort, setSort] = useUrlServerSort('sort');
  const [view, setView] = useUrlParam<ListView>('view', 'cards', ['cards', 'table']);
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 20);

  /** What the list on screen is of. "Select all" and the export use it too. */
  const query = useMemo<ListFilters>(() => {
    const by = sort && (LIST_SORTS as readonly string[]).includes(sort.sortBy) ? sort : null;
    return {
      ...filters,
      status,
      ...(q ? { q } : {}),
      ...(by ? { sort: by.sortBy as ListSort, dir: by.sortOrder } : {}),
    };
  }, [filters, status, q, sort]);

  const list = useQuery({
    queryKey: [...COMMUNITY_KEYS.lists, query, page, pageSize],
    queryFn: ({ signal }) => communityAdmin.list({ ...query, page, pageSize }, signal),
    // The last page stays up while the next one loads
    placeholderData: keepPreviousData,
    // Someone else may be working on the same posts
    staleTime: 10_000,
  });

  const changeFilters = useCallback(
    (patch: ChosenFilters) => {
      setFilters((now) => ({ ...now, ...patch }));
      setPage(1);
    },
    [setFilters, setPage],
  );
  const clear = useCallback(() => {
    setFilters({});
    setSearch('');
    setPage(1);
  }, [setFilters, setSearch, setPage]);

  const chosen = ALL_KEYS.filter((key) => filters[key] !== undefined).length;
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;

  return {
    status,
    query,
    rows,
    total,
    /** A page past the end shows the last one */
    page: list.data?.page ?? page,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
    setPage,
    setPageSize: (size: number) => {
      setPageSize(size);
      setPage(1);
    },
    search,
    setSearch,
    filters,
    changeFilters,
    clear,
    /** How many filters are set, besides the search */
    chosen,
    /** Something is narrowing the list down */
    narrowed: chosen > 0 || q !== '',
    sort,
    setSort: (next: typeof sort) => {
      setSort(next);
      setPage(1);
    },
    view,
    setView,
    loading: list.isLoading,
    /** The rows on screen are from before the last change of filters or page */
    updating: list.isPlaceholderData,
    error: list.data ? null : list.error,
    refetch: list.refetch,
  };
}

export type PostListState = ReturnType<typeof usePostList>;
