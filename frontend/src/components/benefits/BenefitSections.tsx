import { cn } from '@/lib/utils';
import {
  benefitIdentity,
  benefitName,
  benefitSections,
  type BenefitItem,
} from '@/lib/benefits-catalog';
import BenefitIcon, { BenefitGroupIcon } from './BenefitIcon';

/**
 * What a company or a job offers, as its pages show it (28 Nov 2026;
 * docs/benefits-and-job-fields/PLAN.md sections 4–5): a card per group with
 * its icon, each item with its own, notes in small type. A group with
 * nothing in it doesn't show. `highlight`: the candidate's own benefits,
 * marked where the list has them.
 */
export default function BenefitSections({
  items,
  highlight,
  className,
  columns = 2,
}: {
  items: readonly BenefitItem[];
  highlight?: ReadonlySet<string>;
  className?: string;
  /** Cards side by side from small screens up */
  columns?: 1 | 2 | 3;
}) {
  const sections = benefitSections(items);
  if (sections.length === 0) return null;
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-3',
        columns >= 2 && 'sm:grid-cols-2',
        columns === 3 && 'lg:grid-cols-3',
        className,
      )}
    >
      {sections.map(({ group, items: groupItems }) => (
        <div
          key={group.key}
          className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
        >
          <div className="mb-3 flex items-center gap-2.5">
            <span className="bg-primary-light flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
              <BenefitGroupIcon group={group.key} className="text-primary h-4 w-4" />
            </span>
            <h4 className="text-sm font-semibold text-[var(--text)]">{group.label}</h4>
          </div>
          <ul className="space-y-2">
            {groupItems.map((item) => {
              const mine = highlight?.has(item.key);
              return (
                <li key={benefitIdentity(item)} className="flex items-start gap-2.5">
                  <BenefitIcon
                    item={item}
                    className={cn(
                      'mt-0.5 h-4 w-4 shrink-0',
                      mine ? 'text-primary' : 'text-[var(--text-secondary)]',
                    )}
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-[var(--text)]">
                      {benefitName(item)}
                      {mine && (
                        <span className="text-primary ml-1.5 text-xs font-medium">· yours</span>
                      )}
                    </p>
                    {item.note && <p className="text-xs text-[var(--text-muted)]">{item.note}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
