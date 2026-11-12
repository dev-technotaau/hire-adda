import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Clock, SearchX } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import PublicJobCard, { type PublicJobCardData } from '@/components/job-search/PublicJobCard';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * Where /go/job/{id} sends someone it doesn't send on to the employer
 * (external-jobs-free-routes-scope.md §3.9): the job has closed, is being
 * checked, or its application link can't be used. Similar open jobs instead.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'About this job',
  robots: { index: false, follow: false },
};

const API =
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Summary {
  id: string;
  slug: string | null;
  title: string;
  companyName: string | null;
  city: string | null;
  functionalArea: string | null;
  status: 'open' | 'paused' | 'closed';
}

async function fetchSummary(id: string): Promise<Summary | null> {
  if (!UUID.test(id)) return null;
  try {
    const res = await fetch(`${API}/external-jobs/jobs/${id}/summary`, { cache: 'no-store' });
    if (!res.ok) return null;
    return ((await res.json()) as { data: Summary }).data;
  } catch {
    return null;
  }
}

async function fetchSimilar(summary: Summary | null): Promise<PublicJobCardData[]> {
  // External jobs only where their source allows "related" placements.
  const qs = new URLSearchParams({ limit: '7', page: '1', surface: 'related' });
  if (summary?.city) qs.set('cities', summary.city);
  if (summary?.title) qs.set('q', summary.title.split(/\s+/).slice(0, 3).join(' '));
  try {
    // A server render: not held to the guest cap (lib/server-api.ts).
    const res = await fetch(`${API}/public/jobs?${qs.toString()}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const items =
      ((await res.json()) as { data?: { items?: PublicJobCardData[] } }).data?.items ?? [];
    return items.filter((j) => j.id !== summary?.id).slice(0, 6);
  } catch {
    return [];
  }
}

const COPY: Record<
  string,
  { icon: typeof Clock; title: string; body: (s: Summary | null) => string }
> = {
  closed: {
    icon: SearchX,
    title: 'This job has closed',
    body: (s) =>
      s
        ? `${s.title}${s.companyName ? ` at ${s.companyName}` : ''} is no longer taking applications.`
        : 'This job is no longer taking applications.',
  },
  paused: {
    icon: Clock,
    title: "We're checking this job",
    body: (s) =>
      `We couldn't confirm that ${s ? `${s.title}${s.companyName ? ` at ${s.companyName}` : ''}` : 'this job'} is still open, so it's out of our search for now. You can still go to the employer's site.`,
  },
  unavailable: {
    icon: AlertTriangle,
    title: "This job's application link isn't available",
    body: (s) =>
      `We can't send you to ${s?.companyName ? `${s.companyName}'s` : "the employer's"} application page right now. Similar open jobs are below.`,
  },
  not_found: {
    icon: SearchX,
    title: 'This job is no longer listed',
    body: () => 'It may have been removed by the employer or its source.',
  },
  busy: {
    icon: Clock,
    title: 'One moment',
    body: () =>
      "Too many clicks in a short time. Wait a minute, then try the job's apply button again.",
  },
};

export default async function GoJobStatusPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const outcome = typeof sp.outcome === 'string' && sp.outcome in COPY ? sp.outcome : 'unavailable';
  const surface =
    typeof sp.surface === 'string' && /^[a-z_]{1,40}$/.test(sp.surface) ? sp.surface : 'other';
  const summary = await fetchSummary(id);
  // The job's state now decides closed vs being checked (the link may be old).
  const shown =
    summary && (outcome === 'closed' || outcome === 'paused')
      ? summary.status === 'open'
        ? 'open'
        : summary.status
      : outcome;
  const similar = await fetchSimilar(summary);
  const copy = shown === 'open' ? null : COPY[shown];
  const Icon = copy?.icon ?? ArrowRight;

  return (
    <PublicLayout>
      <div className="under-public-header bg-[var(--bg)]">
        <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
          <div className="rounded-2xl border border-[var(--border)] bg-white p-6 sm:p-8">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-tertiary)]">
                <Icon className="h-5 w-5 text-[var(--text-secondary)]" />
              </span>
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-[var(--text)] sm:text-2xl">
                  {copy ? copy.title : 'This job is open'}
                </h1>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  {copy
                    ? copy.body(summary)
                    : `${summary?.title ?? 'This job'}${summary?.companyName ? ` at ${summary.companyName}` : ''} is taking applications.`}
                </p>
                <div className="mt-5 flex flex-wrap gap-3">
                  {(shown === 'open' || shown === 'paused') && summary && (
                    <a
                      href={`/go/job/${summary.id}?surface=${surface}${shown === 'paused' ? '&confirm=1' : ''}`}
                      rel="nofollow noopener"
                      className="bg-primary hover:bg-primary-hover inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white"
                    >
                      Continue to the employer&apos;s site <ArrowRight className="h-4 w-4" />
                    </a>
                  )}
                  {summary?.slug && shown !== 'closed' && (
                    <Link
                      href={`/jobs/${summary.slug}`}
                      className="inline-flex items-center rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
                    >
                      View the job
                    </Link>
                  )}
                  <Link
                    href="/jobs"
                    className="inline-flex items-center rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
                  >
                    Browse jobs
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {similar.length > 0 && (
            <div className="mt-8">
              <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Similar open jobs</h2>
              <ul className="space-y-3">
                {similar.map((j) => (
                  <li key={j.id}>
                    <PublicJobCard job={j} shareSurface="SIMILAR_JOBS" />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </PublicLayout>
  );
}
