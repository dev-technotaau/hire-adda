/**
 * Whether an address's country is India. A blank country counts: the address
 * forms start from India, and most addresses are Indian. Matches the
 * backend's isIndiaOrUnset (utils/country.ts), which checks the pincode.
 */
export function isIndiaCountry(country: string | undefined | null): boolean {
  const c = (country ?? '').trim().toLowerCase();
  return !c || c === 'in' || c === 'ind' || /\b(india|bharat)\b/.test(c);
}

/** An Indian pincode is 6 digits; other countries' postal codes vary. */
export function isValidPostalCode(code: string, country: string | undefined | null): boolean {
  const c = code.replace(/\s/g, '');
  return isIndiaCountry(country)
    ? /^\d{6}$/.test(c)
    : /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}$/.test(code.trim());
}

/** The postal code to save: an Indian one without spaces; one that isn't valid is left out. */
export function cleanPostalCode(
  value: unknown,
  country: string | undefined | null,
): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  if (!isValidPostalCode(value, country)) return undefined;
  return isIndiaCountry(country) ? value.replace(/\s/g, '') : value.trim();
}

/** What's wrong with a pincode typed for this country, or null. */
export function postalCodeProblem(
  value: string,
  country: string | undefined | null,
): string | null {
  if (!value.trim() || isValidPostalCode(value, country)) return null;
  return isIndiaCountry(country) ? 'Pincode must be 6 digits' : 'Enter a valid postal code';
}
