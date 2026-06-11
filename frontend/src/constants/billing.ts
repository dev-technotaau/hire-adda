/**
 * Billing constants mirrored from the backend (src/constants/index.ts).
 * Keep the two lists in sync — the backend enforces; this only drives UI.
 */

/**
 * Plans purchasable in multiple units per checkout (and re-purchasable
 * any time as a same-plan top-up). Quantity multiplies the price and the
 * plan's countable credits; listing durations and seats are unchanged.
 */
export const MULTI_QUANTITY_PLAN_CODES = [
  'EMP_STANDARD',
  'EMP_PREMIUM',
  'CVDB_LITE',
  'CVDB_PRO',
] as const;

/** Maximum plan units in a single checkout. */
export const MAX_PLAN_PURCHASE_QUANTITY = 3;

export function isMultiQuantityPlan(code: string | undefined | null): boolean {
  return !!code && (MULTI_QUANTITY_PLAN_CODES as readonly string[]).includes(code);
}
