import { CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Notification } from '@/types/notification';

/**
 * What became of the work a staff notification asked for, once someone dealt
 * with it ("Approved by Priya", "Waiting on the requester"). The backend
 * marks every admin's copy read and notes it in `metadata.handled`
 * (backend/src/services/staff-work-items.ts).
 */
export function handledOf(
  notification: Notification,
): { outcome: string; by: string | null } | null {
  const handled = notification.metadata?.handled;
  if (!handled || typeof handled !== 'object') return null;
  const { outcome, by } = handled as Record<string, unknown>;
  if (typeof outcome !== 'string') return null;
  return { outcome, by: typeof by === 'string' && by ? by : null };
}

export default function HandledNote({
  notification,
  className,
}: {
  notification: Notification;
  className?: string;
}) {
  const handled = handledOf(notification);
  if (!handled) return null;
  return (
    <p className={cn('flex items-center gap-1 text-xs font-medium text-green-700', className)}>
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {handled.by ? `${handled.outcome} by ${handled.by}` : handled.outcome}
    </p>
  );
}
