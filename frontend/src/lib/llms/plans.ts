/**
 * The plans as /llms.txt and /llms-full.txt tell them (lib/llms/build.ts):
 * read from the live public catalogue (GET /plans, lib/pricing.server.ts), so
 * a plan, price or feature changed in the admin is right here too, and priced
 * as the plan cards price them (components/billing/PlanCard.tsx): free, a
 * price, or by quote; once for some days, or renewing.
 */
import {
  customCycleDays,
  formatPaise,
  type Plan,
  type PlanBillingCycle,
  type PlanCategory,
  type PlanFeature,
} from '@/types/billing';

import { monthsLabel, termOptions } from '@/lib/plan-terms';

export type PlanAudience = 'candidates' | 'employers' | 'agencies';

/** Who each kind of plan is for. A new kind must be placed here: the compiler says so. */
const AUDIENCE_OF: Record<PlanCategory, PlanAudience> = {
  CANDIDATE_PREMIUM: 'candidates',
  EMPLOYER_JOB_POST: 'employers',
  EMPLOYER_CV_DATABASE: 'employers',
  EMPLOYER_CV_ENTERPRISE_CUSTOM: 'employers',
  EMPLOYER_ASSISTED_HIRING: 'employers',
  VENDOR_CONNECT: 'agencies',
};

/** The plan lines in the order the pricing pages show them */
const CATEGORY_ORDER: Record<PlanCategory, number> = {
  CANDIDATE_PREMIUM: 0,
  EMPLOYER_JOB_POST: 1,
  EMPLOYER_CV_DATABASE: 2,
  EMPLOYER_CV_ENTERPRISE_CUSTOM: 3,
  EMPLOYER_ASSISTED_HIRING: 4,
  VENDOR_CONNECT: 5,
};

/** A plan line's name, as llms-full.txt heads its plans */
export const PLAN_LINE_TITLES: Record<PlanCategory, string> = {
  CANDIDATE_PREMIUM: 'Candidate Premium',
  EMPLOYER_JOB_POST: 'Job posting plans',
  EMPLOYER_CV_DATABASE: 'CV database plans',
  EMPLOYER_CV_ENTERPRISE_CUSTOM: 'CV database for enterprises',
  EMPLOYER_ASSISTED_HIRING: 'Assisted Hiring: we hire for you',
  VENDOR_CONNECT: 'Vendor Connect, for recruitment agencies',
};

/** A renewing plan's period, as words after the price */
const RENEWS: Partial<Record<PlanBillingCycle, string>> = {
  MONTHLY: 'a month',
  QUARTERLY: 'every 3 months',
  HALF_YEARLY: 'every 6 months',
  YEARLY: 'a year',
};

/** Who the plan is for; null for a kind this code doesn't know yet */
export function planAudience(plan: Pick<Plan, 'category'>): PlanAudience | null {
  return AUDIENCE_OF[plan.category] ?? null;
}

/** The plans in the pricing pages' order: by line, then as each line orders them */
export function sortedPlans(plans: readonly Plan[]): Plan[] {
  const line = (p: Plan) => CATEGORY_ORDER[p.category] ?? Number.MAX_SAFE_INTEGER;
  return [...plans].sort(
    (a, b) =>
      line(a) - line(b) || a.displayOrder - b.displayOrder || a.basePricePaise - b.basePricePaise,
  );
}

/** Priced by quote: the cards print "Custom" for these */
export function priceOnRequest(plan: Pick<Plan, 'requiresQuote' | 'isCustom'>): boolean {
  return plan.requiresQuote || plan.isCustom;
}

/**
 * The price and what it buys, in words: "Free, for 7 days", "₹199, paid once,
 * for 30 days", "₹499 every 15 days, renewing automatically", "Priced on
 * request"; a plan's longer options follow its own price. GST is said once for
 * all plans (gstNote) unless a plan's price leaves it out.
 */
export function planPriceLine(plan: Plan): string {
  if (priceOnRequest(plan)) return 'Priced on request';
  const free = plan.basePricePaise === 0;
  const price = free ? 'Free' : formatPaise(plan.basePricePaise, plan.currency);
  const cycleDays = customCycleDays(plan);
  const renews = RENEWS[plan.billingCycle];
  let line: string;
  if (cycleDays) line = `${price} every ${cycleDays} days, renewing automatically`;
  else if (renews) line = `${price} ${renews}, renewing automatically`;
  else if (free) line = plan.validityDays ? `Free, for ${plan.validityDays} days` : 'Free';
  else
    line = plan.validityDays
      ? `${price}, paid once, for ${plan.validityDays} days`
      : `${price}, paid once`;
  if (plan.trialDays > 0) line += `, with a ${plan.trialDays}-day free trial`;
  // The same plan for longer: "or ₹499 for 90 days (3 months, 16% less, …)"
  for (const o of free || cycleDays || renews ? [] : termOptions(plan).slice(1)) {
    line += `, or ${formatPaise(o.pricePaise, plan.currency)} for ${o.days} days (${monthsLabel(o.months)}, ${o.savingPercent}% less, credits ${o.months} times over)`;
  }
  if (!free && !plan.gstInclusive && plan.gstRatePercent > 0)
    line += `, plus ${plan.gstRatePercent}% GST`;
  return line;
}

/**
 * What every plan with a price says about GST, to follow "Prices": "include
 * 18% GST". Null with no priced plan to go by.
 */
export function gstClause(plans: readonly Plan[]): string | null {
  const priced = plans.filter((p) => !priceOnRequest(p) && p.basePricePaise > 0);
  if (priced.length === 0) return null;
  const rates = new Set(priced.map((p) => p.gstRatePercent));
  if (rates.size === 1 && priced.every((p) => p.gstInclusive)) {
    return `include ${[...rates][0]}% GST`;
  }
  return 'include GST, unless a plan says "plus GST"';
}

/** One line of text: no runs of spaces or line breaks */
export function oneLine(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** The plan's own features, in its order: "Label: what it does" */
export function planFeatureLines(plan: Pick<Plan, 'features'>): string[] {
  return [...(plan.features ?? [])]
    .filter((f: PlanFeature) => f.included)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((f) => {
      const label = oneLine(f.label);
      const about = oneLine(f.description);
      return about ? `${label}: ${about}` : label;
    })
    .filter(Boolean);
}
