import type { Plan } from '@/types/billing';
import { monthsLabel, termOptions } from '@/lib/plan-terms';

/** One price in a plan's Product data (lib/json-ld.ts productSchema). */
export interface PlanOffer {
  pricePaise: number;
  currency: string;
  availability: string;
  url: string;
  /** "3 months", when the plan is sold for more than one length */
  name?: string;
  /** How long it lasts */
  days?: number;
}

/** A plan's prices for search engines: one for each length it is sold for. */
export function planOffers(
  plan: Pick<Plan, 'slug' | 'basePricePaise' | 'validityDays' | 'currency' | 'terms'>,
): PlanOffer[] {
  const options = termOptions(plan);
  return options.map((option) => ({
    pricePaise: option.pricePaise,
    currency: plan.currency,
    availability: 'https://schema.org/InStock',
    url: `/pricing/${plan.slug}`,
    ...(options.length > 1 ? { name: monthsLabel(option.months) } : {}),
    ...(options.length > 1 && option.days ? { days: option.days } : {}),
  }));
}
