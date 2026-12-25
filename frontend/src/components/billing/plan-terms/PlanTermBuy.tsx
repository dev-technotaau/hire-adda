'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { formatPaise } from '@/types/billing';
import {
  checkoutHref,
  creditLines,
  monthsLabel,
  optionFor,
  termOptions,
  type PricedPlan,
} from '@/lib/plan-terms';
import { cn } from '@/lib/utils';
import TermPicker from './TermPicker';
import { SavingSeal } from './SavingBadge';

/**
 * Price, lengths and button of a plan sold for one month or several, as one
 * piece (23 Dec 2026): the plan's own public page, and "My plans", where a
 * holder adds days (`holding`).
 */
export default function PlanTermBuy({
  plan,
  holding = false,
  className,
}: {
  plan: PricedPlan;
  /** They have the plan: the new days start when the current ones end */
  holding?: boolean;
  className?: string;
}) {
  const options = termOptions(plan);
  const [months, setMonths] = useState(1);
  const picked = optionFor(plan, months);
  const price = (paise: number) => formatPaise(paise, plan.currency);
  return (
    <div className={cn('mt-8 max-w-xl', className)}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="text-4xl font-extrabold tracking-tight text-[var(--text)] tabular-nums sm:text-5xl">
            {price(picked.pricePaise)}
          </span>
          {picked.savingPaise > 0 && (
            <s className="text-lg text-[var(--text-muted)] tabular-nums">
              <span className="sr-only">instead of </span>
              {price(picked.monthByMonthPaise)}
            </s>
          )}
          <span className="text-base text-[var(--text-secondary)]">
            for {monthsLabel(picked.months)}
            {picked.days ? ` (${picked.days} days)` : ''}
          </span>
        </div>
        {picked.savingPercent > 0 && (
          <SavingSeal
            percent={picked.savingPercent}
            className="animate-scale-in -my-3 h-20 w-20 shrink-0 rotate-6 motion-reduce:animate-none"
          />
        )}
      </div>

      <TermPicker
        className="mt-3"
        options={options}
        months={picked.months}
        onChange={setMonths}
        planName={plan.name}
        currency={plan.currency}
      />

      <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        {creditLines(plan, picked.months).join(' · ')}
        {picked.savingPaise > 0 && (
          <span className="block font-semibold text-emerald-700">
            You save {price(picked.savingPaise)} against {picked.months} single months
          </span>
        )}
        {holding && <span className="block">The new days start when your current ones end.</span>}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Link
          href={checkoutHref(plan.code, picked.months)}
          className="bg-primary hover:bg-primary-hover inline-flex items-center gap-2 rounded-lg px-6 py-3 text-base font-semibold text-white transition"
        >
          {holding ? 'Add' : 'Get'} {monthsLabel(picked.months)} for {price(picked.pricePaise)}
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
          <ShieldCheck size={14} aria-hidden="true" /> GST inclusive, no automatic renewal
        </span>
      </div>
    </div>
  );
}
