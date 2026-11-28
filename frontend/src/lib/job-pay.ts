/**
 * A job's pay in rupees a year, and how it compares with a candidate's
 * (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md EP1, F5, H4).
 * Mirrors the backend's services/job-pay.ts: the job's own salary made yearly
 * (monthly × 12; hourly isn't converted), else what its description says,
 * rupees only. A search result carries it already (payYearlyMin/Max).
 */

export interface JobPayInput {
  salaryMin?: number | string | null;
  salaryMax?: number | string | null;
  salaryType?: string | null;
  currency?: string | null;
  salaryDisclosed?: boolean | null;
  descriptionPayMin?: number | null;
  descriptionPayMax?: number | null;
  payYearlyMin?: number | null;
  payYearlyMax?: number | null;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Rupees a year; null when the job says nothing usable. */
export function yearlyPayOf(job: JobPayInput): { min: number | null; max: number | null } | null {
  const pMin = num(job.payYearlyMin);
  const pMax = num(job.payYearlyMax);
  if (pMin !== null || pMax !== null) return { min: pMin, max: pMax };
  const currency = (job.currency ?? 'INR').toUpperCase();
  if (job.salaryDisclosed !== false && currency === 'INR') {
    const factor = job.salaryType === 'MONTHLY' ? 12 : job.salaryType === 'HOURLY' ? null : 1;
    const min = num(job.salaryMin);
    const max = num(job.salaryMax);
    if (factor !== null && (min !== null || max !== null)) {
      return {
        min: min !== null ? Math.round(min * factor) : null,
        max: max !== null ? Math.round(max * factor) : null,
      };
    }
  }
  const dMin = num(job.descriptionPayMin);
  const dMax = num(job.descriptionPayMax);
  return dMin !== null || dMax !== null ? { min: dMin, max: dMax } : null;
}

/** "₹8 LPA", "₹4.5 LPA" */
export function lpa(rupees: number): string {
  const l = rupees / 100_000;
  return `₹${l >= 10 ? Math.round(l) : Math.round(l * 10) / 10} LPA`;
}

/** "₹4–6 LPA" for a range of rupees a year */
export function lpaRange(low: number, high: number): string {
  if (Math.round(low / 10_000) === Math.round(high / 10_000)) return lpa(low);
  return `${lpa(low).replace(' LPA', '')}–${lpa(high).replace('₹', '')}`;
}

/**
 * A job's pay against a candidate's current pay (EP1): "+25–40% over your
 * current ₹8 LPA", "Up to 10% over…", "Below your current ₹8 LPA". Null
 * when either is unknown.
 */
export function payVsCurrent(
  job: JobPayInput,
  current: number | null | undefined,
): { text: string; tone: 'up' | 'level' | 'down' } | null {
  if (!current || current <= 0) return null;
  const pay = yearlyPayOf(job);
  if (!pay) return null;
  const pct = (v: number) => Math.round(((v - current) / current) * 100);
  const low = pay.min !== null ? pct(pay.min) : null;
  const high = pay.max !== null ? pct(pay.max) : null;
  const top = high ?? low!;
  const bottom = low ?? high!;
  const mine = `your current ${lpa(current)}`;
  if (top < 0) return { text: `Below ${mine}`, tone: 'down' };
  // "Up to …" pay: only its top is known
  if (low === null) {
    return top >= 5
      ? { text: `Up to ${top}% over ${mine}`, tone: 'up' }
      : { text: `About ${mine}`, tone: 'level' };
  }
  if (bottom >= 5) {
    return low !== null && high !== null && high !== low
      ? { text: `+${bottom}–${top}% over ${mine}`, tone: 'up' }
      : { text: `+${bottom}% over ${mine}`, tone: 'up' };
  }
  if (top >= 5) return { text: `Up to ${top}% over ${mine}`, tone: 'up' };
  return { text: `About ${mine}`, tone: 'level' };
}
