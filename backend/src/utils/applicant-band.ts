/**
 * How many have applied to a job, as the job pages show it (12 Nov 2026):
 * a band's lower bound, never the exact number (the public sanitiser keeps
 * exact counts out of public payloads). 0 means fewer than 10; then tens up
 * to 90 ("20+"), hundreds up to 900 ("200+"), then thousands ("2,000+").
 */
export function applicantBand(count: number): number {
  if (!Number.isFinite(count) || count < 10) return 0;
  const step = count < 100 ? 10 : count < 1000 ? 100 : 1000;
  return Math.floor(count / step) * step;
}

/** Applications that count as applicants: all but the withdrawn */
export const COUNTED_APPLICATION = { status: { not: 'WITHDRAWN' as const } };
