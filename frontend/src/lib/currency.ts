/**
 * Currency formatting helpers for the structured currency fields
 * (CurrencyAmountInput consumers).
 */

/**
 * The code itself when Intl can format money in it, else null. Codes come from
 * job sources, plans and settings, and Intl throws on a malformed one: a job
 * imported with currency "&AM" took down the whole job list that showed its
 * salary (7 Dec 2026).
 */
export function formattableCurrency(code: string | null | undefined): string | null {
  const upper = code?.trim().toUpperCase();
  if (!upper || !/^[A-Z]{3}$/.test(upper)) return null;
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: upper });
    return upper;
  } catch {
    return null;
  }
}

/**
 * Compact human display for large money values — "₹50 Cr" (en-IN
 * digit grouping/units for INR), "$50M", "€2.5M". Used as the
 * dual-written display string for Total Funding Raised so every legacy
 * read site (company page, profile preview, super-admin, review steps)
 * keeps rendering a friendly string without knowing about the
 * structured columns.
 */
export function formatCompactCurrency(amount: number, code: string): string {
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en', {
      style: 'currency',
      currency: code,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(amount);
  } catch {
    // Unknown/invalid code — degrade to "CODE 1,234,567".
    return `${code} ${amount.toLocaleString()}`;
  }
}
