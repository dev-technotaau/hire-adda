/**
 * Whether an address's country is India, or not given. The address forms
 * start from India, so a blank country is an Indian address: its pincode must
 * be 6 digits. Any other country's postal code is its own format. Matches the
 * frontend's isIndiaCountry (frontend/src/utils/address.ts).
 */
export function isIndiaOrUnset(country: string | null | undefined): boolean {
  const c = (country ?? '').trim().toLowerCase();
  return !c || c === 'in' || c === 'ind' || /\b(india|bharat)\b/.test(c);
}

/** A postal code's shape in any country: letters, digits, spaces and hyphens. */
export const POSTAL_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}$/;

/** An address's pincode: 6 digits in India (or no country), the postal-code shape elsewhere. */
export function isValidPincodeFor(pincode: string, country: string | null | undefined): boolean {
  return isIndiaOrUnset(country) ? /^\d{6}$/.test(pincode) : POSTAL_CODE_PATTERN.test(pincode);
}
