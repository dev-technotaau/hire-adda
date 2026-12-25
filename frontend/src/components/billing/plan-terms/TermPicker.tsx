'use client';

import { useId } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatPaise } from '@/types/billing';
import { monthsLabel, type TermOption } from '@/lib/plan-terms';
import { SavingPill } from './SavingBadge';

/**
 * One plan, for one month or several (23 Dec 2026): the lengths side by side
 * in the plan's own card, each with its price, what a month of it comes to
 * and, on a longer one, what it saves. Never a second plan card: the plan and
 * its benefits are the same. Shared by the plan cards, the checkout, the
 * upgrade window and the plan page; `TermLinks` is the same pair as links,
 * for the pages that lead to those.
 */

function TileBody({ option, currency }: { option: TermOption; currency: string }) {
  const saves = option.savingPaise > 0;
  return (
    <>
      <span className="block pr-6 text-sm font-semibold text-[var(--text)]">
        {monthsLabel(option.months)}
      </span>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-xl font-extrabold tracking-tight text-[var(--text)] tabular-nums">
          {formatPaise(option.pricePaise, currency)}
        </span>
        {saves && (
          <s className="text-xs text-[var(--text-muted)] tabular-nums">
            <span className="sr-only">instead of </span>
            {formatPaise(option.monthByMonthPaise, currency)}
          </s>
        )}
      </span>
      <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">
        {saves
          ? `${formatPaise(option.perMonthPaise, currency)} a month`
          : option.days
            ? `${option.days} days`
            : 'One payment'}
      </span>
    </>
  );
}

const TILE =
  'relative flex min-w-0 flex-col rounded-xl border-2 bg-white p-3 pt-4 text-left transition-colors duration-200';

/** The lengths as a choice. Renders nothing for a plan sold for one length only. */
export default function TermPicker({
  options,
  months,
  onChange,
  planName,
  currency = 'INR',
  disabled,
  className,
}: {
  options: TermOption[];
  months: number;
  onChange: (months: number) => void;
  planName: string;
  currency?: string;
  disabled?: boolean;
  className?: string;
}) {
  const name = useId();
  if (options.length < 2) return null;
  return (
    <fieldset className={cn('min-w-0', className)} disabled={disabled}>
      <legend className="sr-only">How long do you want {planName} for?</legend>
      {/* Room above for the saving on a tile's edge */}
      <div className="grid grid-cols-2 gap-2.5 pt-2.5">
        {options.map((option) => {
          const chosen = option.months === months;
          return (
            <label
              key={option.months}
              className={cn(
                TILE,
                'has-[:focus-visible]:ring-primary cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-offset-2',
                chosen
                  ? 'border-primary bg-primary-50/60'
                  : 'hover:border-primary/40 border-[var(--border)]',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.months}
                checked={chosen}
                onChange={() => onChange(option.months)}
                className="sr-only"
              />
              {option.savingPercent > 0 && (
                <SavingPill
                  percent={option.savingPercent}
                  className="absolute -top-2.5 right-2.5"
                />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-4 right-3 flex h-4.5 w-4.5 items-center justify-center rounded-full border-2 transition-colors',
                  chosen ? 'border-primary bg-primary text-white' : 'border-[var(--border)]',
                )}
              >
                {chosen && <Check className="h-2.5 w-2.5" strokeWidth={4} />}
              </span>
              <TileBody option={option} currency={currency} />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The same pair as links: where each length is bought, or shown in full. */
export function TermLinks({
  options,
  hrefFor,
  planName,
  currency = 'INR',
  className,
}: {
  options: TermOption[];
  hrefFor: (months: number) => string;
  planName: string;
  currency?: string;
  className?: string;
}) {
  return (
    <ul className={cn('grid grid-cols-2 gap-3 pt-2.5', className)}>
      {options.map((option) => (
        <li key={option.months} className="min-w-0">
          <Link
            href={hrefFor(option.months)}
            aria-label={`${planName} for ${monthsLabel(option.months)}, ${formatPaise(option.pricePaise, currency)}${
              option.savingPercent > 0 ? `, ${option.savingPercent}% off` : ''
            }`}
            className={cn(
              TILE,
              'h-full hover:shadow-md focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:outline-none',
              option.savingPercent > 0
                ? 'border-violet-300 hover:border-violet-500'
                : 'border-[var(--border)] hover:border-violet-300',
            )}
          >
            {option.savingPercent > 0 && (
              <SavingPill percent={option.savingPercent} className="absolute -top-2.5 right-2.5" />
            )}
            <TileBody option={option} currency={currency} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
