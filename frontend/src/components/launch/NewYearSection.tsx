import Image from 'next/image';
import {
  ArrowRight,
  Bell,
  Briefcase,
  Building2,
  CalendarDays,
  FileText,
  MapPin,
} from 'lucide-react';
import IntentLink from '@/components/common/IntentLink';
import type { PublicJobCardData } from '@/components/job-search/PublicJobCard';
import { ROUTES } from '@/constants/routes';
import { isOptimisableImageHost } from '@/lib/image-host';
import { serverRenderHeaders } from '@/lib/server-api';
import { formatRelativeDate, isPostedWithin, jobPostedAt } from '@/lib/utils';
import MemberLink from './MemberLink';

const JOBS_SHOWN = 5;
const A_WEEK = 7 * 24;

/** The newest jobs, less those the section below shows already. None when they can't be read. */
async function newestJobs(shownBelow: string[]): Promise<PublicJobCardData[]> {
  const api =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api';
  const query = new URLSearchParams({
    limit: String(JOBS_SHOWN + shownBelow.length),
    sortBy: 'date',
    // External jobs only where their source allows the homepage
    surface: 'homepage',
  });
  try {
    const res = await fetch(`${api}/public/jobs?${query}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300 },
      // The homepage doesn't wait for it: it is whole without the list
      signal: AbortSignal.timeout(2_500),
    });
    if (!res.ok) return [];
    const items = (await res.json())?.data?.items as PublicJobCardData[] | undefined;
    return Array.isArray(items)
      ? items.filter((job) => !shownBelow.includes(job.id)).slice(0, JOBS_SHOWN)
      : [];
  } catch {
    return [];
  }
}

const STEPS = [
  {
    icon: FileText,
    title: 'A resume worth opening',
    text: 'Pick a template, fill in your details and download it as a PDF. The free templates cost nothing.',
    label: 'Build your resume',
    href: ROUTES.CANDIDATE.RESUME_BUILDER,
    cta: 'new_year_resume',
  },
  {
    icon: Bell,
    title: 'New jobs come to you',
    text: 'Say once what you’re looking for. We send you the new ones by email, push or WhatsApp.',
    label: 'Set a job alert',
    href: ROUTES.CANDIDATE.JOB_ALERTS,
    cta: 'new_year_alert',
  },
];

/**
 * "New year, new job" on the homepage, until the end of January (user, 25 Dec
 * 2026): this week's jobs, the resume builder and job alerts. Nothing in it
 * moves: the homepage has enough that does.
 */
export default async function NewYearSection({ shownBelow }: { shownBelow: string[] }) {
  const jobs = await newestJobs(shownBelow);
  // Called this week's only when they are
  const thisWeek = jobs.length > 0 && jobs.every((job) => isPostedWithin(jobPostedAt(job), A_WEEK));

  return (
    <section
      aria-labelledby="new-year-heading"
      data-track-area="new_year_section"
      className="relative overflow-hidden bg-gradient-to-b from-[#e4eefc] via-[#f2f7fe] to-white px-4 py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl">
        <div className="flex items-end justify-between gap-6">
          <div className="max-w-2xl pb-8 sm:pb-10">
            <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> For 2027
            </span>
            <h2
              id="new-year-heading"
              className="mt-4 text-3xl font-extrabold tracking-tight text-[var(--text)] sm:text-4xl"
            >
              New year, new job
            </h2>
            <p className="mt-3 text-[var(--text-secondary)]">
              Start 2027 with the newest jobs, a resume worth opening and alerts that do the looking
              for you.
            </p>
          </div>
          {/* It stands on the cards below */}
          <Image
            src="/icons/logo-winter-robot.svg"
            alt=""
            width={168}
            height={150}
            loading="lazy"
            unoptimized
            className="mr-4 hidden h-[150px] w-[168px] shrink-0 sm:block lg:mr-[calc(20%-84px)]"
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-5">
          {jobs.length > 0 && (
            <div className="min-w-0 rounded-2xl border border-[#cfe0f7] bg-white p-5 shadow-sm sm:p-6 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h3 className="text-lg font-bold text-[var(--text)]">
                  {thisWeek ? 'New jobs this week' : 'The newest jobs'}
                </h3>
                <IntentLink
                  href="/jobs?sortBy=date"
                  data-track-cta="new_year_jobs"
                  className="text-primary group inline-flex items-center gap-1 text-sm font-semibold hover:underline"
                >
                  See all
                  <ArrowRight
                    className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </IntentLink>
              </div>
              <ul className="mt-3 divide-y divide-[var(--border)]">
                {jobs.map((job) => (
                  <NewJob key={job.id} job={job} />
                ))}
              </ul>
            </div>
          )}
          <div
            className={
              jobs.length > 0
                ? 'grid content-start gap-6 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-1'
                : 'grid gap-6 sm:grid-cols-2 lg:col-span-5'
            }
          >
            {STEPS.map(({ icon: Icon, title, text, label, href, cta }) => (
              <div
                key={cta}
                className="flex h-full flex-col items-start rounded-2xl border border-[#cfe0f7] bg-white p-5 shadow-sm sm:p-6"
              >
                <div className="flex items-center gap-3">
                  <span className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                    <Icon className="text-primary h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="text-lg font-bold text-[var(--text)]">{title}</h3>
                </div>
                <p className="mt-3 mb-4 text-sm text-[var(--text-secondary)]">{text}</p>
                <MemberLink
                  href={href}
                  data-track-cta={cta}
                  className="bg-secondary hover:bg-secondary-hover group mt-auto inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:outline-none"
                >
                  {label}
                  <ArrowRight
                    className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </MemberLink>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function NewJob({ job }: { job: PublicJobCardData }) {
  const company = job.isConfidential ? 'Confidential Company' : (job.company?.companyName ?? '');
  const logo = job.isConfidential ? null : job.company?.logo;
  return (
    <li className="group relative flex items-center gap-3 py-3.5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]">
        {logo ? (
          <Image
            src={logo}
            alt=""
            width={40}
            height={40}
            sizes="40px"
            loading="lazy"
            unoptimized={!isOptimisableImageHost(logo)}
            className="h-10 w-10 rounded-lg object-contain"
          />
        ) : job.isConfidential ? (
          <Briefcase className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
        ) : (
          <Building2 className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <IntentLink
          href={`/jobs/${job.slug ?? job.id}`}
          data-track-cta="new_year_job"
          // The whole row opens the job
          className="group-hover:text-primary line-clamp-1 font-semibold text-[var(--text)] transition-colors after:absolute after:inset-0"
        >
          {job.title}
        </IntentLink>
        <p className="mt-0.5 flex min-w-0 items-center gap-x-3 text-sm text-[var(--text-secondary)]">
          <span className="truncate">{company}</span>
          {job.location && (
            <span className="inline-flex max-w-[45%] shrink-0 items-center gap-1 text-[var(--text-muted)]">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{job.location}</span>
            </span>
          )}
        </p>
      </div>
      <time
        dateTime={jobPostedAt(job)}
        className="shrink-0 text-xs text-[var(--text-muted)] max-[420px]:hidden"
      >
        {formatRelativeDate(jobPostedAt(job))}
      </time>
    </li>
  );
}
