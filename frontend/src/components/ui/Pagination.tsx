'use client';

import { useMemo, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import Tooltip from './Tooltip';
import Select from './Select';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems?: number;
  pageSize?: number;
  /**
   * Enables the "per page" selector. The host page owns the state —
   * reset its page to 1 inside this handler.
   */
  onPageSizeChange?: (size: number) => void;
  /** Choices for the per-page selector (default 10/20/50/100). */
  pageSizeOptions?: number[];
  className?: string;
  /**
   * A page's own address (5 Dec 2026). With it, each page number, previous,
   * next, first and last is a real link search engines follow to page 2 and
   * on, while a plain click still changes the page in place (`onPageChange`);
   * a click that opens a tab opens that page. Without it they're buttons, as
   * on the dashboards.
   */
  hrefFor?: (page: number) => string;
}

/** A plain left click, which the page handles in place; any other opens the link as usual */
const inPlace = (e: MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** One control: a link to its page with `hrefFor`, else a button */
function PageControl({
  page,
  disabled = false,
  hrefFor,
  onPageChange,
  className,
  children,
  ...aria
}: {
  page: number;
  disabled?: boolean;
  hrefFor?: (page: number) => string;
  onPageChange: (page: number) => void;
  className: string;
  children: ReactNode;
  'aria-label'?: string;
  'aria-current'?: 'page';
}) {
  if (hrefFor && !disabled && !aria['aria-current']) {
    return (
      <a
        href={hrefFor(page)}
        onClick={(e) => {
          if (!inPlace(e)) return;
          e.preventDefault();
          onPageChange(page);
        }}
        className={className}
        {...aria}
      >
        {children}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onPageChange(page)}
      disabled={disabled}
      className={className}
      {...aria}
    >
      {children}
    </button>
  );
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

function getPageNumbers(currentPage: number, totalPages: number): (number | 'ellipsis')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: (number | 'ellipsis')[] = [1];

  if (currentPage > 3) {
    pages.push('ellipsis');
  }

  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  for (let i = start; i <= end; i++) {
    pages.push(i);
  }

  if (currentPage < totalPages - 2) {
    pages.push('ellipsis');
  }

  pages.push(totalPages);

  return pages;
}

function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  totalItems,
  pageSize,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  className,
  hrefFor,
}: PaginationProps) {
  const pages = useMemo(() => getPageNumbers(currentPage, totalPages), [currentPage, totalPages]);

  // Without a size selector a single page needs no chrome at all. WITH
  // one we must keep rendering it — otherwise picking a large size
  // (1 page) would make the selector vanish with no way back.
  if (totalPages <= 1 && !onPageSizeChange) return null;

  const showingFrom = totalItems && pageSize ? (currentPage - 1) * pageSize + 1 : null;
  const showingTo = totalItems && pageSize ? Math.min(currentPage * pageSize, totalItems) : null;

  // Ensure the current size is always present so the selector never
  // shows a value that isn't in its own option list.
  const sizeOptions =
    pageSize && !pageSizeOptions.includes(pageSize)
      ? [...pageSizeOptions, pageSize].sort((a, b) => a - b)
      : pageSizeOptions;

  return (
    <div
      className={cn(
        // Centered (not right-aligned) so the page controls never sit under the
        // fixed BackToTop button in the bottom-right corner.
        'flex flex-col flex-wrap items-center justify-center gap-x-4 gap-y-3 sm:flex-row',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        {totalItems !== undefined && pageSize && (
          <p className="text-sm text-[var(--text-muted)]">
            Showing <span className="font-medium text-[var(--text)]">{showingFrom}</span>-
            <span className="font-medium text-[var(--text)]">{showingTo}</span> of{' '}
            <span className="font-medium text-[var(--text)]">{totalItems}</span>
          </p>
        )}
        {onPageSizeChange && pageSize && (
          <div className="flex items-center gap-1.5 text-sm whitespace-nowrap text-[var(--text-muted)]">
            Show
            <Select
              size="sm"
              clearable={false}
              className="w-18"
              value={String(pageSize)}
              onChange={(val) => onPageSizeChange(Number(val))}
              options={sizeOptions.map((size) => ({ value: String(size), label: String(size) }))}
            />
            per page
          </div>
        )}
      </div>
      {totalPages > 1 && (
        <nav
          // A phone: first/last and the pages either side of the current one
          // drop out (1 … 5 … 42), and the row wraps as a last resort; the
          // full row from sm up, as before
          className="flex flex-wrap items-center justify-center gap-1"
          aria-label="Pagination"
        >
          <Tooltip content="First page" className="hidden sm:flex">
            <PageControl
              page={1}
              disabled={currentPage === 1}
              hrefFor={hrefFor}
              onPageChange={onPageChange}
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-lg text-sm transition-colors duration-200 sm:h-9 sm:w-9',
                'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
              aria-label="First page"
            >
              <ChevronsLeft className="h-4 w-4" />
            </PageControl>
          </Tooltip>
          <Tooltip content="Previous page">
            <PageControl
              page={currentPage - 1}
              disabled={currentPage === 1}
              hrefFor={hrefFor}
              onPageChange={onPageChange}
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-lg text-sm transition-colors duration-200 sm:h-9 sm:w-9',
                'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </PageControl>
          </Tooltip>

          {pages.map((page, index) => {
            if (page === 'ellipsis') {
              return (
                <span
                  key={`ellipsis-${index}`}
                  className="inline-flex h-8 w-6 items-center justify-center text-sm text-[var(--text-muted)] sm:h-9 sm:w-9"
                >
                  ...
                </span>
              );
            }

            const isActive = page === currentPage;
            const neighbour = totalPages > 7 && !isActive && page !== 1 && page !== totalPages;
            return (
              <Tooltip
                key={page}
                content={`Go to page ${page}`}
                className={neighbour ? 'hidden sm:flex' : undefined}
              >
                <PageControl
                  page={page}
                  hrefFor={hrefFor}
                  onPageChange={onPageChange}
                  className={cn(
                    'inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-1 text-sm font-medium transition-colors duration-200 sm:h-9 sm:min-w-9',
                    isActive
                      ? 'bg-primary text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                  )}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {page}
                </PageControl>
              </Tooltip>
            );
          })}

          <Tooltip content="Next page">
            <PageControl
              page={currentPage + 1}
              disabled={currentPage === totalPages}
              hrefFor={hrefFor}
              onPageChange={onPageChange}
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-lg text-sm transition-colors duration-200 sm:h-9 sm:w-9',
                'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </PageControl>
          </Tooltip>
          <Tooltip content="Last page" className="hidden sm:flex">
            <PageControl
              page={totalPages}
              disabled={currentPage === totalPages}
              hrefFor={hrefFor}
              onPageChange={onPageChange}
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-lg text-sm transition-colors duration-200 sm:h-9 sm:w-9',
                'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
              aria-label="Last page"
            >
              <ChevronsRight className="h-4 w-4" />
            </PageControl>
          </Tooltip>
        </nav>
      )}
    </div>
  );
}

Pagination.displayName = 'Pagination';

export default Pagination;
