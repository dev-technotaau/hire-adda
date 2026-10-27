/**
 * GSTIN checks for company verification.
 *
 * A GSTIN is 15 characters: a 2-digit state code, the holder's PAN (10),
 * an entity number, the letter Z and a check character. The check character
 * is computed from the first 14 with the GSTN's mod-36 scheme, so a typo in
 * any one place is caught before a reviewer spends time on the request.
 * Verified against real GSTINs (Hire Adda's own, 03EBLPK4190M1ZA, among them).
 */

import { GSTIN_REGEX } from '../schemas/company-claim.schema';

const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** State codes the GSTN issues: 01–38, 97 (other territory), 99 (centre jurisdiction). */
function knownStateCode(code: string): boolean {
  const n = Number(code);
  return (n >= 1 && n <= 38) || n === 97 || n === 99;
}

/** Upper-case, without spaces or dashes; null for anything that isn't a string. */
export function normalizeGstin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/[\s-]/g, '').toUpperCase();
  return v || null;
}

/** The check character for the first 14 characters of a GSTIN. */
export function gstinCheckCharacter(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = CHARSET.indexOf(first14[i]);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36];
}

export interface GstinCheck {
  /** 15 characters in the published shape */
  formatValid: boolean;
  /** the state code is one the GSTN issues */
  stateValid: boolean;
  /** the last character matches the first 14 */
  checksumValid: boolean;
  /** characters 3–12: the holder's PAN */
  pan: string | null;
  stateCode: string | null;
}

export function checkGstin(gstin: string): GstinCheck {
  const formatValid = GSTIN_REGEX.test(gstin);
  if (!formatValid) {
    return { formatValid, stateValid: false, checksumValid: false, pan: null, stateCode: null };
  }
  return {
    formatValid,
    stateValid: knownStateCode(gstin.slice(0, 2)),
    checksumValid: gstinCheckCharacter(gstin.slice(0, 14)) === gstin[14],
    pan: gstin.slice(2, 12),
    stateCode: gstin.slice(0, 2),
  };
}

/** Why a GSTIN can't be right, in words the person who typed it can act on; null when it's fine. */
export function gstinProblem(gstin: string | null): string | null {
  if (!gstin) return 'Enter your 15-character GSTIN.';
  const check = checkGstin(gstin);
  if (!check.formatValid) return 'Enter a valid 15-character GSTIN, e.g. 22AAAAA0000A1Z5.';
  if (!check.stateValid) return 'The first two digits of a GSTIN are a state code. Check them.';
  if (!check.checksumValid) {
    return "This GSTIN's last character doesn't match the rest, so there's probably a typo. Check it against your GST certificate.";
  }
  return null;
}
