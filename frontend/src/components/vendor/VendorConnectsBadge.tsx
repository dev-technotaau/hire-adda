'use client';

import Badge from '@/components/ui/Badge';
import Tooltip from '@/components/ui/Tooltip';
import { useEntitlements } from '@/hooks/use-entitlements';

/** "7 Dec": the date a cycle's connects run until */
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/**
 * Vendor Connect's employer connects (22 Nov 2026): how many of this cycle's
 * are left and until when. One unlocks an employer's contact for good; unused
 * ones don't carry over (PlanResource VENDOR_LEAD, carry-forward 0). Nothing
 * shows without a pool (no plan, or Hire Adda staff).
 */
export default function VendorConnectsBadge({ className }: { className?: string }) {
  const { snapshot, remaining, allocated } = useEntitlements();
  const total = allocated('VENDOR_LEAD');
  if (!snapshot || total <= 0) return null;
  const left = remaining('VENDOR_LEAD');
  const until = snapshot.entitlements
    .filter((e) => e.status === 'ACTIVE' && e.resources.some((r) => r.unit === 'VENDOR_LEAD'))
    .map((e) => e.validUntil)
    .sort()[0];
  return (
    <Tooltip
      content={`One connect unlocks an employer's contact person, email and phone for good. Unused connects don't carry over${
        until ? `: these last until ${shortDate(until)}` : ''
      }.`}
    >
      <Badge variant={left > 0 ? 'neutral' : 'warning'} className={className}>
        {left} of {total} connects left{until ? ` · until ${shortDate(until)}` : ''}
      </Badge>
    </Tooltip>
  );
}
