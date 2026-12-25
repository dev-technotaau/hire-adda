'use client';

import Link from 'next/link';
import { Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatPaise } from '@/types/billing';
import { useCandidatePremium } from '@/hooks/use-candidate-premium';
import { checkoutHref, monthsLabel, priceFor } from '@/lib/plan-terms';
import { SavingPill, SavingSeal } from './SavingBadge';
import { TermLinks } from './TermPicker';

/**
 * Candidate Premium's price where it is offered outside its plan card (23 Dec
 * 2026), from the live plan (hooks/use-candidate-premium.ts):
 *   - `PremiumOffer`: a light strip with both lengths, on the candidate
 *     sign-in and sign-up pages;
 *   - `PremiumBuyButtons`: under the comparison table;
 *   - `PremiumPriceLine`: one line for the banners in the candidate's pages;
 *   - `PremiumSavingNote`, `PremiumAddMonths`: a few words in a menu or a row
 *     of links, for someone without the plan and for a holder.
 */

export default function PremiumOffer({
  hrefFor,
  className,
}: {
  /** Where each length leads: the pricing page, or the checkout */
  hrefFor: (months: number) => string;
  className?: string;
}) {
  const premium = useCandidatePremium();
  if (!premium) return null;
  const { plan, options, longer } = premium;
  return (
    <div
      className={cn(
        'mx-auto grid max-w-4xl items-center gap-6 rounded-3xl border border-violet-200 bg-white p-5 shadow-sm sm:p-7 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:gap-10',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-4 sm:gap-5">
        {longer && (
          <SavingSeal
            percent={longer.savingPercent}
            className="h-20 w-20 shrink-0 -rotate-6 sm:h-24 sm:w-24"
          />
        )}
        <div className="min-w-0">
          <h3 className="text-lg font-bold tracking-tight text-balance text-[var(--text)] sm:text-xl">
            {longer
              ? `Take ${monthsLabel(longer.months)} and save ${formatPaise(longer.savingPaise, plan.currency)}`
              : 'One payment, everything in Premium'}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
            The same plan and the same benefits for longer, with the boost days and resume parses to
            match. One payment, GST included, and it never renews by itself.
          </p>
        </div>
      </div>
      <TermLinks
        options={options}
        hrefFor={hrefFor}
        planName={plan.name}
        currency={plan.currency}
      />
    </div>
  );
}

/** "Get 3 months for ₹499" and "Get 1 month for ₹199", to the checkout. */
export function PremiumBuyButtons({ className }: { className?: string }) {
  const premium = useCandidatePremium();
  if (!premium) return null;
  const { plan, options, longer } = premium;
  const buy = (option: (typeof options)[number]) =>
    `Get ${monthsLabel(option.months)} for ${formatPaise(option.pricePaise, plan.currency)}`;
  return (
    <div className={cn('text-center', className)}>
      <div className="flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
        <Link
          href={checkoutHref(plan.code, longer?.months)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white shadow-md transition-colors hover:bg-violet-700"
        >
          <Crown className="h-4 w-4" aria-hidden="true" /> {buy(longer ?? options[0])}
          {longer && <SavingPill percent={longer.savingPercent} tone="onColour" />}
        </Link>
        {longer && (
          <Link
            href={checkoutHref(plan.code)}
            className="inline-flex items-center justify-center rounded-xl border border-violet-300 bg-white px-6 py-3 text-sm font-semibold text-violet-700 transition-colors hover:border-violet-500 hover:bg-violet-50"
          >
            {buy(options[0])}
          </Link>
        )}
      </div>
      <p className="mt-2 text-xs text-[var(--text-muted)]">
        One payment · GST inclusive · No automatic renewal
      </p>
    </div>
  );
}

/** "3 months of Premium, 16% off", for a menu; `short` beside the plan's name: "3 months, 16% off". */
export function PremiumSavingNote({
  short = false,
  className,
}: {
  short?: boolean;
  className?: string;
}) {
  const premium = useCandidatePremium();
  if (!premium?.longer) return null;
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      {monthsLabel(premium.longer.months)}
      {!short && ' of Premium'}
      <SavingPill percent={premium.longer.savingPercent} />
    </span>
  );
}

/** "Add 3 months", with the saving, for someone who has the plan: its days follow theirs. */
export function PremiumAddMonths({
  onClick,
  className,
}: {
  onClick?: () => void;
  className?: string;
}) {
  const premium = useCandidatePremium();
  if (!premium) return null;
  const { plan, longer } = premium;
  return (
    <Link
      href={checkoutHref(plan.code, longer?.months)}
      onClick={onClick}
      className={cn('inline-flex items-center gap-2 font-medium', className)}
    >
      Add {monthsLabel(longer?.months ?? 1)}
      {longer && <SavingPill percent={longer.savingPercent} />}
    </Link>
  );
}

/** "₹199 for 30 days, or ₹499 for 3 months" with the saving, for a banner. */
export function PremiumPriceLine({
  tone = 'light',
  className,
}: {
  /** `onColour`: on the orange banners */
  tone?: 'light' | 'onColour';
  className?: string;
}) {
  const premium = useCandidatePremium();
  if (!premium) return null;
  const { plan, options, longer } = premium;
  return (
    <span
      className={cn(
        'inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold',
        tone === 'onColour' ? 'text-white' : 'text-[var(--text)]',
        className,
      )}
    >
      <span>
        {priceFor(options[0], plan.currency)}
        {longer && `, or ${priceFor(longer, plan.currency)}`}
      </span>
      {longer && (
        <SavingPill
          percent={longer.savingPercent}
          tone={tone === 'onColour' ? 'onColour' : 'solid'}
        />
      )}
    </span>
  );
}
