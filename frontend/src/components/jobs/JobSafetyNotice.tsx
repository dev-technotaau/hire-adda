import Link from 'next/link';
import { ChevronRight, Flag, ShieldAlert } from 'lucide-react';
import Card from '@/components/ui/Card';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';

/**
 * The end of every job page, public and signed-in alike (5 Dec 2026): a card
 * on job scams, then the disclaimer, after all of the job's own cards.
 *
 * These are promises, like the Community Guidelines they link to (its "How to
 * spot a fake job" says the same). Keep them true if what the site does
 * changes: no paid plan may ever promise a job or an interview.
 *
 * `data-nosnippet`: search engines never quote this as a job's summary.
 */

/** "How to spot a fake job": its section of the Community Guidelines */
export const FAKE_JOBS_HREF = `${ROUTES.PUBLIC.COMMUNITY_GUIDELINES}#fake-jobs`;

interface JobSafetyNoticeProps {
  /**
   * As the page's other cards: 'lg' on the public job page, whose card titles
   * are larger; 'md' on the candidate's, whose titles are smaller
   */
  padding?: 'md' | 'lg';
  /** Opens the page's Report form. Without it, the card has no Report button. */
  onReport?: () => void;
}

const policyLink = 'hover:text-primary underline underline-offset-2';

export default function JobSafetyNotice({ padding = 'md', onReport }: JobSafetyNoticeProps) {
  return (
    <div data-nosnippet className="space-y-4">
      <Card padding={padding}>
        <section aria-labelledby="job-scams-heading" className="flex items-start gap-3 sm:gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--warning-light)] text-[var(--warning-dark)]">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="job-scams-heading"
              className={cn(
                'text-[var(--text)]',
                padding === 'lg' ? 'text-lg font-bold' : 'text-base font-semibold',
              )}
            >
              Beware of job scams
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
              Hire Adda never asks you to pay for a job or an interview, and genuine employers don’t
              either. Scammers may ask for a “registration fee”, a “refundable” deposit, or money
              for training, a uniform or a laptop. Never pay, and never share a one-time code (OTP),
              your UPI PIN or your bank details.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium">
              <Link
                href={FAKE_JOBS_HREF}
                className="text-primary inline-flex items-center gap-1 hover:underline"
              >
                How to spot a fake job
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              {onReport && (
                <button
                  type="button"
                  onClick={onReport}
                  className="tap-area inline-flex items-center gap-1.5 text-[var(--text-secondary)] transition-colors hover:text-[var(--error-dark)]"
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  Report this job
                </button>
              )}
            </div>
          </div>
        </section>
      </Card>

      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
        <span className="font-semibold text-[var(--text-secondary)]">Disclaimer:</span> Hire Adda
        takes reasonable steps to make sure the jobs on this site are genuine, but please check each
        employer for yourself before you apply. Hire Adda isn’t responsible for an employer’s
        claims, or for anything you share on an employer’s own website or app. Our{' '}
        <Link href={ROUTES.PUBLIC.COMMUNITY_GUIDELINES} className={policyLink}>
          Community Guidelines
        </Link>
        ,{' '}
        <Link href={ROUTES.PUBLIC.TERMS} className={policyLink}>
          Terms of Service
        </Link>{' '}
        and{' '}
        <Link href={ROUTES.PUBLIC.DISCLAIMER} className={policyLink}>
          full Disclaimer
        </Link>{' '}
        explain more.
      </p>
    </div>
  );
}
