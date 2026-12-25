/** Pay of several jobs on one scale: rupees a year (services/job-pay.ts), its middle half and middle. */
import { payMidpoint, yearlyPay, type JobPayFields } from '../services/job-pay';

export interface PayRange {
  jobs: number;
  low: number;
  median: number;
  high: number;
}

const at = (sorted: number[], share: number): number => {
  const i = (sorted.length - 1) * share;
  const below = Math.floor(i);
  const next = sorted[Math.min(below + 1, sorted.length - 1)];
  return Math.round(sorted[below] + (next - sorted[below]) * (i - below));
};

/**
 * The range of the jobs that state their pay; null with fewer than `least`.
 * Monthly pay is made yearly, hidden pay is left out: the old average took
 * "25,000 a month" and "6,00,000 a year" as they stood.
 */
export function rangeOfPay(jobs: JobPayFields[], least = 1): PayRange | null {
  const pays = jobs
    .map((j) => {
      const pay = yearlyPay(j);
      return pay && payMidpoint(pay);
    })
    .filter((n): n is number => typeof n === 'number' && n > 0)
    .sort((a, b) => a - b);
  if (pays.length < Math.max(1, least)) return null;
  return { jobs: pays.length, low: at(pays, 0.25), median: at(pays, 0.5), high: at(pays, 0.75) };
}
