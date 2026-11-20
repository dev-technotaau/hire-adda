'use client';

import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { MatchSummary } from '@/types/match';

interface MatchDetailsProps {
  match: Pick<MatchSummary, 'reasons' | 'gaps' | 'matchedSkills' | 'missingSkills'>;
  /** Whose words: "You have" or "Has" */
  perspective?: 'candidate' | 'employer';
  /** Fewer lines, for cards */
  compact?: boolean;
}

/**
 * Why a match is what it is: what fits, what doesn't, and the job's skills
 * the candidate has or doesn't list (19 Nov 2026).
 */
export default function MatchDetails({
  match,
  perspective = 'candidate',
  compact = false,
}: MatchDetailsProps) {
  const reasons = compact ? match.reasons.slice(0, 3) : match.reasons;
  const gaps = compact ? match.gaps.slice(0, 2) : match.gaps;
  const skillsShown = compact ? 6 : 12;
  return (
    <div className="space-y-2 text-sm">
      {reasons.length > 0 && (
        <ul className="space-y-1">
          {reasons.map((reason) => (
            <li key={reason} className="flex items-start gap-1.5 text-[var(--text-secondary)]">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success-dark)]" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}
      {gaps.length > 0 && (
        <ul className="space-y-1">
          {gaps.map((gap) => (
            <li key={gap} className="flex items-start gap-1.5 text-[var(--text-muted)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-dark)]" />
              <span>{gap}</span>
            </li>
          ))}
        </ul>
      )}
      {(match.matchedSkills.length > 0 || match.missingSkills.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {match.matchedSkills.slice(0, skillsShown).map((skill) => (
            <span
              key={`have-${skill}`}
              className="inline-flex items-center gap-0.5 rounded-md bg-[var(--success-light)] px-2 py-0.5 text-xs font-medium text-[var(--success-dark)]"
            >
              <CheckCircle2 className="h-3 w-3" aria-hidden />
              {skill}
            </span>
          ))}
          {match.missingSkills.slice(0, skillsShown).map((skill) => (
            <span
              key={`miss-${skill}`}
              className="inline-flex items-center rounded-md border border-dashed border-[var(--border)] px-2 py-0.5 text-xs text-[var(--text-muted)]"
              aria-label={
                perspective === 'candidate'
                  ? `${skill}: not on your profile`
                  : `${skill}: not listed`
              }
            >
              {skill}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
