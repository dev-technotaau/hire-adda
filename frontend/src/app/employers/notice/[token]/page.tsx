import type { Metadata } from 'next';
import Link from 'next/link';
import { Building2, ExternalLink, LinkIcon } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import type { NoticeSummary } from '@/services/external-jobs.service';
import NoticeChoice from './NoticeChoice';

/**
 * The page behind a notice email's links (§3.7): whose jobs we list and
 * from where, and the employer's answer: opt out, or consent. The
 * link's token is its only key, so the page is never indexed and never
 * leaks the token in a Referer.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your jobs on Hire Adda',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const API =
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

type Loaded = { summary: NoticeSummary } | { error: string };

async function loadNotice(token: string): Promise<Loaded> {
  try {
    const res = await fetch(`${API}/external-jobs/notice/${encodeURIComponent(token)}`, {
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as {
      data?: NoticeSummary;
      error?: { message?: string };
    } | null;
    if (res.ok && body?.data) return { summary: body.data };
    return {
      error:
        body?.error?.message ??
        'This link is invalid or has expired. Write to takedown@hireadda.in instead.',
    };
  } catch {
    return { error: 'We couldn’t load this page just now. Please try again in a few minutes.' };
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default async function EmployerNoticePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const choice = sp.choice === 'opt-out' || sp.choice === 'consent' ? sp.choice : null;
  const loaded = await loadNotice(token);

  return (
    <PublicLayout>
      <section className="under-public-header bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          {'error' in loaded ? (
            <div className="rounded-xl border border-[var(--border)] p-6">
              <h1 className="text-xl font-semibold text-[var(--text)]">
                This link can&apos;t be used
              </h1>
              <p className="mt-2 text-[var(--text-secondary)]">{loaded.error}</p>
              <p className="mt-4 text-sm text-[var(--text-secondary)]">
                You can also stop us listing your jobs with the{' '}
                <Link href="/bot#opt-out" className="text-primary font-medium hover:underline">
                  opt-out form
                </Link>
                .
              </p>
            </div>
          ) : (
            <NoticeBody token={token} summary={loaded.summary} choice={choice} />
          )}
        </div>
      </section>
    </PublicLayout>
  );
}

function NoticeBody({
  token,
  summary,
  choice,
}: {
  token: string;
  summary: NoticeSummary;
  choice: 'opt-out' | 'consent' | null;
}) {
  return (
    <div className="space-y-8">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-tertiary)]">
          <Building2 className="h-6 w-6 text-[var(--text-muted)]" />
        </span>
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">
            {summary.company}&apos;s jobs on Hire Adda
          </h1>
          <p className="mt-2 text-[var(--text-secondary)]">
            We found {summary.indiaJobs} open {summary.indiaJobs === 1 ? 'job' : 'jobs'} in India on
            your public job board at {summary.source}.
            {summary.status === 'notice_period' && summary.listingStarts
              ? ` We plan to list them on Hire Adda from ${formatDate(summary.listingStarts)} unless you opt out.`
              : summary.status === 'listed'
                ? ` ${summary.liveJobs} ${summary.liveJobs === 1 ? 'is' : 'are'} listed now.`
                : ''}
          </p>
          {summary.careersUrl && (
            <a
              href={summary.careersUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary mt-2 inline-flex items-center gap-1 text-sm hover:underline"
            >
              <LinkIcon className="h-3.5 w-3.5" />
              {summary.careersUrl}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-[var(--bg-secondary)] p-5 text-sm text-[var(--text-secondary)]">
        <p className="font-semibold text-[var(--text)]">How we list your jobs</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Under your company&apos;s name, marked as coming from {summary.source}.</li>
          <li>Candidates apply on your own site: we never take applications for these jobs.</li>
          <li>A job closes here when it leaves your job board.</li>
          <li>
            The jobs, and a page for your company, can appear in search engines like any on Hire
            Adda, until you opt out.
          </li>
        </ul>
      </div>

      <NoticeChoice token={token} summary={summary} preselected={choice} />

      <p className="text-sm text-[var(--text-muted)]">
        Questions? Write to{' '}
        <a href="mailto:takedown@hireadda.in" className="text-primary hover:underline">
          takedown@hireadda.in
        </a>{' '}
        or read{' '}
        <Link href="/bot" className="text-primary hover:underline">
          how HireAddaBot works
        </Link>
        .
      </p>
    </div>
  );
}
