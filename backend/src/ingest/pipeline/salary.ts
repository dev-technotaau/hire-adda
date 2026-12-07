import { SalaryType } from '@prisma/client';

/**
 * Salaries: read what the source states, never guess (master §6.3, §10.5).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Structured min/max/currency/period when the source gives them; otherwise
 * text such as "₹4-7 LPA", "INR 25,000 - 35,000 per month", "15k-20k/month",
 * "$120,000 - $140,000", "Up to 12 LPA". Predicted salaries (Adzuna's
 * salary_is_predicted) are dropped. Daily or weekly pay isn't stored (the
 * schema has annual, monthly and hourly; converting would invent a figure)
 * and is flagged, since weekly pay for unskilled roles is a scam signal.
 */

export interface ParsedSalary {
  min: number | null;
  max: number | null;
  type: SalaryType;
  currency: string;
}

export interface SalaryResult {
  salary: ParsedSalary | null;
  flags: string[];
}

const CURRENCY_SIGNS: Array<[RegExp, string]> = [
  [/₹|\binr\b|\brs\.?(?=\s|\d|$)|\brupees?\b/i, 'INR'],
  [/\$|\busd\b/i, 'USD'],
  [/€|\beur\b/i, 'EUR'],
  [/£|\bgbp\b/i, 'GBP'],
  [/\baed\b/i, 'AED'],
  [/\bsgd\b/i, 'SGD'],
];

/** ISO 4217 codes the runtime knows (Node lists them all). */
const ISO_CURRENCIES: ReadonlySet<string> = new Set(
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : []
);

/** "&#8377;", "&#x20B9;", "&amp;": feeds send currency fields HTML-escaped. */
function decodeEntities(value: string): string {
  const char = (code: number, raw: string) =>
    Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : raw;
  return value
    .replace(/&#x([0-9a-f]{1,6});?/gi, (raw, hex: string) => char(parseInt(hex, 16), raw))
    .replace(/&#(\d{1,7});?/g, (raw, dec: string) => char(Number(dec), raw))
    .replace(/&amp;?/gi, '&')
    .replace(/&nbsp;?/gi, ' ');
}

/**
 * A source's currency field as an ISO 4217 code: a code in any case, a sign or a
 * word ("₹", "Rs.", "rupees", "$"), escaped or not. `undefined` when the source
 * states none; `null` when it states one that can't be read. The first three
 * characters of the field used to be stored as the code: "&AM", from an escaped
 * "&amp;…", made every page that showed the job's salary fail (7 Dec 2026).
 */
export function readCurrency(raw: string | null | undefined): string | null | undefined {
  if (raw === null || raw === undefined) return undefined;
  const value = decodeEntities(raw).trim();
  if (!value) return undefined;
  const code = value.toUpperCase();
  if (/^[A-Z]{3}$/.test(code) && (ISO_CURRENCIES.size === 0 || ISO_CURRENCIES.has(code))) {
    return code;
  }
  return CURRENCY_SIGNS.find(([re]) => re.test(value))?.[1] ?? null;
}

function periodOf(text: string | null | undefined): SalaryType | 'DAY' | 'WEEK' | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (
    /\b(lpa|lakhs?\s+per\s+annum|per\s+annum|p\.?\s?a\.?|annual(ly)?|yearly|per\s+year|\/\s*(yr|year)|a\s+year|ctc|year)\b/.test(
      t
    )
  ) {
    return SalaryType.ANNUAL;
  }
  if (/\b(per\s+month|p\.?\s?m\.?|monthly|\/\s*(mo|month)|a\s+month|month)\b/.test(t)) {
    return SalaryType.MONTHLY;
  }
  if (/\b(per\s+hour|hourly|\/\s*(hr|hour)|an\s+hour|hour)\b/.test(t)) return SalaryType.HOURLY;
  if (/\b(per\s+day|daily|\/\s*day|a\s+day|day)\b/.test(t)) return 'DAY';
  if (/\b(per\s+week|weekly|\/\s*(wk|week)|a\s+week|week)\b/.test(t)) return 'WEEK';
  return null;
}

/**
 * An amount, with its unit when that's a whole word. The "M" in "12000
 * Monthly" isn't a million, nor the one in "12000 min" (1 Dec 2026). Only
 * "pm" and "pa" can come straight after it: "15kpm".
 */
const AMOUNT = String.raw`\d[\d,]*(?:\.\d+)?\s*(?:(?:k|thousands?|l|lacs?|lakhs?|lpa|crs?|crores?|m|mn|millions?)(?:(?![a-z])|(?=p\.?[ma]\b)))?`;
const RANGE = new RegExp(
  `(${AMOUNT})\\s*(?:-|–|—|to)\\s*(?:₹|rs\\.?|inr|\\$|usd|€|£)?\\s*(${AMOUNT})`,
  'i'
);
const SINGLE = new RegExp(`(${AMOUNT})`, 'i');

/** Read a number with an optional unit: "4", "4.5", "4,00,000", "15k", "1.2 cr", "7 lakh". */
function readAmount(raw: string, unitHint: string): number | null {
  const m = raw.match(
    /(\d[\d,]*(?:\.\d+)?)\s*(k|thousands?|l|lac|lacs|lakh|lakhs|lpa|crs?|crore|crores|m|mn|millions?)?\b/i
  );
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const unit = (m[2] ?? unitHint).toLowerCase();
  if (unit === 'k' || unit.startsWith('thousand')) return n * 1_000;
  if (['l', 'lac', 'lacs', 'lakh', 'lakhs', 'lpa'].includes(unit)) return n * 100_000;
  if (['cr', 'crs', 'crore', 'crores'].includes(unit)) return n * 10_000_000;
  if (['m', 'mn', 'million', 'millions'].includes(unit)) return n * 1_000_000;
  return n;
}

/** Parse salary text. */
export function parseSalaryText(text: string | null | undefined): SalaryResult {
  if (!text || !/\d/.test(text)) return { salary: null, flags: [] };
  const t = text.replace(/\s+/g, ' ').trim();
  if (
    /\b(not\s+disclosed|negotiable|as\s+per\s+(industry|company)|competitive|best\s+in\s+(the\s+)?industry)\b/i.test(
      t
    ) &&
    !/\d{2,}/.test(t)
  ) {
    return { salary: null, flags: [] };
  }
  const currency = CURRENCY_SIGNS.find(([re]) => re.test(t))?.[1] ?? 'INR';
  const period = periodOf(t);
  if (period === 'DAY' || period === 'WEEK') {
    return { salary: null, flags: [`SALARY_${period}_RATE`] };
  }
  // A unit after the range applies to both ends: "4-7 LPA", "15-20k".
  const trailingUnit =
    t.match(/\d\s*(k|thousand|lakhs?|lacs?|lpa|cr(?:ores?)?|million|mn)\b/i)?.[1] ?? '';
  const range = t.match(RANGE);
  let min: number | null = null;
  let max: number | null = null;
  if (range) {
    min = readAmount(range[1], trailingUnit);
    max = readAmount(range[2], trailingUnit);
  } else {
    const single = t.match(SINGLE);
    const value = single ? readAmount(single[1], trailingUnit) : null;
    if (value === null) return { salary: null, flags: [] };
    if (/\b(up\s*to|upto|max(imum)?|not\s+more\s+than)\b/i.test(t)) max = value;
    else if (/\b(from|min(imum)?|starting|at\s+least|\+)\b/i.test(t) || /\d\s*\+/.test(t)) {
      min = value;
    } else {
      min = value;
      max = value;
    }
  }
  return finalise({ min, max, currency, period, lpaHint: /lpa|lakh|lac/i.test(t) });
}

function finalise(args: {
  min: number | null;
  max: number | null;
  currency: string;
  period: SalaryType | null;
  lpaHint?: boolean;
}): SalaryResult {
  const flags: string[] = [];
  let { min, max } = args;
  if (min !== null && min <= 0) min = null;
  if (max !== null && max <= 0) max = null;
  if (min === null && max === null) return { salary: null, flags };
  if (min !== null && max !== null && min > max) {
    // Contradictory: kept out of the job, and a moderation signal.
    return { salary: null, flags: ['SALARY_MIN_ABOVE_MAX'] };
  }
  let type = args.period;
  if (!type) {
    // Without a stated period the size decides only for rupees, where the
    // conventions are unambiguous: lakhs are annual; 4–6 digit sums monthly.
    const ref = max ?? min ?? 0;
    if (args.currency === 'INR') {
      if (args.lpaHint || ref >= 300_000) type = SalaryType.ANNUAL;
      else if (ref >= 3_000) type = SalaryType.MONTHLY;
    } else if (ref >= 10_000) {
      type = SalaryType.ANNUAL;
    }
  }
  if (!type) return { salary: null, flags: ['SALARY_PERIOD_UNKNOWN'] };
  return {
    salary: {
      min: min !== null ? Math.round(min) : null,
      max: max !== null ? Math.round(max) : null,
      type,
      currency: args.currency,
    },
    flags,
  };
}

/** Salary from structured fields, falling back to text. */
export function parseSalary(input: {
  min?: number | null;
  max?: number | null;
  currency?: string | null;
  period?: string | null;
  text?: string | null;
  predicted?: boolean;
}): SalaryResult {
  if (input.predicted) return { salary: null, flags: ['SALARY_PREDICTED_DROPPED'] };
  const hasStructured =
    (typeof input.min === 'number' && input.min > 0) ||
    (typeof input.max === 'number' && input.max > 0);
  if (hasStructured) {
    const period = periodOf(input.period ?? null) ?? periodOf(input.text ?? null);
    if (period === 'DAY' || period === 'WEEK') {
      return { salary: null, flags: [`SALARY_${period}_RATE`] };
    }
    // No currency stated means rupees, as before. One stated but unreadable is
    // looked for in the salary text; failing that the figures alone would be a
    // guess, so the salary is left out and flagged.
    const stated = readCurrency(input.currency);
    const currency =
      stated === undefined
        ? 'INR'
        : (stated ?? CURRENCY_SIGNS.find(([re]) => re.test(input.text ?? ''))?.[1] ?? null);
    if (currency === null) return { salary: null, flags: ['SALARY_CURRENCY_UNREADABLE'] };
    return finalise({
      min: typeof input.min === 'number' ? input.min : null,
      max: typeof input.max === 'number' ? input.max : null,
      currency,
      period: period,
    });
  }
  return parseSalaryText(input.text);
}
