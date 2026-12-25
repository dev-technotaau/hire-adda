import { formatPaise, type Plan, type PlanFeature } from '@/types/billing';

/**
 * A plan sold for one month or several (23 Dec 2026): Candidate Premium for
 * ₹199, or for 3 months at ₹499. It is one plan with the same benefits; a
 * longer option has its own price and days, and the plan's credits as many
 * times over as it has months (backend services/plan-terms.ts). Everything a
 * page says about it is worked out here from the plan's own prices, so a price
 * changed by staff changes the saving everywhere with it.
 */

export type PricedPlan = Pick<
  Plan,
  | 'code'
  | 'name'
  | 'basePricePaise'
  | 'validityDays'
  | 'currency'
  | 'features'
  | 'resources'
  | 'terms'
>;

export interface TermOption {
  /** 1 for the plan's own length */
  months: number;
  days: number | null;
  pricePaise: number;
  /** The plan bought month by month for as long */
  monthByMonthPaise: number;
  savingPaise: number;
  /** To the nearest whole percent, so it is never more than the prices show */
  savingPercent: number;
  /** What a month of it comes to */
  perMonthPaise: number;
}

/** The lengths the plan is sold for: itself first, then its longer options. */
export function termOptions(
  plan: Pick<PricedPlan, 'basePricePaise' | 'validityDays' | 'terms'>,
): TermOption[] {
  const option = (months: number, days: number | null, pricePaise: number): TermOption => {
    const monthByMonthPaise = plan.basePricePaise * months;
    const savingPaise = Math.max(0, monthByMonthPaise - pricePaise);
    return {
      months,
      days,
      pricePaise,
      monthByMonthPaise,
      savingPaise,
      savingPercent: monthByMonthPaise ? Math.round((savingPaise * 100) / monthByMonthPaise) : 0,
      perMonthPaise: pricePaise / months,
    };
  };
  const longer = (plan.terms ?? [])
    .filter((t) => t.isActive !== false && t.months > 1)
    .sort((a, b) => a.months - b.months);
  return [
    option(1, plan.validityDays, plan.basePricePaise),
    ...longer.map((t) => option(t.months, t.validityDays, t.pricePaise)),
  ];
}

/** The option for this many months; the plan's own length for any it isn't sold for. */
export function optionFor(
  plan: Pick<PricedPlan, 'basePricePaise' | 'validityDays' | 'terms'>,
  months: number | null | undefined,
): TermOption {
  const options = termOptions(plan);
  return options.find((o) => o.months === months) ?? options[0];
}

/** The longer option that saves the most, or null when the plan has none. */
export function bestLonger(
  plan: Pick<PricedPlan, 'basePricePaise' | 'validityDays' | 'terms'>,
): TermOption | null {
  const longer = termOptions(plan).filter((o) => o.months > 1 && o.savingPaise > 0);
  return longer.sort((a, b) => b.savingPercent - a.savingPercent)[0] ?? null;
}

export const monthsLabel = (months: number): string => `${months} month${months === 1 ? '' : 's'}`;

/** "₹199 for 30 days", "₹499 for 3 months" */
export function priceFor(option: TermOption, currency = 'INR'): string {
  const span =
    option.months > 1
      ? monthsLabel(option.months)
      : option.days
        ? `${option.days} days`
        : 'one payment';
  return `${formatPaise(option.pricePaise, currency)} for ${span}`;
}

/** What an order bought: "Candidate Premium, 3 months" for a longer option, else the plan's name. */
export function orderPlanName(
  order: { termMonths?: number | null; plan?: { name?: string | null } | null } | null | undefined,
): string | null {
  const name = order?.plan?.name;
  if (!name) return null;
  const months = order?.termMonths ?? 1;
  return months > 1 ? `${name}, ${monthsLabel(months)}` : name;
}

/**
 * Features that name a credit the longer options multiply (BOOST_DAYS). The
 * rest hold for as long as the plan runs, or are a monthly allowance already.
 */
const MULTIPLIED = new Set(['feature.candidate_profile_boost']);

/** A feature as an option gives it: "7 Days Profile Boost" is "21 Days Profile Boost" for 3 months. */
export function featureForTerm<T extends PlanFeature>(feature: T, months: number): T {
  const each = feature.countableLimit;
  if (months < 2 || !each || !MULTIPLIED.has(feature.key)) return feature;
  const all = (text: string) => text.replace(new RegExp(`\\b${each}\\b`, 'g'), `${each * months}`);
  return {
    ...feature,
    countableLimit: each * months,
    label: all(feature.label),
    description: feature.description ? all(feature.description) : feature.description,
  };
}

/** Text written for one month, for an option: "7 days of Profile Boost" is "21 days of Profile Boost" for 3. */
export function textForTerm(
  text: string,
  plan: Pick<PricedPlan, 'resources'>,
  months: number,
): string {
  const boost = plan.resources.find((r) => r.unit === 'BOOST_DAYS')?.quantity ?? 0;
  if (months < 2 || !boost) return text;
  return text.replace(new RegExp(`\\b${boost} days\\b`, 'g'), `${boost * months} days`);
}

/** The credits an option gives, in words: "21 days of Profile Boost", "15 AI resume parses, 5 a month". */
export function creditLines(
  plan: Pick<PricedPlan, 'features' | 'resources'>,
  months: number,
): string[] {
  const lines: string[] = [];
  const boost = plan.resources.find((r) => r.unit === 'BOOST_DAYS')?.quantity ?? 0;
  if (boost > 0) lines.push(`${boost * months} days of Profile Boost`);
  const parses =
    plan.features.find((f) => f.key === 'feature.resume_parse' && f.included)?.countableLimit ?? 0;
  if (parses > 0) {
    lines.push(
      months > 1
        ? `${parses * months} AI resume parses, ${parses} a month`
        : `${parses} AI resume parses`,
    );
  }
  return lines;
}

/** The plan's checkout, opened on an option. */
export function checkoutHref(planCode: string, months = 1): string {
  const path = `/billing/checkout/${encodeURIComponent(planCode)}`;
  return months > 1 ? `${path}?months=${months}` : path;
}

/** `?months=3`, or null when it isn't a number of months */
export function monthsParam(value: string | string[] | null | undefined): number | null {
  const months = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(months) && months > 1 && months <= 24 ? months : null;
}
