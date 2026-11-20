'use client';

import { Target } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import type { MatchLabel } from '@/types/match';

/**
 * A match score's colours by its word (19 Nov 2026): Excellent 85+, Strong
 * 70+, Good 55+, Fair 40+, Low. Theme tokens, so dark mode follows.
 */
const TONES: Record<MatchLabel, string> = {
  Excellent: 'bg-[var(--success-light)] text-[var(--success-dark)]',
  Strong: 'bg-primary/10 text-primary',
  Good: 'bg-[var(--info-light)] text-blue-700 dark:text-blue-300',
  Fair: 'bg-[var(--warning-light)] text-[var(--warning-dark)]',
  Low: 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
};

export function matchTone(label: MatchLabel): string {
  return TONES[label] ?? TONES.Low;
}

const SIZES = {
  xs: { box: 'gap-0.5 px-1.5 py-0.5 text-[10px]', icon: 'h-2.5 w-2.5' },
  sm: { box: 'gap-1 px-2 py-0.5 text-xs', icon: 'h-3 w-3' },
  md: { box: 'gap-1 px-2.5 py-1 text-sm', icon: 'h-3.5 w-3.5' },
} as const;

interface MatchBadgeProps {
  /** 0–100 */
  score: number;
  label: MatchLabel;
  /** For the tooltip: the first reason and gap */
  reasons?: string[];
  gaps?: string[];
  size?: keyof typeof SIZES;
  /** "86% · Excellent match" instead of "86% match" */
  withLabel?: boolean;
  className?: string;
}

/** "86% match": how well a job fits a candidate (or a candidate a job). */
export default function MatchBadge({
  score,
  label,
  reasons = [],
  gaps = [],
  size = 'sm',
  withLabel = false,
  className = '',
}: MatchBadgeProps) {
  const tip = [`${label} match`, reasons[0], gaps[0]].filter(Boolean).join(' · ');
  return (
    <Tooltip content={tip} inline>
      <span
        className={`inline-flex shrink-0 items-center rounded-full font-semibold whitespace-nowrap ${SIZES[size].box} ${matchTone(label)} ${className}`}
      >
        <Target className={SIZES[size].icon} aria-hidden />
        {withLabel ? `${score}% · ${label} match` : `${score}% match`}
      </span>
    </Tooltip>
  );
}

/** The score in a ring with its word below, for a card's corner. */
export function MatchRing({ score, label }: { score: number; label: MatchLabel }) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5">
      <div
        className={`flex h-12 w-12 items-center justify-center rounded-full ${matchTone(label)}`}
        aria-label={`${score}% match, ${label}`}
      >
        <span className="text-sm font-bold">{score}%</span>
      </div>
      <span className="text-[10px] font-medium text-[var(--text-muted)]">{label}</span>
    </div>
  );
}
