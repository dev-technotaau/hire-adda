/**
 * Field rules for forms that must match what the API's Zod schemas accept
 * (backend/src/schemas): the onboarding wizards (candidate.schema.ts,
 * employer.schema.ts) and the admin quick job form (job.schema.ts).
 *
 * The `check*` helpers return the message for the first bad field, or null,
 * so a form can stop the user on a field it shows. The `clean*` helpers
 * shape the final payload: they drop a value the API would refuse, so a
 * stale draft or a resume-parse value with no field in the wizard can't
 * fail the whole save. `saveErrorMessage` names the field when the API
 * refuses one anyway.
 */
import { z } from 'zod';

const emailSchema = z.string().email();

/** The API's email check (`z.string().email()`). */
export function isValidEmail(value: string): boolean {
  return emailSchema.safeParse(value).success;
}

/** An Indian PIN code: exactly 6 digits. */
export function isValidPincode(value: string): boolean {
  return /^\d{6}$/.test(value);
}

/** Whether a date string parses. */
export function isValidDate(value: string): boolean {
  return !Number.isNaN(new Date(value).getTime());
}

/**
 * Adds `https://` to a link typed without a scheme ("linkedin.com/in/me"),
 * which the API's URL check would refuse. Blank stays blank.
 */
export function normalizeUrl(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  return /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Whether a link is a web address: http(s) with a dotted host name.
 * Stricter than the API, which takes any URL that parses, so a slip like
 * "https://myname" is caught instead of saved.
 */
export function isValidWebUrl(value: string): boolean {
  try {
    const { protocol, hostname } = new URL(value);
    return (protocol === 'https:' || protocol === 'http:') && hostname.includes('.');
  } catch {
    return false;
  }
}

export interface NumberRule {
  min?: number;
  max?: number;
  /** Whole numbers only. */
  int?: boolean;
}

function fitsRule(n: number, { min, max, int }: NumberRule): boolean {
  return (
    Number.isFinite(n) &&
    (!int || Number.isInteger(n)) &&
    (min === undefined || n >= min) &&
    (max === undefined || n <= max)
  );
}

// ── Step checks: the message for the first bad field, or null ──────────

/** Links that are filled in but aren't web addresses. */
export function checkUrls(
  fields: ReadonlyArray<readonly [label: string, value: string | undefined]>,
): string | null {
  for (const [label, value] of fields) {
    const url = normalizeUrl(value);
    if (url && !isValidWebUrl(url)) return `Enter a valid link for ${label}, e.g. https://…`;
  }
  return null;
}

/** Text longer than the API stores. */
export function checkLengths(
  fields: ReadonlyArray<readonly [label: string, value: string | undefined, max: number]>,
): string | null {
  for (const [label, value, max] of fields) {
    if ((value ?? '').trim().length > max) return `${label} can be at most ${max} characters`;
  }
  return null;
}

/** A number the API would refuse. Blank passes. */
export function checkNumber(
  label: string,
  value: number | null | undefined,
  rule: NumberRule,
): string | null {
  if (value === undefined || value === null || fitsRule(value, rule)) return null;
  if (rule.int && !Number.isInteger(value)) return `${label} must be a whole number`;
  if (rule.min !== undefined && rule.max !== undefined) {
    return `${label} must be between ${rule.min} and ${rule.max}`;
  }
  return rule.min !== undefined
    ? `${label} must be at least ${rule.min}`
    : `${label} must be at most ${rule.max}`;
}

// ── Payload cleaners: the value the API accepts, or undefined ──────────

/** Trimmed text, cut to `max` characters. Blank gives undefined. */
export function cleanText(value: unknown, max?: number): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return undefined;
  return max === undefined ? trimmed : trimmed.slice(0, max);
}

/** Trimmed text that fits `max`. Longer text is dropped, not cut (a phone, a passport number). */
export function cleanShortText(value: unknown, max: number): string | undefined {
  const text = cleanText(value);
  return text && text.length <= max ? text : undefined;
}

/** A web link, with `https://` added when missing. */
export function cleanUrl(value: unknown): string | undefined {
  const url = normalizeUrl(typeof value === 'string' ? value : '');
  return url && isValidWebUrl(url) ? url : undefined;
}

export function cleanEmail(value: unknown): string | undefined {
  const email = cleanText(value);
  return email && isValidEmail(email) ? email : undefined;
}

export function cleanPincode(value: unknown): string | undefined {
  const pin = typeof value === 'string' ? value.replace(/\s/g, '') : '';
  return isValidPincode(pin) ? pin : undefined;
}

/** A date as an ISO timestamp. One that doesn't parse gives undefined. */
export function cleanDate(value: unknown): string | undefined {
  const text = cleanText(value);
  return text && isValidDate(text) ? new Date(text).toISOString() : undefined;
}

/** A number (or numeric string) that fits `rule`. */
export function cleanNumber(value: unknown, rule: NumberRule = {}): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  return fitsRule(n, rule) ? n : undefined;
}

/** One of `allowed`. */
export function cleanEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined;
}

/**
 * The rows of a list that `clean` keeps (it returns null to drop one), with
 * null values removed first: the API refuses null for an optional field.
 * An empty result gives undefined.
 */
export function cleanRows<T extends object>(
  rows: readonly T[] | undefined,
  clean: (row: T) => T | null,
): T[] | undefined {
  const out = (rows ?? [])
    .map((row) => clean(Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)) as T))
    .filter((row): row is T => row !== null);
  return out.length > 0 ? out : undefined;
}

/** Non-blank strings, each cut to `max`. An empty result gives undefined. */
export function cleanStrings(values: unknown, max?: number): string[] | undefined {
  if (!Array.isArray(values)) return undefined;
  const out = values.map((v) => cleanText(v, max)).filter((v): v is string => v !== undefined);
  return out.length > 0 ? out : undefined;
}

// ── The API's own refusal ───────────────────────────────────────────────

/**
 * The first issue in a VALIDATION_ERROR response: its field path (e.g.
 * `education.0.gradeType`, or '' for a rule across fields) and message. A
 * COMPANY_IDENTITY_CONFLICT (the company matches one already on Hire Adda)
 * names its field the same way.
 */
export function firstInvalidField(err: unknown): { field: string; message: string } | null {
  const e = err as { code?: string; details?: unknown } | null | undefined;
  if (
    (e?.code !== 'VALIDATION_ERROR' && e?.code !== 'COMPANY_IDENTITY_CONFLICT') ||
    !Array.isArray(e.details)
  ) {
    return null;
  }
  const issue = e.details[0] as { field?: unknown; message?: unknown } | undefined;
  if (!issue) return null;
  return {
    field: typeof issue.field === 'string' ? issue.field : '',
    message: typeof issue.message === 'string' && issue.message ? issue.message : 'Invalid value',
  };
}

/** "education.0.gradeType" reads as "Education #1 grade type". */
export function fieldLabel(field: string): string {
  const text = field
    .split('.')
    .map((part) =>
      /^\d+$/.test(part)
        ? `#${Number(part) + 1}`
        : part.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(),
    )
    .join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The toast for a failed save. For a VALIDATION_ERROR it names the first
 * field the API refused ("Pincode: Pincode must be 6 digits") instead of a
 * bare "Validation failed".
 */
export function saveErrorMessage(err: unknown, fallback: string): string {
  const invalid = firstInvalidField(err);
  if (invalid) {
    return invalid.field ? `${fieldLabel(invalid.field)}: ${invalid.message}` : invalid.message;
  }
  const message = (err as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message ? message : fallback;
}
