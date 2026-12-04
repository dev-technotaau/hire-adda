'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import { errorMessage } from '@/lib/api';
import { communityAdmin } from '@/services/community-admin.service';
import { COMMUNITY_KEYS } from '../keys';
import ReportCard from './ReportCard';

/** A post's reports, on its details page (docs/community-feed/PLAN.md 6.1). */
export default function PostReports({ postId }: { postId: string }) {
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...COMMUNITY_KEYS.reports, 'post', postId, page],
    queryFn: ({ signal }) =>
      communityAdmin.reports({ status: 'all', post: postId, page, pageSize: 10 }, signal),
    placeholderData: keepPreviousData,
  });

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading the reports">
        <Skeleton variant="text" lines={3} />
      </div>
    );
  }
  if (!data) {
    return (
      <div role="alert" className="space-y-3 text-sm text-[var(--text-secondary)]">
        <p>{errorMessage(error, 'The reports couldn’t be loaded.')}</p>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<RotateCcw className="h-4 w-4" />}
          onClick={() => void refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (data.total === 0) {
    return <p className="text-sm text-[var(--text-secondary)]">Nobody has reported this post.</p>;
  }
  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {data.rows.map((report) => (
          <li key={report.id} className="min-w-0">
            <ReportCard report={report} withPost={false} />
          </li>
        ))}
      </ul>
      <Pagination
        currentPage={data.page}
        totalPages={Math.ceil(data.total / data.pageSize)}
        onPageChange={setPage}
        totalItems={data.total}
        pageSize={data.pageSize}
      />
    </div>
  );
}
