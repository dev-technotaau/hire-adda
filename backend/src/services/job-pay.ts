/**
 * A job's pay in rupees a year, from its salary or its description
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md (F5, EP1, H4). A job's own
 * salary comes first, made yearly (monthly × 12; hourly isn't converted, as
 * that would invent hours); else what its description says
 * (`descriptionPayMin`/`Max`, read by ingest/pipeline/requirements.ts, already
 * yearly). Only rupees: a benchmark in mixed currencies would mean nothing.
 * One function for the search index and the pay features, so both agree.
 */

export interface JobPayFields {
  salaryMin?: unknown;
  salaryMax?: unknown;
  salaryType?: string | null;
  currency?: string | null;
  salaryDisclosed?: boolean | null;
  descriptionPayMin?: number | null;
  descriptionPayMax?: number | null;
}

export interface YearlyPay {
  min: number | null;
  max: number | null;
  /** The job's own salary, or read from its description */
  from: 'SALARY' | 'DESCRIPTION';
}

function num(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(String(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Rupees a year; null when the job says nothing usable. */
export function yearlyPay(job: JobPayFields): YearlyPay | null {
  const currency = (job.currency ?? 'INR').toUpperCase();
  if (job.salaryDisclosed !== false && currency === 'INR') {
    const factor = job.salaryType === 'MONTHLY' ? 12 : job.salaryType === 'HOURLY' ? null : 1;
    const min = num(job.salaryMin);
    const max = num(job.salaryMax);
    if (factor !== null && (min !== null || max !== null)) {
      return {
        min: min !== null ? Math.round(min * factor) : null,
        max: max !== null ? Math.round(max * factor) : null,
        from: 'SALARY',
      };
    }
  }
  const dMin = num(job.descriptionPayMin);
  const dMax = num(job.descriptionPayMax);
  if (dMin !== null || dMax !== null) return { min: dMin, max: dMax, from: 'DESCRIPTION' };
  return null;
}

/** A single figure for a range: its middle, or the one end given. */
export function payMidpoint(pay: Pick<YearlyPay, 'min' | 'max'>): number | null {
  if (pay.min !== null && pay.max !== null) return Math.round((pay.min + pay.max) / 2);
  return pay.min ?? pay.max ?? null;
}
