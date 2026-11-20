'use client';

import { Crown } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { cn } from '@/lib/utils';

/**
 * A Premium feature's place for someone without it (20 Nov 2026): what it
 * does, and the way to it. The upgrade modal names the feature and its plan
 * (Candidate Premium by default; an employer plan's own words when given).
 */
export default function PremiumTeaser({
  feature,
  title,
  text,
  className,
  cta = 'Unlock with Premium',
  tooltip = 'See Candidate Premium',
}: {
  feature: string;
  title: string;
  text: string;
  className?: string;
  /** The button's words */
  cta?: string;
  tooltip?: string;
}) {
  const upgrade = useUpgradeModal();
  return (
    <div
      className={cn(
        'border-primary/30 bg-primary/5 flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4',
        className,
      )}
    >
      <span className="bg-primary/10 text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
        <Crown className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-semibold text-[var(--text)]">{title}</p>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{text}</p>
      </div>
      <span className="ml-auto shrink-0">
        <Button size="sm" onClick={() => upgrade.open({ feature })} tooltip={tooltip}>
          {cta}
        </Button>
      </span>
      {upgrade.modal}
    </div>
  );
}
