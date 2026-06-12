import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  page: number;
  pageSize: number;
  total: number;
  onChange: (next: number) => void;
  /** Enables the per-page selector — reset page to 1 in this handler. */
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export default function Pagination({
  page,
  pageSize,
  total,
  onChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
}: Props) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const sizeOptions = pageSizeOptions.includes(pageSize)
    ? pageSizeOptions
    : [...pageSizeOptions, pageSize].sort((a, b) => a - b);

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-[var(--border)] px-1 pt-4 sm:flex-row">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-xs text-[var(--text-secondary)]">
          Showing <strong>{start}</strong>–<strong>{end}</strong> of <strong>{total}</strong>
        </p>
        {onPageSizeChange && (
          <label className="flex items-center gap-1.5 text-xs whitespace-nowrap text-[var(--text-secondary)]">
            Show
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="focus:border-primary h-7 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 text-xs text-[var(--text)] transition-colors outline-none"
              aria-label="Items per page"
            >
              {sizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            per page
          </label>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-secondary)] disabled:opacity-40 disabled:hover:bg-transparent"
          aria-label="Previous page"
        >
          <ChevronLeft size={14} /> Previous
        </button>
        <span className="px-2 text-xs text-[var(--text-secondary)]">
          Page {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-secondary)] disabled:opacity-40 disabled:hover:bg-transparent"
          aria-label="Next page"
        >
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
