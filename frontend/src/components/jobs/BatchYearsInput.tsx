'use client';

/**
 * "Eligible batches" on the job forms (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md H3): the years of passing a
 * job is open to ("2025 and 2026 batch"), picked as chips from six years back
 * to three ahead. Optional: none picked means the job doesn't limit it.
 * Candidates find it with "Open to my degree, branch or batch", and their
 * cards say "Open to the 2026 batch". Used by the posting form, the
 * employer's edit page and the staff editor.
 */

const YEARS_BACK = 6;
const YEARS_AHEAD = 3;

export function batchYearChoices(now = new Date()): number[] {
  const year = now.getFullYear();
  const out: number[] = [];
  for (let y = year - YEARS_BACK; y <= year + YEARS_AHEAD; y++) out.push(y);
  return out;
}

export default function BatchYearsInput({
  value,
  onChange,
  label = 'Eligible Batches',
  helperText = 'Years of passing this job is open to. Leave empty if any batch can apply.',
}: {
  value: number[];
  onChange: (years: number[]) => void;
  label?: string;
  helperText?: string;
}) {
  // Years the job already holds that are outside the offered range stay listed
  const years = [...new Set([...batchYearChoices(), ...value])].sort((a, b) => a - b);
  const toggle = (y: number) =>
    onChange(
      value.includes(y) ? value.filter((v) => v !== y) : [...value, y].sort((a, b) => a - b),
    );
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-[var(--text)]">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {years.map((y) => {
          const on = value.includes(y);
          return (
            <button
              key={y}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(y)}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors ${
                on
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'hover:border-primary/50 border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              {y}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-[var(--text-muted)]">{helperText}</p>
    </div>
  );
}
