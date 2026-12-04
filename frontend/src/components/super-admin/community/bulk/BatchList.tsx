'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FolderInput, Layers, ListChecks, Plus, RotateCcw, Send } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { useUrlNumber } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { dateTimeLabel } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityBulk } from '@/services/community-bulk.service';
import type { BatchRow } from '@/types/community-bulk';
import { ListHeader } from '../lists/PostList';
import { BATCH_STATUS, resultText } from './names';
import Samples from './Samples';
import { batchesKey } from './use-batch';

/** Bulk Post (docs/community-feed/PLAN.md 6.7): start a batch, and every past one. */

const PAGE_SIZE = 10;

const STEPS = [
  {
    icon: FolderInput,
    title: 'Add files, messages or pictures',
    about:
      'Excel, CSV, Word, PDF and text files, a chat exported from WhatsApp, pasted messages, or pictures.',
  },
  {
    icon: ListChecks,
    title: 'Check the posts',
    about: 'Each one is filled in for you. Fix or change any of them, and leave some out.',
  },
  {
    icon: Send,
    title: 'Post them',
    about: 'Publish them now, save them as drafts, or schedule them. You can undo a batch later.',
  },
];

function Row({ batch }: { batch: BatchRow }) {
  const id = useId();
  const { label, tone } = BATCH_STATUS[batch.status];
  const result = resultText(batch);
  return (
    <li>
      <article
        aria-labelledby={id}
        className="relative rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm transition-colors hover:border-[var(--border-hover)]"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h3 id={id} className="min-w-0 flex-1 basis-48 font-semibold text-[var(--text)]">
            <Link
              href={ROUTES.SUPER_ADMIN.COMMUNITY.BATCH(batch.id)}
              className="focus-visible:ring-primary/50 focus-visible:after:ring-primary/50 rounded-sm [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-xl hover:underline focus-visible:outline-none focus-visible:after:ring-2"
            >
              {batch.name}
            </Link>
          </h3>
          <Badge variant={tone}>{label}</Badge>
        </div>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {[
            `Started ${dateTimeLabel(batch.createdAt)}${
              batch.createdBy ? ` by ${batch.createdBy.name}` : ''
            }`,
            result,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </article>
    </li>
  );
}

export default function BatchList() {
  const router = useRouter();
  const heading = useId();
  const [page, setPage] = useUrlNumber('page', 1);
  const [starting, setStarting] = useState(false);
  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: [...batchesKey, page],
    queryFn: () => communityBulk.list(page, PAGE_SIZE),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const start = async () => {
    setStarting(true);
    try {
      const { id } = await communityBulk.start();
      router.push(ROUTES.SUPER_ADMIN.COMMUNITY.BATCH(id));
    } catch (err) {
      setStarting(false);
      showToast.error(errorMessage(err, 'A batch couldn’t be started. Please try again.'));
    }
  };

  return (
    <div className="space-y-6">
      <ListHeader
        title="Bulk Post"
        about="Make up to 500 posts at once, from files, messages or pictures you already have."
      >
        <Button
          isLoading={starting}
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => void start()}
        >
          Start a batch
        </Button>
      </ListHeader>

      <Card>
        <ol className="grid gap-5 md:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, about }, i) => (
            <li key={title} className="flex gap-3">
              <span className="text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {i + 1}. {title}
                </h2>
                <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{about}</p>
              </div>
            </li>
          ))}
        </ol>
        <Samples className="mt-5 border-t border-[var(--border)] pt-4" />
      </Card>

      <section aria-labelledby={heading} className="space-y-3">
        <h2 id={heading} className="text-lg font-semibold text-[var(--text)]">
          Batches
        </h2>
        {!data && !error ? (
          <div role="status" className="space-y-3">
            <span className="sr-only">Loading batches</span>
            <Skeleton variant="rect" height={84} />
            <Skeleton variant="rect" height={84} />
          </div>
        ) : !data ? (
          <Card>
            <div role="alert">
              <EmptyState
                icon={RotateCcw}
                title="The batches couldn’t be loaded"
                description={errorMessage(error, 'Check your connection, then try again.')}
                action={<Button onClick={() => void refetch()}>Try again</Button>}
              />
            </div>
          </Card>
        ) : data.rows.length === 0 ? (
          <Card>
            <EmptyState
              icon={Layers}
              title="No batches yet"
              description="Batches stay here once you’ve added something to them, with what became of each post."
            />
          </Card>
        ) : (
          <div
            aria-busy={isPlaceholderData}
            className={cn('space-y-4 transition-opacity', isPlaceholderData && 'opacity-60')}
          >
            <ul className="space-y-3">
              {data.rows.map((batch) => (
                <Row key={batch.id} batch={batch} />
              ))}
            </ul>
            {data.total > data.pageSize && (
              <Pagination
                currentPage={data.page}
                totalPages={Math.ceil(data.total / data.pageSize)}
                totalItems={data.total}
                pageSize={data.pageSize}
                onPageChange={setPage}
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
