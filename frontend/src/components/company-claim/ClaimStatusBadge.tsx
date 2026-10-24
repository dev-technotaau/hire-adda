import Badge from '@/components/ui/Badge';
import { CLAIM_STATUS_LABEL, type ClaimStatus } from '@/types/company-claim';

const VARIANT: Record<
  ClaimStatus,
  'success' | 'warning' | 'error' | 'info' | 'neutral' | 'secondary'
> = {
  SUBMITTED: 'warning',
  RESUBMITTED: 'warning',
  INFO_REQUESTED: 'info',
  APPROVED: 'secondary',
  COMPLETED: 'success',
  REJECTED: 'error',
  EXPIRED: 'neutral',
  CANCELLED: 'neutral',
};

/** A company claim's status as a coloured pill. */
export default function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  return (
    <Badge variant={VARIANT[status]} size="sm" className="whitespace-nowrap">
      {CLAIM_STATUS_LABEL[status]}
    </Badge>
  );
}
