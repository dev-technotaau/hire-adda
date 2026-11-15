/**
 * Text helpers for Flow screens. Pure: no database, so the designs' tests can
 * build every screen from fixtures.
 *
 * Meta rejects a screen whose dynamic text breaks a component's limit (an option
 * title over 30 characters, a description over 300) or is empty, and the
 * customer sees only "something went wrong", so everything a screen shows goes
 * through `clip` / `filled` on its way out.
 */

/** One line, whitespace collapsed, cut to `max` characters with an ellipsis. */
export function clip(text: string | null | undefined, max: number): string {
  const one = (text ?? '').replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  return `${one.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Several lines kept, each tidied, the whole cut to `max` characters. */
export function clipLines(text: string | null | undefined, max: number): string {
  const lines = (text ?? '')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  if (lines.length <= max) return lines;
  return `${lines.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Text components refuse an empty string, so an empty value shows `fallback`. */
export function filled(text: string | null | undefined, fallback: string): string {
  const t = (text ?? '').trim();
  return t.length > 0 ? t : fallback;
}

const IN_DIGITS = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

function money(amount: number, currency: string): string {
  return currency === 'INR'
    ? `₹${IN_DIGITS.format(amount)}`
    : `${currency} ${IN_DIGITS.format(amount)}`;
}

const PER: Record<string, string> = {
  MONTHLY: 'a month',
  ANNUAL: 'a year',
  HOURLY: 'an hour',
};

/** Annual Indian pay reads in lakh ("₹6–9 lakh a year"), the way job boards print it. */
function lakh(amount: number): string {
  const l = amount / 100_000;
  return Number.isInteger(l) ? String(l) : l.toFixed(1).replace(/\.0$/, '');
}

/**
 * A job's pay as a sentence fragment, or null when the employer didn't disclose
 * it (the sanitiser has already removed the numbers then) or gave none.
 */
export function formatPay(job: {
  salaryMin?: number | string | null;
  salaryMax?: number | string | null;
  salaryType?: string | null;
  currency?: string | null;
  salaryNotDisclosed?: boolean | null;
}): string | null {
  if (job.salaryNotDisclosed) return null;
  const min = job.salaryMin != null && job.salaryMin !== '' ? Number(job.salaryMin) : null;
  const max = job.salaryMax != null && job.salaryMax !== '' ? Number(job.salaryMax) : null;
  const lo = min != null && Number.isFinite(min) && min > 0 ? min : null;
  const hi = max != null && Number.isFinite(max) && max > 0 ? max : null;
  if (lo == null && hi == null) return null;
  const currency = job.currency || 'INR';
  const per = PER[job.salaryType ?? ''] ?? '';
  const tail = per ? ` ${per}` : '';

  if (currency === 'INR' && job.salaryType === 'ANNUAL' && (lo ?? hi ?? 0) >= 100_000) {
    if (lo != null && hi != null && hi !== lo) return `₹${lakh(lo)}–${lakh(hi)} lakh${tail}`;
    if (lo != null && hi == null) return `₹${lakh(lo)} lakh+${tail}`;
    if (lo == null && hi != null) return `Up to ₹${lakh(hi)} lakh${tail}`;
    return `₹${lakh(lo as number)} lakh${tail}`;
  }
  if (lo != null && hi != null && hi !== lo) {
    return `${money(lo, currency)}–${IN_DIGITS.format(hi)}${tail}`;
  }
  if (lo != null && hi == null) return `${money(lo, currency)}+${tail}`;
  if (lo == null && hi != null) return `Up to ${money(hi, currency)}${tail}`;
  return `${money(lo as number, currency)}${tail}`;
}

/** "Freshers welcome", "0–2 years", "3+ years", or null when the job says nothing. */
export function formatExperience(
  min: number | null | undefined,
  max: number | null | undefined
): string | null {
  const lo = typeof min === 'number' && min >= 0 ? min : null;
  const hi = typeof max === 'number' && max >= 0 ? max : null;
  if (lo == null && hi == null) return null;
  if ((lo ?? 0) === 0 && (hi ?? 0) === 0) return 'Freshers welcome';
  const years = (n: number) => (n === 1 ? '1 year' : `${n} years`);
  if (lo != null && hi != null && hi > lo) return `${lo}–${years(hi)}`;
  // Equal ends are one figure; a maximum below the minimum is bad data, read as "from"
  if (lo != null) return hi === lo ? years(lo) : `${lo}+ years`;
  return `Up to ${years(hi as number)}`;
}

export const JOB_TYPE_LABEL: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
};

export const WORK_MODE_LABEL: Record<string, string> = {
  ON_SITE: 'On-site',
  REMOTE: 'Work from home',
  HYBRID: 'Hybrid',
};

const DAY = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** "3 Nov 2026", in Indian time (what the customer's calendar says). */
export function shortDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : DAY.format(d);
}

/** A place word from the landing catalogue ("navi-mumbai") as people write it. */
export function placeName(word: string): string {
  return word
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
