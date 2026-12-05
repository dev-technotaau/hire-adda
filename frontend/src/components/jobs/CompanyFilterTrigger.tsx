'use client';

/**
 * A job card's company logo and name as the job search's Company filter
 * (12 Nov 2026): on the job listings (/jobs and its landing pages, and
 * /candidate/jobs) clicking either shows only that company's jobs, as picking
 * the company in the Company filter does. Since 5 Dec 2026 the public cards'
 * name links to the company's page instead (jobCompanyHref), and only their
 * logo filters; the candidate's compact card keeps both.
 *
 * Without `onFilter` (every other place a card is shown) they render exactly
 * as before, a plain box and plain text.
 */
import type { ReactNode } from 'react';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';
import type { JobSearchCompanyRef } from '@/services/public-jobs.service';

/**
 * The company a job card names, when the Company filter can show its jobs:
 * never a confidential job's (its employer is hidden, and the search files it
 * under no company).
 */
export function jobCompanyRef(job: {
  isConfidential?: boolean | null;
  companyId?: string | null;
  company?: { companyName?: string | null; logo?: string | null } | null;
}): JobSearchCompanyRef | null {
  const name = job.company?.companyName?.trim();
  if (job.isConfidential || !job.companyId || !name) return null;
  return { id: job.companyId, name, logo: job.company?.logo ?? null };
}

/**
 * The company page a job card links its company's name to (5 Dec 2026): only
 * a company whose page is public (`publicSearchable` true, as the job search
 * says it: its owner can hide the page, and its jobs stay listed), never a
 * confidential job's. Null otherwise: the name is plain words.
 */
export function jobCompanyHref(job: {
  isConfidential?: boolean | null;
  company?: { slug?: string | null; publicSearchable?: boolean | null } | null;
}): string | null {
  const slug = job.company?.slug;
  if (job.isConfidential || !slug || job.company?.publicSearchable !== true) return null;
  return `/companies/${encodeURIComponent(slug)}`;
}

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';

const filterLabel = (company: JobSearchCompanyRef) => `Show only jobs at ${company.name}`;

interface TriggerProps {
  company: JobSearchCompanyRef | null;
  onFilter?: (company: JobSearchCompanyRef) => void;
  children: ReactNode;
}

/**
 * The card's logo box (`className` is its look): a button when the Company
 * filter can use it. `wrapperClassName` places it in the card's row: at the
 * top by default, as the full cards have it; a row that centres its items
 * (the compact card) passes "shrink-0".
 */
export function CompanyLogoFilter({
  company,
  onFilter,
  className,
  wrapperClassName = 'shrink-0 self-start',
  children,
}: TriggerProps & { className: string; wrapperClassName?: string }) {
  if (!onFilter || !company) return <div className={className}>{children}</div>;
  return (
    <Tooltip content={filterLabel(company)} className={wrapperClassName}>
      <button
        type="button"
        // Not opening this result (search insights)
        data-result-ignore
        onClick={() => onFilter(company)}
        aria-label={filterLabel(company)}
        className={cn(
          className,
          'hover:ring-primary/30 cursor-pointer transition-shadow hover:ring-2',
          FOCUS_RING,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * The company's name on the card: a button when the Company filter can use it.
 * `className` styles the button (e.g. `truncate` in a one-line row).
 */
export function CompanyNameFilter({
  company,
  onFilter,
  className,
  children,
}: TriggerProps & { className?: string }) {
  if (!onFilter || !company) return <>{children}</>;
  return (
    // Inline: the name sits in a line of text (a <p> may not hold a <div>)
    <Tooltip inline content={filterLabel(company)} className="max-w-full min-w-0">
      <button
        type="button"
        data-result-ignore
        onClick={() => onFilter(company)}
        className={cn(
          'hover:text-primary min-w-0 cursor-pointer rounded-sm text-left underline-offset-2 transition-colors hover:underline',
          FOCUS_RING,
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}
