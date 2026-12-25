'use client';

/**
 * The signup card between the cards of the public job and company listings
 * (every 8th, guests only). Set apart from the listings so nobody takes it
 * for one: a soft brand gradient, a small animated drawing (job alerts, or
 * companies to follow), three things a free account gives, and sign up or
 * log in. Redesigned 12 Nov 2026.
 *
 * It lays itself out by its own width (@container), not the screen's: in the
 * three-column /jobs at 1024px the results column is only ~350px wide.
 */

import { ArrowRight, CheckCircle2, LogIn } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useAuthGate } from '@/hooks/use-auth-gate';
import { cn } from '@/lib/utils';
import { CompaniesArt, JobAlertsArt } from './cta/Illustrations';

interface Props {
  className?: string;
  /** Override the headline copy for context-aware variants. */
  headline?: string;
  /** Override the subheadline. */
  subheadline?: string;
  /** What the list holds: the drawing and the perks follow it */
  variant?: 'jobs' | 'companies';
  /**
   * The signed-in search with this list's filters, where the search is saved
   * after signing in (lib/candidate-search-address). Without it (the company
   * lists) signing in comes back to the list.
   */
  saveSearchAt?: string;
}

const PERKS = {
  jobs: ['Daily job alerts', 'One-click apply', 'Save jobs & searches'],
  companies: ['Follow companies', 'New-opening alerts', 'Save companies'],
};

export default function InlineSignupCard({
  className,
  headline = 'Get the latest jobs delivered to your inbox',
  subheadline = 'Sign up free to save jobs, set alerts, and apply with one click.',
  variant = 'jobs',
  saveSearchAt,
}: Props) {
  const { gatedAction, signInAndReturn } = useAuthGate();
  const go = (surface: 'register-candidate' | 'login-candidate') =>
    saveSearchAt
      ? gatedAction('save_search', { surface, redirectTo: saveSearchAt })
      : signInAndReturn(surface);
  const Art = variant === 'companies' ? CompaniesArt : JobAlertsArt;

  return (
    <div
      className={cn(
        'border-primary/15 from-primary-50 to-accent-50 @container relative overflow-hidden rounded-2xl border bg-gradient-to-br via-white p-4 shadow-sm sm:p-5',
        className,
      )}
      role="region"
      aria-label="Sign up suggestion"
    >
      {/* Soft colour behind the content */}
      <div
        aria-hidden="true"
        className="bg-accent/15 pointer-events-none absolute -top-16 -right-12 h-44 w-44 rounded-full blur-3xl"
      />
      <div
        aria-hidden="true"
        className="bg-primary/10 pointer-events-none absolute -bottom-20 -left-16 h-48 w-48 rounded-full blur-3xl"
      />

      <div className="relative flex flex-wrap items-center gap-x-5 gap-y-4">
        <Art className="hidden h-24 w-32 shrink-0 @md:block" />

        <div className="min-w-0 flex-1 basis-56">
          <span className="text-primary ring-primary/15 inline-flex items-center rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase ring-1">
            Free for job seekers
          </span>
          <h3 className="mt-2 text-base font-bold text-[var(--text)] @lg:text-lg">{headline}</h3>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{subheadline}</p>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {PERKS[variant].map((perk) => (
              <li
                key={perk}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]"
              >
                <CheckCircle2 className="text-success h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {perk}
              </li>
            ))}
          </ul>
        </div>

        {/* Under the text in a narrow card, beside it in a wide one */}
        <div className="flex w-full flex-col gap-1.5 @xl:w-40 @xl:shrink-0">
          <Button
            size="md"
            variant="primary"
            fullWidth
            onClick={() => go('register-candidate')}
            rightIcon={<ArrowRight className="h-4 w-4" />}
            data-track-cta="listing_inline_signup"
          >
            Sign up free
          </Button>
          <button
            type="button"
            onClick={() => go('login-candidate')}
            className="text-primary inline-flex items-center justify-center gap-1 rounded-md py-1 text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
            data-track-cta="listing_inline_login"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Log in
          </button>
        </div>
      </div>
    </div>
  );
}
