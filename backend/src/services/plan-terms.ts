import { PlanBillingCycle, type Plan } from '@prisma/client';
import { BadRequestError } from '../exceptions';
import type { PlanTermDTO } from '../types/billing.types';

/**
 * A longer option of a plan (23 Dec 2026): Candidate Premium for 3 months. It
 * is the same plan with the same benefits, sold for more months at its own
 * price: a longer validity, and the plan's credits as many times over as it
 * has months (7 boost days become 21). The plan itself is the one-month
 * option, so nothing that reads a plan changes.
 *
 * An order keeps what it bought in `termMonths` and its `planSnapshot`: an
 * option changed or taken off sale later changes nothing already paid for.
 */

/** An option as an order bought it. */
export interface SoldTerm {
  months: number;
  validityDays: number;
  pricePaise: number;
}

export const monthsLabel = (months: number): string => `${months} month${months === 1 ? '' : 's'}`;

/** The plan at an option's price and length, for pricing, coupons and the order's snapshot. */
export function planForTerm<T extends Pick<Plan, 'basePricePaise' | 'validityDays'>>(
  plan: T,
  term: SoldTerm | null
): T {
  return term
    ? { ...plan, basePricePaise: term.pricePaise, validityDays: term.validityDays }
    : plan;
}

/** The option an order bought, from its own snapshot; null for the plan's own length. */
export function termOfOrder(order: {
  termMonths: number | null;
  planSnapshot: unknown;
}): Pick<SoldTerm, 'months' | 'validityDays'> | null {
  const months = order.termMonths ?? 0;
  if (months < 2) return null;
  const days = (order.planSnapshot as { validityDays?: unknown } | null)?.validityDays;
  return {
    months,
    validityDays: typeof days === 'number' && days > 0 ? days : months * 30,
  };
}

/** "Candidate Premium", or "Candidate Premium, 3 months" for a longer option. */
export function planNameOf(order: { termMonths: number | null; plan: { name: string } }): string {
  return order.termMonths && order.termMonths > 1
    ? `${order.plan.name}, ${monthsLabel(order.termMonths)}`
    : order.plan.name;
}

/**
 * What an option saves against buying the plan month by month. The percent is
 * rounded to the nearest whole one, as the website's (lib/plan-terms.ts).
 */
export function termSaving(
  plan: Pick<Plan, 'basePricePaise'>,
  term: Pick<SoldTerm, 'months' | 'pricePaise'>
): { paise: number; percent: number } {
  const monthly = plan.basePricePaise * term.months;
  const paise = Math.max(0, monthly - term.pricePaise);
  return { paise, percent: monthly > 0 ? Math.round((paise * 100) / monthly) : 0 };
}

/** Refuse options that can't be sold, or that would cost more than the plan bought month by month. */
export function assertTermsFit(
  plan: Pick<
    Plan,
    'billingCycle' | 'basePricePaise' | 'validityDays' | 'requiresQuote' | 'isCustom'
  >,
  terms: PlanTermDTO[]
): void {
  if (terms.length === 0) return;
  if (
    plan.billingCycle !== PlanBillingCycle.ONE_TIME ||
    plan.basePricePaise <= 0 ||
    plan.requiresQuote ||
    plan.isCustom
  ) {
    throw new BadRequestError(
      'Only a one-time plan with its own price can be sold for several months.'
    );
  }
  const seen = new Set<number>();
  for (const term of terms) {
    const name = monthsLabel(term.months);
    if (seen.has(term.months)) throw new BadRequestError(`${name} is listed twice.`);
    seen.add(term.months);
    if (term.validityDays <= (plan.validityDays ?? 0)) {
      throw new BadRequestError(`${name} must last longer than the plan's own validity.`);
    }
    if (term.isActive !== false && term.pricePaise >= plan.basePricePaise * term.months) {
      throw new BadRequestError(
        `${name} must cost less than ${term.months} times the plan's price, or it saves the buyer nothing.`
      );
    }
  }
}
