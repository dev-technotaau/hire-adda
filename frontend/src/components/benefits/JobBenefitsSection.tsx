import type { ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import {
  alsoAtCompany,
  benefitKeysOf,
  benefitName,
  jobOwnBenefitItems,
  matchingPreferredBenefits,
  type BenefitItem,
} from '@/lib/benefits-catalog';
import BenefitSections from './BenefitSections';
import { htmlHasWords } from '@/lib/html-words';

/**
 * A job's "Benefits & perks" (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md
 * section 5), the same on every job page: the job's own items with their
 * icons, then "Also at {Company}" (the company-wide items the job doesn't list
 * already; never on a confidential or client job, which the server decides
 * in `companyBenefitItems`), then "Anything else about benefits". With the
 * candidate's own benefits (D12), "3 of your benefits" leads and they're
 * marked. Nothing to show: `empty`, or nothing.
 */
export interface JobOfferFields {
  benefitItems?: BenefitItem[] | null;
  jobPerks?: string[] | null;
  accommodationProvided?: boolean | null;
  relocationAssistance?: boolean | null;
  companyBenefitItems?: BenefitItem[] | null;
  isConfidential?: boolean | null;
  clientCompanyName?: string | null;
}

/** Whether a job has anything for its "Benefits & perks" (the page shows the section) */
export function jobHasOffer(job: JobOfferFields, extraHtml?: string | null): boolean {
  const own = jobOwnBenefitItems(job);
  return (
    own.length > 0 ||
    alsoAtCompany(job, own, job.companyBenefitItems ?? []).length > 0 ||
    htmlHasWords(extraHtml)
  );
}

export default function JobBenefitsSection({
  job,
  extraHtml,
  companyName,
  companyHref,
  preferred,
  title = 'Benefits & perks',
  titleClassName,
  empty,
  className,
}: {
  job: JobOfferFields;
  /** "Anything else about benefits": the job's benefits text, already made safe by the page */
  extraHtml?: string | null;
  companyName?: string | null;
  /** The company page's benefits ("See {Company}'s benefits") */
  companyHref?: string | null;
  /** The signed-in candidate's own benefits */
  preferred?: readonly string[] | null;
  /** null: the page names the section itself (a "Benefits" tab) */
  title?: string | null;
  titleClassName?: string;
  empty?: ReactNode;
  className?: string;
}) {
  const own = jobOwnBenefitItems(job);
  const company = alsoAtCompany(job, own, job.companyBenefitItems ?? []);
  const extra = htmlHasWords(extraHtml) ? extraHtml : null;
  if (own.length === 0 && company.length === 0 && !extra) return empty ? <>{empty}</> : null;

  const highlight = new Set(preferred ?? []);
  const mine = matchingPreferredBenefits(preferred, benefitKeysOf([...own, ...company]));
  const named = companyName?.trim() || 'the company';
  const heading = cn('text-base font-semibold text-[var(--text)]', titleClassName);

  return (
    <section className={cn('not-prose space-y-5', className)}>
      {title && <h3 className={heading}>{title}</h3>}
      {mine.length > 0 && (
        <p className="bg-primary-light text-primary rounded-lg px-3 py-2 text-sm">
          <span className="font-semibold">{mine.length} of your benefits</span>
          {': '}
          {mine.map((key) => benefitName({ key })).join(', ')}
        </p>
      )}
      {own.length > 0 && <BenefitSections items={own} highlight={highlight} />}
      {company.length > 0 && (
        <div>
          <h4 className="mb-1 text-sm font-semibold text-[var(--text)]">Also at {named}</h4>
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            What {named} offers everyone who works there
          </p>
          <BenefitSections items={company} highlight={highlight} />
          {companyHref && (
            <Link
              href={companyHref}
              className="text-primary mt-3 inline-block text-sm font-medium hover:underline"
            >
              See {named}’s benefits
            </Link>
          )}
        </div>
      )}
      {extra && (
        <div>
          <h4 className="mb-2 text-sm font-semibold text-[var(--text)]">
            {own.length || company.length ? 'Anything else about benefits' : 'About the benefits'}
          </h4>
          <div
            className="prose prose-sm max-w-none text-[var(--text-secondary)]"
            dangerouslySetInnerHTML={{ __html: extra }}
          />
        </div>
      )}
    </section>
  );
}
