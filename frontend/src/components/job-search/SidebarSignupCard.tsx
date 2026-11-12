'use client';

/**
 * The right rail's signup card on the public job and company listings,
 * guests only, from `lg:` up: a gradient header with a ringing bell, what a
 * free account gives, sign up or log in. Redesigned 12 Nov 2026; the rail
 * (in the listing shells) now places it and keeps it in view, so the
 * Premium card can sit under it.
 */

import { CheckCircle2, LogIn, MailPlus } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useAuthGate } from '@/hooks/use-auth-gate';
import { cn } from '@/lib/utils';
import { BellArt } from './cta/Illustrations';

interface Props {
  /** Headline override — context-aware copy when filters narrow results. */
  headline?: string;
  className?: string;
  /** What the list holds: the wording follows it */
  variant?: 'jobs' | 'companies';
}

const COPY = {
  jobs: {
    eyebrow: 'Job alerts',
    body: 'We’ll email you new jobs that match, every day. Free, no spam, unsubscribe anytime.',
    perks: ['Daily email alerts', 'One-click apply', 'Save unlimited jobs'],
  },
  companies: {
    eyebrow: 'Company updates',
    body: 'Follow the companies you like and hear about their new openings first. Free, no spam.',
    perks: ['Follow companies', 'New-opening alerts', 'Save companies'],
  },
};

export default function SidebarSignupCard({
  headline = 'Save this search and get daily updates',
  className,
  variant = 'jobs',
}: Props) {
  const { gatedAction } = useAuthGate();
  const copy = COPY[variant];

  return (
    <aside
      className={cn(
        'hidden overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm lg:block',
        className,
      )}
      aria-label="Save this search"
    >
      <div className="from-primary via-primary-700 to-accent relative overflow-hidden bg-gradient-to-br px-5 pt-4 pb-3 text-white">
        <div
          aria-hidden="true"
          className="bg-secondary/25 pointer-events-none absolute -top-10 -right-8 h-28 w-28 rounded-full blur-2xl"
        />
        <BellArt className="relative mx-auto h-20 w-28" />
        <p className="relative text-center text-[11px] font-semibold tracking-wider text-white/85 uppercase">
          {copy.eyebrow}
        </p>
      </div>

      <div className="p-5">
        <h3 className="text-base leading-snug font-bold text-[var(--text)]">{headline}</h3>
        <p className="mt-1.5 text-sm text-[var(--text-muted)]">{copy.body}</p>
        <ul className="mt-4 space-y-2">
          {copy.perks.map((perk) => (
            <li key={perk} className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" aria-hidden="true" />
              {perk}
            </li>
          ))}
        </ul>
        <Button
          variant="primary"
          size="md"
          fullWidth
          className="mt-5"
          onClick={() => gatedAction('create_alert', { surface: 'register-candidate' })}
          leftIcon={<MailPlus className="h-4 w-4" />}
          data-track-cta="listing_sidebar_signup"
        >
          Sign up free
        </Button>
        <button
          type="button"
          onClick={() => gatedAction('create_alert', { surface: 'login-candidate' })}
          className="text-primary mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-md text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
          data-track-cta="listing_sidebar_login"
        >
          <LogIn className="h-3 w-3" aria-hidden="true" />
          Already have an account? Log in
        </button>
      </div>
    </aside>
  );
}
