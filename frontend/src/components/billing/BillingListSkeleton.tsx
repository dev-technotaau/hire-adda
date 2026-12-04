import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';

/**
 * Placeholder rows shaped like the billing lists' rows (orders, invoices,
 * subscriptions) while they load, so the page keeps its shape instead of
 * collapsing to a spinner.
 */
export default function BillingListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_, i) => (
        <Card key={i} padding="md">
          <div className="flex items-center gap-3">
            <Skeleton variant="rect" width={40} height={40} className="shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/5 max-w-60" />
              <Skeleton className="h-3 w-3/5 max-w-80" />
            </div>
            <Skeleton className="hidden h-6 w-28 shrink-0 sm:block" />
          </div>
        </Card>
      ))}
    </div>
  );
}
