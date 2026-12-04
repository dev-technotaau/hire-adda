'use client';

/**
 * The job search's Company filter (12 Nov 2026), in the filter panels of /jobs
 * and /candidate/jobs: the company picked, a box to find another, and a short
 * list under it of the companies hiring the most, or of those whose name
 * matches what's typed, each with its number of open jobs. The value is the
 * company's id (`employer`); a job card's logo and name pick it too
 * (CompanyFilterTrigger).
 *
 * The list sits in the panel's flow like the other sections' options: a
 * floating dropdown would be cut off by the sidebar panel (overflow hidden for
 * its rounded corners), sideways for long names and entirely when it opens
 * upward near the foot of the screen.
 */
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useQuery } from '@tanstack/react-query';
import { Building2, Loader2, X } from 'lucide-react';
import SearchField from '@/components/ui/SearchField';
import Tooltip from '@/components/ui/Tooltip';
import type { FilterSection } from '@/components/ui/AdvancedFilters';
import { isOptimisableImageHost } from '@/lib/image-host';
import { cn } from '@/lib/utils';
import {
  publicJobsService,
  type JobSearchCompany,
  type JobSearchCompanyRef,
} from '@/services/public-jobs.service';

interface Props {
  /** The company picked: its id */
  value: string | undefined;
  /** What it's called, when known (the search's answer, or the pick itself) */
  company: JobSearchCompanyRef | null;
  onChange: (company: JobSearchCompanyRef | undefined) => void;
}

/** Companies listed when nothing is typed, and when something is */
const MOST_HIRING = 5;
const MATCHING = 8;

/**
 * The company the Company filter names: the search's answer when it is for
 * this company, else the company just picked (a card or the field), which
 * names it before the answer comes.
 */
export function useEmployerChoice(
  employer: string | undefined,
  answered: JobSearchCompanyRef | null | undefined,
) {
  const [picked, setPicked] = useState<JobSearchCompanyRef | null>(null);
  const company = !employer
    ? null
    : answered?.id === employer
      ? answered
      : picked?.id === employer
        ? picked
        : null;
  return { company, remember: setPicked };
}

/**
 * The filter panel's Company section (key `employer`): this field, and the
 * company's name for the active filter tag.
 */
export function companyFilterSection(
  employer: string | undefined,
  company: JobSearchCompanyRef | null,
  remember: (company: JobSearchCompanyRef) => void,
): FilterSection {
  return {
    key: 'employer',
    label: 'Company',
    type: 'custom',
    options: employer ? { [employer]: company?.name || 'Selected company' } : undefined,
    render: ({ value, onChange }) => (
      <CompanyFilterField
        value={value}
        company={company}
        onChange={(picked) => {
          if (picked) remember(picked);
          onChange(picked?.id);
        }}
      />
    ),
  };
}

/** A company's logo, or a building when it has none */
function CompanyFilterLogo({
  company,
  size,
}: {
  company: JobSearchCompanyRef | null;
  size: 'sm' | 'md';
}) {
  const px = size === 'sm' ? 16 : 24;
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded border border-[var(--border)] bg-white',
        size === 'sm' ? 'h-5 w-5' : 'h-7 w-7 rounded-md',
      )}
    >
      {company?.logo ? (
        <Image
          src={company.logo}
          alt=""
          width={px}
          height={px}
          sizes={`${px}px`}
          unoptimized={!isOptimisableImageHost(company.logo)}
          className={cn('object-contain', size === 'sm' ? 'h-4 w-4' : 'h-6 w-6')}
        />
      ) : (
        <Building2
          className={cn('text-[var(--text-muted)]', size === 'sm' ? 'h-3 w-3' : 'h-4 w-4')}
          aria-hidden="true"
        />
      )}
    </span>
  );
}

export default function CompanyFilterField({ value, company, onChange }: Props) {
  const [text, setText] = useState('');
  // What's searched: the words typed, once typing pauses
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const searching = query.length >= 2;

  const { data, isFetching, isError } = useQuery({
    queryKey: ['job-search-companies', searching ? query.toLowerCase() : ''],
    queryFn: () =>
      publicJobsService.companies(searching ? query : '', searching ? MATCHING : MOST_HIRING),
    staleTime: 5 * 60_000,
    // The last list stays while the next loads (no flash of nothing)
    placeholderData: (previous) => previous,
  });
  const companies = (data ?? []).filter((c) => c.id !== value);

  function pick(picked: JobSearchCompany) {
    onChange({ id: picked.id, name: picked.name, logo: picked.logo });
    setText('');
    setQuery('');
  }

  const name = company?.name || 'Selected company';

  return (
    <div className="space-y-2">
      {value && (
        <div className="border-primary/30 flex min-w-0 items-center gap-2 rounded-lg border bg-[var(--primary-light)] px-2 py-1.5">
          <CompanyFilterLogo company={company} size="md" />
          <Tooltip content={name} className="flex-1">
            <span className="text-primary min-w-0 truncate text-sm font-medium">{name}</span>
          </Tooltip>
          <Tooltip content="Show every company's jobs" className="shrink-0">
            <button
              type="button"
              onClick={() => onChange(undefined)}
              aria-label={`Remove the company filter: ${name}`}
              className="tap-area text-primary/70 hover:bg-primary/10 hover:text-primary rounded-full p-1 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      )}

      <SearchField
        value={text}
        onChange={(e) => setText(e.target.value)}
        onClear={() => setQuery('')}
        placeholder={value ? 'Find another company' : 'Find a company'}
        aria-label="Find a company"
        autoComplete="off"
        className="focus:border-primary focus:ring-primary/20 h-8 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:ring-2 focus:outline-none"
      />

      <div>
        <p className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-medium tracking-wide text-[var(--text-muted)] uppercase">
          {searching ? 'Matching companies' : 'Hiring the most'}
          {isFetching && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
        </p>
        {companies.length > 0 ? (
          <ul
            aria-label={searching ? 'Companies matching your words' : 'Companies hiring the most'}
            data-lenis-prevent
            className="max-h-48 space-y-0.5 overflow-y-auto overscroll-contain"
          >
            {companies.map((c) => (
              <li key={c.id}>
                <Tooltip content={`Show only jobs at ${c.name}`}>
                  <button
                    type="button"
                    onClick={() => pick(c)}
                    className="flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]"
                  >
                    <CompanyFilterLogo company={c} size="sm" />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="shrink-0 text-xs text-[var(--text-muted)]">
                      {c.jobs.toLocaleString('en-IN')}
                      <span className="sr-only"> {c.jobs === 1 ? 'job' : 'jobs'}</span>
                    </span>
                  </button>
                </Tooltip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-2 text-xs text-[var(--text-muted)]">
            {isError
              ? 'Companies could not be loaded just now.'
              : isFetching || data === undefined
                ? 'Loading companies…'
                : searching
                  ? `No company hiring now matches “${query}”.`
                  : 'No companies to show.'}
          </p>
        )}
      </div>
    </div>
  );
}
