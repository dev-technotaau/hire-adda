'use client';

import Link from 'next/link';
import { ArrowRight, Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NamedCompany } from '@/types/search';

interface CompanyNoJobsNoticeProps {
  /** The listed company the words name (the job search response's `namedCompany`) */
  company?: NamedCompany | null;
  className?: string;
}

/**
 * A job search whose words name a company with no open jobs ("ARJ
 * Associate"): said above the results, with a link to its page, instead of
 * leaving unrelated matches to explain. Nothing for a company with jobs, which
 * come first in the results.
 */
export default function CompanyNoJobsNotice({ company, className }: CompanyNoJobsNoticeProps) {
  if (!company || company.openJobs > 0) return null;
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-secondary)]',
        className,
      )}
    >
      <Building2 className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
      <span className="min-w-0">
        <strong className="font-semibold break-words text-[var(--text)]">{company.name}</strong> has
        no open jobs right now.
      </span>
      {company.slug && (
        <Link
          href={`/companies/${encodeURIComponent(company.slug)}`}
          className="text-primary inline-flex items-center gap-1 font-semibold hover:underline"
        >
          View company page
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}
