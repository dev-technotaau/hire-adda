import { Check, Plus } from 'lucide-react';
import BadgeFeatureNote from '@/components/billing/BadgeFeatureNote';
import { cn } from '@/lib/utils';
import type { PlanFeature } from '@/types/billing';
import { PREMIUM_FEATURE_GROUPS } from './catalog';

/**
 * Candidate Premium's features, from the plan itself, in groups (20 Nov 2026;
 * catalog.ts PREMIUM_FEATURE_GROUPS): the checkout and the plan page read
 * the plan's features as the things Premium does (five groups since the
 * career-stage features, 27 Nov 2026). A feature the groups don't
 * name yet lands under "More", so a feature added to the plan always shows.
 */
export default function PremiumFeatureGroups({
  features,
  showDescriptions = false,
  className,
}: {
  features: PlanFeature[];
  /** Each feature's description under it (the plan page) */
  showDescriptions?: boolean;
  className?: string;
}) {
  const included = features
    .filter((f) => f.included)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  const placed = new Set<string>();
  const groups = PREMIUM_FEATURE_GROUPS.map((group) => {
    const items = included.filter((f) => group.keys.includes(f.key) && !placed.has(f.key));
    items.forEach((f) => placed.add(f.key));
    return { ...group, items };
  }).filter((group) => group.items.length > 0);
  const more = included.filter((f) => !placed.has(f.key));
  if (more.length) {
    groups.push({ id: 'more', title: 'More', icon: Plus, keys: [], items: more });
  }

  return (
    <div className={cn('space-y-5', className)}>
      {groups.map((group) => {
        const Icon = group.icon;
        return (
          <section key={group.id} aria-label={group.title}>
            <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-violet-700 uppercase">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-violet-100">
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              {group.title}
            </h3>
            <ul className="mt-2.5 space-y-2">
              {group.items.map((f) => (
                <li key={f.key} className="flex items-start gap-2.5 text-sm leading-snug">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex h-5 w-5 flex-none items-center justify-center rounded-full bg-violet-600 text-white"
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="text-[var(--text)]">
                    <span className={showDescriptions ? 'font-semibold' : undefined}>
                      {f.label}
                    </span>
                    <BadgeFeatureNote featureKey={f.key} />
                    {showDescriptions && f.description && (
                      <span className="mt-0.5 block text-[var(--text-secondary)]">
                        {f.description}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
