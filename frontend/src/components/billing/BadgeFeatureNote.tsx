import { cn } from '@/lib/utils';
import { BADGE_FEATURE_NOTE, isBadgeFeature } from '@/lib/candidate-badge';

/**
 * Under the Verified badge feature wherever plan features are listed: the
 * badge shows once the buyer's ID is verified (lib/candidate-badge.ts).
 * Nothing for any other feature.
 */
export default function BadgeFeatureNote({
  featureKey,
  className,
}: {
  featureKey?: string | null;
  className?: string;
}) {
  if (!isBadgeFeature(featureKey)) return null;
  return (
    <span className={cn('block text-xs font-normal text-[var(--text-muted)]', className)}>
      {BADGE_FEATURE_NOTE}
    </span>
  );
}
