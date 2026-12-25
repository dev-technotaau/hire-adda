import { CANDIDATE_PREMIUM_CODE, CANDIDATE_PREMIUM_PRICES } from '@/constants/billing';
import { usePlans } from '@/hooks/use-plans';
import { bestLonger, termOptions, type PricedPlan, type TermOption } from '@/lib/plan-terms';

/**
 * Candidate Premium with its live prices, for the pages that offer it outside
 * the plan cards (23 Dec 2026; "₹199/month" was typed into a dozen of them).
 * The usual prices show until the catalogue has loaded, or when it can't be
 * read. Null when the catalogue has loaded and the plan isn't on sale.
 */
export function useCandidatePremium(): {
  plan: PricedPlan;
  options: TermOption[];
  /** The longer option that saves the most */
  longer: TermOption | null;
} | null {
  // The same list as the Premium card beside jobs, so a page asks once
  const { data } = usePlans({ category: 'CANDIDATE_PREMIUM' });
  const live = data?.find((p) => p.code === CANDIDATE_PREMIUM_CODE && p.status === 'ACTIVE');
  if (data && !live) return null;
  const plan: PricedPlan = live ?? CANDIDATE_PREMIUM_PRICES;
  return { plan, options: termOptions(plan), longer: bestLonger(plan) };
}
