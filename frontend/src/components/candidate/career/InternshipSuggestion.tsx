'use client';

/**
 * Under a fresher's job types (27 Nov 2026; docs/candidate-career-stage/PLAN.md
 * §5.7): internships, one click away, when they aren't picked. A suggestion
 * only: nothing is picked for them, and match scores don't change.
 */

export default function InternshipSuggestion({
  types,
  onAdd,
}: {
  /** The job types picked now */
  types: readonly string[] | undefined;
  onAdd: () => void;
}) {
  if (types?.includes('INTERNSHIP')) return null;
  return (
    <button
      type="button"
      onClick={onAdd}
      className="text-primary mt-1 cursor-pointer text-xs font-medium hover:underline"
    >
      + Internships too: many freshers start with one
    </button>
  );
}
