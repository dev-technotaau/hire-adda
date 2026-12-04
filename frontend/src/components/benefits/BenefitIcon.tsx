import { PartyPopper } from 'lucide-react';
import {
  BENEFIT_GROUP_ICONS,
  BENEFIT_ICONS,
  CUSTOM_BENEFIT,
  benefitGroupOf,
  type BenefitItem,
} from '@/lib/benefits-catalog';

/**
 * A benefit's icon (lib/benefits-catalog.ts): its own, or for the employer's
 * own item its group's. Never a sparkle (icon conventions).
 */
export default function BenefitIcon({
  item,
  className,
}: {
  item: BenefitItem;
  className?: string;
}) {
  const group = benefitGroupOf(item) ?? '';
  const Icon =
    (item.key !== CUSTOM_BENEFIT ? BENEFIT_ICONS[item.key] : undefined) ??
    BENEFIT_GROUP_ICONS[group] ??
    PartyPopper;
  return <Icon className={className} aria-hidden="true" />;
}

/** A group's icon */
export function BenefitGroupIcon({ group, className }: { group: string; className?: string }) {
  const Icon = BENEFIT_GROUP_ICONS[group] ?? PartyPopper;
  return <Icon className={className} aria-hidden="true" />;
}
