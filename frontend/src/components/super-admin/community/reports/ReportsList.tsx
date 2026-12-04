'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CheckCircle2, RotateCcw, Search, SearchX } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import SearchField from '@/components/ui/SearchField';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { ReportFilters, ReportReason } from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';
import { ListHeader } from '../lists/PostList';
import BlockedList from './BlockedList';
import { REASON_NAMES } from './names';
import ReportCard from './ReportCard';

/**
 * Reports and removal requests (docs/community-feed/PLAN.md 6.9), the
 * oldest open one first. A report's notice opens it on its own.
 */

const STATUSES = ['open', 'handled', 'all'] as const;
type Status = (typeof STATUSES)[number];

const REASONS = Object.keys(REASON_NAMES) as ReportReason[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ReportsList() {
  const [status, setStatus] = useUrlParam<Status>('status', 'open', STATUSES);
  const [reason, setReason] = useUrlParam<ReportReason | ''>('reason', '', ['', ...REASONS]);
  const [search, setSearch, q] = useUrlSearch('q', { resetKeys: ['page'] });
  const [one, setOne] = useUrlParam('report', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 20);
  const single = UUID.test(one) ? one : '';

  const filters: ReportFilters = single
    ? { status: 'all', report: single }
    : { status, ...(reason ? { reason } : {}), ...(q ? { q } : {}) };
  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery({
    queryKey: [...COMMUNITY_KEYS.reports, filters, page, pageSize],
    queryFn: ({ signal }) =>
      communityAdmin.reports({ ...filters, page: single ? 1 : page, pageSize }, signal),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const restart = () => setPage(1);
  const counts = data?.counts;
  const choices: Array<{ value: Status; label: string }> = [
    { value: 'open', label: counts ? `Open (${counts.open.toLocaleString('en-IN')})` : 'Open' },
    {
      value: 'handled',
      label: counts ? `Handled (${counts.handled.toLocaleString('en-IN')})` : 'Handled',
    },
    { value: 'all', label: 'All' },
  ];
  const narrowed = Boolean(reason || q);

  const body = () => {
    if (isLoading) {
      return (
        <div role="status" className="space-y-4">
          <span className="sr-only">Loading reports</span>
          <Skeleton variant="rect" height={180} />
          <Skeleton variant="rect" height={180} />
        </div>
      );
    }
    if (!data) {
      return (
        <Card>
          <div role="alert">
            <EmptyState
              icon={RotateCcw}
              title="The reports couldn’t be loaded"
              description={errorMessage(error, 'Check your connection, then try again.')}
              action={<Button onClick={() => void refetch()}>Try again</Button>}
            />
          </div>
        </Card>
      );
    }
    if (data.rows.length === 0) {
      return (
        <Card>
          {single ? (
            <EmptyState
              icon={SearchX}
              title="This report isn’t there any more"
              description="Its post may have been deleted."
              action={<Button onClick={() => setOne('')}>Show all reports</Button>}
            />
          ) : narrowed ? (
            <EmptyState
              icon={SearchX}
              title="No reports match"
              description="Try other words, or another reason."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setReason('');
                    restart();
                  }}
                >
                  Clear search and reason
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={CheckCircle2}
              title={status === 'open' ? 'No open reports' : 'No reports yet'}
              description="Reports and requests to remove details appear here."
            />
          )}
        </Card>
      );
    }
    return (
      <div
        aria-busy={isPlaceholderData}
        className={cn('space-y-4 transition-opacity', isPlaceholderData && 'opacity-60')}
      >
        <ul className="space-y-4">
          {data.rows.map((report) => (
            <li key={report.id}>
              <ReportCard report={report} />
            </li>
          ))}
        </ul>
        {!single && (
          <Pagination
            currentPage={data.page}
            totalPages={Math.max(1, Math.ceil(data.total / pageSize))}
            totalItems={data.total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              restart();
            }}
          />
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <ListHeader
        title="Reports"
        about="Posts people have reported, and requests to remove their details. Reports don’t hide a post unless Settings says so."
      />
      {single ? (
        <Button variant="outline" className="bg-white" onClick={() => setOne('')}>
          Show all reports
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Which reports"
            className="flex flex-wrap rounded-lg border border-[var(--border)] bg-white p-0.5"
          >
            {choices.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => {
                  setStatus(value);
                  restart();
                }}
                className={cn(
                  'focus-visible:ring-primary/50 min-h-11 rounded-md px-4 text-sm font-semibold tabular-nums focus-visible:ring-2 focus-visible:outline-none sm:min-h-9',
                  status === value
                    ? 'bg-primary text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="w-full min-w-0 sm:w-56">
            <Select
              placeholder="Any reason"
              options={REASONS.map((value) => ({ value, label: REASON_NAMES[value] }))}
              value={reason}
              onChange={(value) => {
                setReason(value as ReportReason | '');
                restart();
              }}
            />
          </div>
          <SearchField
            leftIcon={<Search className="h-4 w-4" />}
            placeholder="CF number or words"
            aria-label="Search reports by post number or words"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            wrapperClassName="min-w-0 flex-1 basis-56"
            className="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border border-[var(--border)] bg-white text-sm text-[var(--text)] focus:ring-2 focus:outline-none"
          />
        </div>
      )}
      {body()}
      {!single && <BlockedList />}
    </div>
  );
}
