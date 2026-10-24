/**
 * Prometheus metrics for user notifications.
 *
 * Metrics auto-register to prom-client's global registry, so they appear at
 * `GET /metrics` (see `src/routes/metrics.routes.ts`) without any wiring there.
 */
import client from 'prom-client';

/**
 * `notifications_dispatched_total` — every notification handed to a channel
 * after the person's preferences, by channel and category. Drives the
 * NotificationVolumeAnomaly alert: external jobs must never turn into a flood
 * of alerts and digests (external-jobs-free-routes-scope.md §3.12, task 1.13).
 */
export const notificationsDispatchedTotal = new client.Counter({
  name: 'notifications_dispatched_total',
  help: 'Notifications handed to a channel after preference checks, by channel and category',
  labelNames: ['channel', 'category'] as const,
});

/** A category as a bounded label: the code's own snake_case names, else "other". */
export function notificationCategoryLabel(category: string | null | undefined): string {
  if (!category) return 'none';
  return /^[a-z][a-z0-9_]{0,39}$/.test(category) ? category : 'other';
}
