'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Briefcase } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicJobCard from '@/components/job-search/PublicJobCard';
import LostRobot from '@/components/mascot/LostRobot';
import Button from '@/components/ui/Button';
import { publicJobsService } from '@/services/public-jobs.service';

/**
 * A job page that doesn't exist, or a job that has closed (404 either way;
 * external-jobs-integration-scope.md row 8). A closed job shows similar open
 * jobs, so a candidate arriving from an old link or a search result isn't
 * left at a dead end.
 */
export default function JobNotFound() {
  const pathname = usePathname() ?? '';
  // A job page is /jobs/{slug}: one segment. Listing variants have their own pages.
  const slug = pathname.startsWith('/jobs/') ? pathname.slice('/jobs/'.length) : '';
  const isJobPage = slug.length > 0 && !slug.includes('/');

  const ended = useQuery({
    queryKey: ['public-job-ended', slug],
    queryFn: () => publicJobsService.ended(slug),
    enabled: isJobPage,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const job = ended.data;
  const similar = useQuery({
    queryKey: ['public-job-ended-similar', job?.title, job?.location],
    queryFn: () =>
      publicJobsService.search({
        q: job!.title.split(/\s+/).slice(0, 3).join(' '),
        cities: job!.location,
        limit: 6,
        // External jobs only where their source allows "related" placements.
        surface: 'related',
      }),
    enabled: Boolean(job),
    staleTime: 5 * 60 * 1000,
  });
  const jobs = similar.data?.items ?? [];

  return (
    <PublicLayout>
      <section className="under-public-header bg-[var(--bg)]">
        <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="text-center">
            {job ? (
              <div className="bg-primary-light mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full">
                <Briefcase className="text-primary h-8 w-8" />
              </div>
            ) : (
              <LostRobot className="mb-4" />
            )}
            <h1 className="text-2xl font-bold text-[var(--text)]">
              {job ? 'This job has closed' : 'Job not found'}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-[var(--text-secondary)]">
              {job
                ? `${job.title}${job.companyName ? ` at ${job.companyName}` : ''} is no longer accepting applications.`
                : 'This job doesn’t exist or is no longer listed.'}
            </p>
            <div className="mt-5 flex justify-center">
              <Link href="/jobs">
                <Button variant="outline">Browse all jobs</Button>
              </Link>
            </div>
          </div>

          {jobs.length > 0 && (
            <div className="mt-10">
              <h2 className="mb-4 text-lg font-bold text-[var(--text)]">Similar open jobs</h2>
              <ul className="space-y-3">
                {jobs.map((j) => (
                  <li key={j.id}>
                    <PublicJobCard job={j} shareSurface="SIMILAR_JOBS" />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </PublicLayout>
  );
}
