'use client';

import { useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { SavingPill } from '@/components/billing/plan-terms/SavingBadge';
import { monthsLabel, optionFor } from '@/lib/plan-terms';
import { formatPaise, type Plan, type PlanTerm } from '@/types/billing';

/**
 * The longer options of a plan (23 Dec 2026): the same plan sold for several
 * months at its own price. Staff set the months, the days and the price; what
 * buyers see saved is worked out from the prices (lib/plan-terms.ts), and is
 * shown here as it will read on the plan's card.
 */

export interface TermDraft {
  key: number;
  months: string;
  days: string;
  rupees: string;
  onSale: boolean;
}

const MAX_TERMS = 6;

export const termDrafts = (terms: PlanTerm[] | undefined): TermDraft[] =>
  (terms ?? []).map((t, key) => ({
    key,
    months: String(t.months),
    days: String(t.validityDays),
    rupees: String(t.pricePaise / 100),
    onSale: t.isActive !== false,
  }));

/** The options as the plan API takes them, or null while one isn't filled in. */
export function termsFromDrafts(drafts: TermDraft[]): PlanTerm[] | null {
  const terms = drafts.map((d) => ({
    months: Number(d.months),
    validityDays: Number(d.days),
    pricePaise: Math.round(Number(d.rupees) * 100),
    isActive: d.onSale,
  }));
  const filled = terms.every(
    (t) =>
      Number.isInteger(t.months) &&
      t.months >= 2 &&
      Number.isInteger(t.validityDays) &&
      t.validityDays > 0 &&
      t.pricePaise > 0,
  );
  return filled ? terms : null;
}

/** Only a one-time plan with its own price can be sold for several months */
export const canHaveTerms = (
  plan: Pick<Plan, 'billingCycle' | 'basePricePaise' | 'requiresQuote' | 'isCustom'>,
): boolean =>
  plan.billingCycle === 'ONE_TIME' &&
  plan.basePricePaise > 0 &&
  !plan.requiresQuote &&
  !plan.isCustom;

const INPUT = 'mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm';
const LABEL = 'block text-xs font-medium text-[var(--text-muted)]';

export default function PlanTermsEditor({
  drafts,
  onChange,
  basePricePaise,
  validityDays,
  currency,
  disabled = false,
}: {
  drafts: TermDraft[];
  onChange: (drafts: TermDraft[]) => void;
  /** The plan's own price and days, as the form has them now */
  basePricePaise: number;
  validityDays: number | null;
  currency: string;
  disabled?: boolean;
}) {
  const nextKey = useRef(drafts.length);
  const set = (key: number, change: Partial<TermDraft>) =>
    onChange(drafts.map((d) => (d.key === key ? { ...d, ...change } : d)));

  const add = () => {
    const months = Math.max(2, ...drafts.map((d) => Number(d.months) || 0)) + 1;
    nextKey.current += 1;
    onChange([
      ...drafts,
      {
        key: nextKey.current,
        months: String(months),
        days: String(months * (validityDays ?? 30)),
        rupees: '',
        onSale: true,
      },
    ]);
  };

  return (
    <section className="mt-6 border-t border-[var(--border)] pt-5">
      <h2 className="text-lg font-semibold text-[var(--text)]">Longer options</h2>
      <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
        The same plan sold for several months at its own price. Buyers choose the length on the
        plan&apos;s card. The benefits are the same, and the plan&apos;s credits are given as many
        times over as there are months.
      </p>

      {drafts.length > 0 && (
        <ul className="mt-4 space-y-3">
          {drafts.map((d) => {
            const [term] = termsFromDrafts([d]) ?? [];
            const option = term
              ? optionFor(
                  { basePricePaise, validityDays, terms: [{ ...term, isActive: true }] },
                  term.months,
                )
              : null;
            const name = Number(d.months) >= 2 ? monthsLabel(Number(d.months)) : 'this option';
            return (
              <li
                key={d.key}
                className="grid grid-cols-2 items-end gap-3 rounded-xl border border-[var(--border)] p-3 sm:grid-cols-[6rem_6rem_8rem_minmax(0,1fr)_auto]"
              >
                <label className={LABEL}>
                  Months
                  <input
                    type="number"
                    min={2}
                    max={24}
                    value={d.months}
                    disabled={disabled}
                    onChange={(e) => set(d.key, { months: e.target.value })}
                    className={INPUT}
                  />
                </label>
                <label className={LABEL}>
                  Days
                  <input
                    type="number"
                    min={1}
                    value={d.days}
                    disabled={disabled}
                    onChange={(e) => set(d.key, { days: e.target.value })}
                    className={INPUT}
                  />
                </label>
                <label className={LABEL}>
                  Price (₹)
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    value={d.rupees}
                    disabled={disabled}
                    onChange={(e) => set(d.key, { rupees: e.target.value })}
                    className={INPUT}
                  />
                </label>
                <p
                  className="flex min-h-[2.375rem] flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]"
                  aria-live="polite"
                >
                  {option && option.savingPaise > 0 ? (
                    <>
                      <SavingPill percent={option.savingPercent} />
                      <span>
                        {formatPaise(option.savingPaise, currency)} less than {d.months} single
                        months ({formatPaise(option.monthByMonthPaise, currency)})
                      </span>
                    </>
                  ) : term ? (
                    <span className="text-error">
                      Must cost less than {d.months} single months (
                      {formatPaise(basePricePaise * term.months, currency)})
                    </span>
                  ) : (
                    <span>Fill in the months, days and price</span>
                  )}
                </p>
                <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:min-h-[2.375rem]">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={d.onSale}
                      disabled={disabled}
                      onChange={(e) => set(d.key, { onSale: e.target.checked })}
                    />
                    On sale
                  </label>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange(drafts.filter((other) => other.key !== d.key))}
                    aria-label={`Remove ${name}`}
                    className="hover:text-error rounded-lg p-2 text-[var(--text-muted)] transition-colors hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={add}
          disabled={disabled || drafts.length >= MAX_TERMS}
        >
          Add a longer option
        </Button>
        <p className="text-xs text-[var(--text-muted)]">
          Saved with the plan. Orders already made keep what they bought.
        </p>
      </div>
    </section>
  );
}
