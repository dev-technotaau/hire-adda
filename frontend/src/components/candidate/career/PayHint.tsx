'use client';

/**
 * Beside the expected-salary fields on the candidate's own profile (27 Nov
 * 2026; STAGE-FEATURES F5, H4): what jobs at their stage pay in their role,
 * with its basis, so the figure they set is realistic. Nothing when fewer than
 * 20 jobs back a figure.
 */

import { lpa, lpaRange } from '@/lib/job-pay';
import { payBasis, usePayInsights } from './PayCard';

export default function PayHint() {
  const { data } = usePayInsights();
  const b = data?.benchmark;
  if (!data || !b || data.enabled === false) return null;
  return (
    <p className="text-xs text-[var(--text-secondary)]">
      Jobs like the one you want pay{' '}
      <span className="font-semibold text-[var(--text)]">{lpaRange(b.low, b.high)}</span> (the
      middle half, median {lpa(b.median)}), {payBasis(data)}.
    </p>
  );
}
