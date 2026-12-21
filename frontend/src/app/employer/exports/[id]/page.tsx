'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Download, FileArchive, FileSpreadsheet } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import { buttonVariants } from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { exportFilesService } from '@/services/export-files.service';
import { cn, formatFileSize } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';

/** "21 Dec 2026, 4:05 pm" */
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

/**
 * A finished candidate or CV export (docs/r2-storage/PLAN.md, R-D6). Its
 * email and notices link here, and the file is downloaded through the API,
 * for the person who asked for it: a forwarded email gives nobody else the
 * file. Exports are kept for 7 days.
 */
export default function ExportPage() {
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : '';

  const { data, isLoading, error } = useQuery({
    queryKey: ['employer', 'export', id],
    queryFn: () => exportFilesService.get(id),
    enabled: Boolean(id),
    retry: false,
  });
  const info = data?.data;

  const backToList = (
    <Link
      href={ROUTES.EMPLOYER.CANDIDATES}
      className={buttonVariants({ variant: 'outline', size: 'sm' })}
    >
      Go to candidates
    </Link>
  );

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <PageHeader
          title="Your export"
          description="Candidate lists and CVs you exported, kept for 7 days."
          back={{ href: ROUTES.EMPLOYER.CANDIDATES, label: 'Back to candidates' }}
        />

        {isLoading ? (
          <Card>
            <Skeleton className="h-6 w-64" />
            <Skeleton className="mt-3 h-4 w-48" />
            <Skeleton className="mt-6 h-9 w-36" />
          </Card>
        ) : error || !info ? (
          <EmptyState
            icon={FileSpreadsheet}
            title="Export not found"
            description={
              (error as ApiError | null)?.message ||
              'This export wasn’t found. Exports are kept for 7 days.'
            }
            action={backToList}
          />
        ) : info.expired ? (
          <EmptyState
            icon={info.kind === 'resumes' ? FileArchive : FileSpreadsheet}
            title="This export has expired"
            description="Exports are kept for 7 days. You can export the candidates again from your candidate list."
            action={backToList}
          />
        ) : (
          <Card>
            <div className="flex flex-wrap items-start gap-4">
              <span className="bg-primary/10 flex h-12 w-12 flex-none items-center justify-center rounded-lg">
                {info.kind === 'resumes' ? (
                  <FileArchive className="text-primary h-6 w-6" aria-hidden="true" />
                ) : (
                  <FileSpreadsheet className="text-primary h-6 w-6" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm font-semibold break-words text-[var(--text)]">
                  {info.fileName}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {info.kind === 'resumes' ? 'CVs (ZIP)' : 'Candidate list'}
                  {info.size != null && <> · {formatFileSize(info.size)}</>}
                  {info.createdAt && <> · Made {when(info.createdAt)}</>}
                </p>
                {info.availableUntil && (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Can be downloaded until {when(info.availableUntil)}
                  </p>
                )}
              </div>
              {/* A plain link: the browser downloads it itself, however large */}
              <a
                href={exportFilesService.fileUrl(id)}
                download={info.fileName}
                className={cn(buttonVariants(), 'gap-2 max-sm:w-full')}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download
              </a>
            </div>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
