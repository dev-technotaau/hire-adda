import { cn } from '@/lib/utils';
import {
  benefitIdentity,
  benefitName,
  itemsByPriority,
  matchingPreferredBenefits,
  type BenefitItem,
} from '@/lib/benefits-catalog';
import BenefitIcon from './BenefitIcon';

/**
 * A few of what a job or company offers, as small icons with names (28 Nov
 * 2026): job cards show 3, a company's overview 8 (D5), what candidates look
 * for first leading. With the candidate's own benefits (`preferred`, D12)
 * those lead, marked, and "3 of your benefits" says how many it offers.
 */
export default function BenefitChips({
  items,
  max = 3,
  preferred,
  className,
  showMore = true,
}: {
  items: readonly BenefitItem[];
  max?: number;
  preferred?: readonly string[] | null;
  className?: string;
  /** "+4 more" after the ones shown */
  showMore?: boolean;
}) {
  if (items.length === 0) return null;
  const mine = matchingPreferredBenefits(
    preferred,
    items.map((i) => i.key),
  );
  const mineSet = new Set(mine);
  const ranked = itemsByPriority(items);
  const ordered = [
    ...mine.map((key) => ranked.find((i) => i.key === key)!).filter(Boolean),
    ...ranked.filter((i) => !mineSet.has(i.key)),
  ];
  const shown = ordered.slice(0, max);
  const rest = ordered.length - shown.length;
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {mine.length > 0 && (
        <span className="text-primary text-xs font-semibold">{mine.length} of your benefits</span>
      )}
      {shown.map((item) => {
        const yours = mineSet.has(item.key);
        return (
          <span
            key={benefitIdentity(item)}
            className={cn(
              'inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs',
              yours
                ? 'bg-primary-light text-primary'
                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
            )}
          >
            <BenefitIcon item={item} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{benefitName(item)}</span>
          </span>
        );
      })}
      {showMore && rest > 0 && (
        <span className="text-xs text-[var(--text-muted)]">+{rest} more</span>
      )}
    </div>
  );
}
