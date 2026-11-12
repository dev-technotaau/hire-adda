/**
 * Validation helpers for Indian legal identity codes — PAN, GSTIN, CIN.
 * Shared by the masked inputs' parents (employer onboarding + profile)
 * for save-time gating, including legacy values saved before positional
 * masking existed (which may contain lowercase/junk the inputs can no
 * longer produce).
 */

/** PAN: 5 letters, 4 digits, 1 letter — e.g. AAAAA1234A. */
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/**
 * GSTIN: 2-digit state code + the entity's 10-char PAN + entity code
 * [1-9A-Z] + literal 'Z' + alphanumeric checksum — 15 chars total.
 * This is the government-published shape.
 */
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * CIN: listing char (L/U) + 5-digit NIC code + 2-letter state +
 * 4-digit incorporation year + 3-letter ownership type + 6-digit
 * registration number — 21 chars total (MCA format).
 */
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

/**
 * LLPIN: 3 letters + hyphen + 4 digits — e.g. AAB-1234 (MCA format for
 * Limited Liability Partnerships; LLPs have this instead of a CIN).
 */
export const LLPIN_REGEX = /^[A-Z]{3}-[0-9]{4}$/;

/**
 * TAN: 4 letters + 5 digits + 1 letter — e.g. DELM12345B. Issued to
 * any entity that deducts/collects tax at source (TDS/TCS), which can
 * be a company OR an individual/proprietor employer.
 */
export const TAN_REGEX = /^[A-Z]{4}[0-9]{5}[A-Z]$/;

export const isValidPan = (v: string): boolean => PAN_REGEX.test(v);
export const isValidGstin = (v: string): boolean => GSTIN_REGEX.test(v);
export const isValidCin = (v: string): boolean => CIN_REGEX.test(v);
export const isValidLlpin = (v: string): boolean => LLPIN_REGEX.test(v);
export const isValidTan = (v: string): boolean => TAN_REGEX.test(v);

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * The check character for the first 14 characters of a GSTIN (the GSTN's
 * mod-36 scheme; the backend's utils/gstin.ts uses the same one). Catches a
 * typo in any one place before a reviewer spends time on it.
 */
export function gstinCheckCharacter(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARSET.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARSET[(36 - (sum % 36)) % 36];
}

/** Why a GSTIN can't be right, in words the person who typed it can act on; null when it's fine. */
export function gstinProblem(gstin: string): string | null {
  if (!gstin) return 'Enter your 15-character GSTIN.';
  if (!GSTIN_REGEX.test(gstin)) return 'Enter a valid 15-character GSTIN, e.g. 22AAAAA0000A1Z5.';
  const state = Number(gstin.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97 || state === 99)) {
    return 'The first two digits of a GSTIN are a state code. Check them.';
  }
  if (gstinCheckCharacter(gstin.slice(0, 14)) !== gstin[14]) {
    return "This GSTIN's last character doesn't match the rest, so there's probably a typo. Check it against your GST certificate.";
  }
  return null;
}

/**
 * Characters 3–12 of a GSTIN are, by specification, the entity's PAN.
 * Cross-checking the two catches real data-entry errors (or someone
 * pasting another company's GSTIN). Only meaningful when both values
 * are complete — callers should gate on that before treating a `false`
 * as an error.
 */
export function gstinEmbedsPan(gstin: string, pan: string): boolean {
  return gstin.slice(2, 12) === pan;
}

/** Who holds a PAN, from its 4th character (as the Income Tax Department assigns it). */
const PAN_HOLDERS: Record<string, string> = {
  A: 'association of persons',
  B: 'body of individuals',
  C: 'company',
  E: 'limited liability partnership',
  F: 'firm or LLP',
  G: 'government body',
  H: 'Hindu undivided family',
  J: 'artificial juridical person',
  K: 'Krish (trust)',
  L: 'local authority',
  P: 'individual',
  T: 'trust',
};

const withArticle = (label: string) => `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;

/**
 * Whether a PAN's holder (its 4th character) fits the account: an individual
 * or proprietor has a personal PAN (P); a company with a CIN a company PAN
 * (C); an LLP (an LLPIN) a firm's (F or E). Null when it fits, or when there
 * is nothing to compare yet. The API enforces the same rule
 * (backend utils/legal-identity.ts, `panTypeProblem`), with these words.
 */
export function panTypeProblem(f: {
  pan: string;
  accountType: string | null | undefined;
  cin?: string;
  llpin?: string;
}): string | null {
  const pan = f.pan.trim().toUpperCase();
  if (!isValidPan(pan)) return null;
  const code = pan[3];
  const held = `this one belongs to ${withArticle(PAN_HOLDERS[code] ?? 'unknown holder type')} (its 4th character is ${code})`;
  if (f.accountType === 'INDIVIDUAL') {
    return code === 'P'
      ? null
      : `An individual or proprietor account uses a personal PAN, whose 4th character is P, but ${held}. Enter your personal PAN, or make this a Company / Business account.`;
  }
  if (f.cin?.trim()) {
    return code === 'C'
      ? null
      : `A company with a CIN has a company PAN, whose 4th character is C, but ${held}. Enter the company's PAN, or correct the CIN.`;
  }
  if (f.llpin?.trim()) {
    return code === 'F' || code === 'E'
      ? null
      : `An LLP has a firm PAN, whose 4th character is F or E, but ${held}. Enter the LLP's PAN, or correct the LLPIN.`;
  }
  return null;
}
