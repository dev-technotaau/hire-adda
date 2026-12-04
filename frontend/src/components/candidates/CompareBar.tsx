'use client';

import { X, GitCompareArrows } from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { useBottomBar } from '@/hooks/use-bottom-bar';
import type { CandidateProfile } from '@/types/candidate';

interface CompareBarProps {
  candidates: CandidateProfile[];
  onRemove: (candidateId: string) => void;
  onClear: () => void;
  onCompare: () => void;
}

export default function CompareBar({ candidates, onRemove, onClear, onCompare }: CompareBarProps) {
  // The floating buttons in the corner move up above this tray
  const barRef = useBottomBar();
  if (candidates.length === 0) return null;

  return (
    // pb-safe / px-safe: clear of an iPhone's home indicator and, on its side, its notch
    <div
      ref={barRef}
      className="pb-safe px-safe fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-white/95 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur-sm"
    >
      {/* On a phone the picks get their own row above the label and buttons */}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap">
        <GitCompareArrows className="text-primary h-4 w-4 shrink-0" />
        <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)]">
          Compare ({candidates.length}/3)
        </span>

        <div className="flex flex-1 items-center gap-2 overflow-x-auto max-sm:order-first max-sm:basis-full">
          {candidates.map((candidate) => {
            const name = candidate.user
              ? `${candidate.user.firstName || ''} ${candidate.user.lastName || ''}`.trim()
              : 'Anonymous';
            return (
              <span
                key={candidate.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs whitespace-nowrap text-[var(--text)]"
              >
                {name}
                <Tooltip content={`Remove ${name}`}>
                  <button
                    type="button"
                    onClick={() => onRemove(candidate.id)}
                    className="tap-area cursor-pointer rounded-full p-0.5 transition-colors hover:bg-[var(--bg-tertiary)]"
                    aria-label={`Remove ${name} from comparison`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Tooltip>
              </span>
            );
          })}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="text-xs"
            tooltip="Clear all selected candidates"
          >
            Clear
          </Button>
          <Button
            size="sm"
            onClick={onCompare}
            disabled={candidates.length < 2}
            className="text-xs"
            tooltip="Compare selected candidates side by side"
          >
            Compare
          </Button>
        </div>
      </div>
    </div>
  );
}
