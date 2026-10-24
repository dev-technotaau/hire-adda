'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, Clock, ExternalLink, Globe, MapPin } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { QUERY_KEYS } from '@/constants/config';
import { formatRelativeDate } from '@/lib/utils';
import {
  externalJobsService,
  type ExternalApplication,
  type ExternalApplyStatus,
} from '@/services/external-jobs.service';
import type { ApiError } from '@/types/api';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';

/**
 * "Applied elsewhere" (external-jobs-free-routes-scope.md §3.9, task 2.8):
 * jobs from other sources the candidate opened, and whether they applied on
 * the employer's site. Hire Adda never sees those applications, so the
 * candidate's own answer is the record.
 */

export const EXTERNAL_APPLICATIONS_KEY = ['external-applications'] as const;

const FILTERS = [
  { value: '', label: 'Every job I opened' },
  { value: 'APPLIED', label: 'Applied' },
  { value: 'CLICKED', label: 'Not answered yet' },
  { value: 'NOT_APPLIED', label: 'Didn’t apply' },
];

export default function ExternalApplicationsList() {
  const [status, setStatus] = useState<ExternalApplyStatus | ''>('');
  const queryClient = useQueryClient();

  const list = useInfiniteQuery({
    queryKey: [...EXTERNAL_APPLICATIONS_KEY, 'list', status],
    queryFn: ({ pageParam }) =>
      externalJobsService.applications({
        status: status || undefined,
        limit: 20,
        cursor: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const mark = useMutation({
    mutationFn: ({ jobId, answer }: { jobId: string; answer: 'APPLIED' | 'NOT_APPLIED' }) =>
      externalJobsService.markApplication(jobId, answer),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EXTERNAL_APPLICATIONS_KEY });
      // The "Applied" badges include jobs applied to on the employer's site.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.APPLIED });
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Couldn’t save that'),
  });

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[var(--text-muted)]">
          Jobs from other sites that you opened from Hire Adda. You apply for these on the
          employer&apos;s site, so tell us how it went.
        </p>
        <Select
          options={FILTERS}
          value={status}
          onChange={(v) => setStatus(v as ExternalApplyStatus | '')}
          clearable={false}
          className="sm:w-56"
        />
      </div>

      {list.isLoading ? (
        Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <Skeleton variant="card" />
          </Card>
        ))
      ) : list.isError ? (
        <Card>
          <EmptyState
            icon={Globe}
            title="Couldn’t load these jobs"
            action={
              <Button size="sm" variant="outline" onClick={() => list.refetch()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Globe}
            title={status ? 'Nothing here' : 'No jobs from other sites yet'}
            description="When you apply for a job on an employer's own site, it shows up here."
            action={
              <Link href={ROUTES.CANDIDATE.JOBS}>
                <Button size="sm">Browse jobs</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          {items.map((app) => (
            <ExternalApplicationRow
              key={app.id}
              app={app}
              busy={mark.isPending && mark.variables?.jobId === app.jobPostId}
              onAnswer={(answer) => mark.mutate({ jobId: app.jobPostId, answer })}
            />
          ))}
          {list.hasNextPage && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                isLoading={list.isFetchingNextPage}
                onClick={() => list.fetchNextPage()}
              >
                Show more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ExternalApplicationRow({
  app,
  busy,
  onAnswer,
}: {
  app: ExternalApplication;
  busy: boolean;
  onAnswer: (answer: 'APPLIED' | 'NOT_APPLIED') => void;
}) {
  const job = app.jobPost;
  const open = job.status === 'OPEN';
  return (
    <Card className="transition-shadow hover:shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
            {job.company?.logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- logos come from any host
              <img
                src={job.company.logo}
                alt={job.company.companyName}
                className="h-9 w-9 rounded-md object-contain"
              />
            ) : (
              <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
            )}
          </div>
          <div className="min-w-0">
            <Link
              href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
              className="hover:text-primary font-medium text-[var(--text)] transition-colors"
            >
              {job.title}
            </Link>
            <p className="text-sm text-[var(--text-muted)]">
              {job.company?.companyName}
              {job.source?.displayName ? ` · via ${job.source.displayName}` : ''}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              {job.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3 w-3" /> {job.location}
                </span>
              )}
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" /> Opened {formatRelativeDate(app.firstClickAt)}
              </span>
              {!open && <Badge size="sm">Closed</Badge>}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {app.status === 'APPLIED' ? (
            <>
              <Badge variant="success">Applied on site</Badge>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onAnswer('NOT_APPLIED')}
              >
                I didn&apos;t apply
              </Button>
            </>
          ) : app.status === 'NOT_APPLIED' ? (
            <>
              <Badge variant="neutral">Didn&apos;t apply</Badge>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onAnswer('APPLIED')}>
                I applied after all
              </Button>
            </>
          ) : (
            <>
              <span className="text-sm text-[var(--text-secondary)]">Did you apply?</span>
              <Button size="sm" isLoading={busy} onClick={() => onAnswer('APPLIED')}>
                Yes
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => onAnswer('NOT_APPLIED')}
              >
                No
              </Button>
            </>
          )}
          {open && app.status !== 'APPLIED' && (
            <ExternalApplyLink
              jobId={job.id}
              surface="other"
              source={job.source?.displayName}
              className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              Open again <ExternalLink className="h-3.5 w-3.5" />
            </ExternalApplyLink>
          )}
        </div>
      </div>
    </Card>
  );
}
