/**
 * Prometheus metrics of the external jobs engine (master §6.9, task 1.13).
 *
 * They register on prom-client's global registry: the API pods export them at
 * GET /metrics (routes/metrics.routes.ts), and the ingest worker on its own
 * metrics port (ingest-worker.ts). Labels are bounded: sources and hosts are
 * the configured ones, outcomes and statuses are fixed sets.
 */
import client from 'prom-client';

export const ingestRunsTotal = new client.Counter({
  name: 'job_ingest_runs_total',
  help: "External job ingest runs by source, operation and final status (BLOCKED: a board run its employer's robots.txt refused, FAILED in the database)",
  labelNames: ['source', 'operation', 'status'] as const,
});

export const ingestItemsTotal = new client.Counter({
  name: 'job_ingest_items_total',
  help: 'Items processed by the ingest pipeline, by source and outcome',
  labelNames: ['source', 'outcome'] as const,
});

export const ingestRunDuration = new client.Histogram({
  name: 'job_ingest_run_duration_seconds',
  help: 'Duration of ingest runs',
  labelNames: ['source', 'operation'] as const,
  buckets: [1, 5, 15, 30, 60, 120, 300, 600, 1200, 2400, 3600],
});

export const ingestLastSuccess = new client.Gauge({
  name: 'job_ingest_last_success_timestamp',
  help: "Unix seconds of each source's last successful read (a source with boards: its boards' latest)",
  labelNames: ['source'] as const,
});

export const ingestCadenceSeconds = new client.Gauge({
  name: 'job_ingest_cadence_seconds',
  help: "Each active source's fetch cadence (a source with boards: the shortest gap planned for a healthy board), for the SourceSilent alert",
  labelNames: ['source'] as const,
});

export const ingestActiveJobs = new client.Gauge({
  name: 'job_ingest_active_jobs',
  help: 'Live external jobs by source',
  labelNames: ['source'] as const,
});

export const ingestHttpRequests = new client.Counter({
  name: 'job_ingest_http_requests_total',
  help: 'Outbound requests of the ingest HTTP client, by host bucket and status code',
  labelNames: ['host', 'code'] as const,
});

export const ingestLimitUsed = new client.Gauge({
  name: 'job_ingest_limit_used',
  help: "Today's use (IST) of each daily limit of the crawler: new_websites, missing_pages, notices, link_checks",
  labelNames: ['limit'] as const,
});

export const ingestLimitMax = new client.Gauge({
  name: 'job_ingest_limit_max',
  help: 'Each daily limit of the crawler, as set in Settings',
  labelNames: ['limit'] as const,
});

export const ingestLimitDaysReached = new client.Gauge({
  name: 'job_ingest_limit_days_reached',
  help: 'Days running each daily limit of the crawler was reached, up to today or yesterday',
  labelNames: ['limit'] as const,
});

export const ingestProxyUp = new client.Gauge({
  name: 'job_ingest_proxy_up',
  help: "1 while a page of ours can be fetched through the crawler's proxy (checked every minute)",
});

export const ingestProxyCertExpiry = new client.Gauge({
  name: 'job_ingest_proxy_cert_expiry_timestamp',
  help: "Unix seconds at which the certificate of the crawler's proxy runs out",
});

export const ingestProxyMonthBytes = new client.Gauge({
  name: 'job_ingest_proxy_month_bytes',
  help: "Traffic of the crawler's proxy this month (UTC), in and out, worked out from our connections to it",
});

export const ingestProxyMonthAllowance = new client.Gauge({
  name: 'job_ingest_proxy_month_allowance_bytes',
  help: "Monthly traffic allowance of the crawler's server",
});

export const ingestRequestLogWait = new client.Gauge({
  name: 'job_ingest_request_log_wait_seconds',
  help: "How long the oldest line of the crawler's own log has waited to be stored",
});

export const ingestCircuitOpen = new client.Gauge({
  name: 'job_ingest_circuit_open',
  help: '1 while a source or host circuit breaker is open',
  labelNames: ['target'] as const,
});

export const ingestListLag = new client.Histogram({
  name: 'job_ingest_list_lag_seconds',
  help: 'From the posting time at the source to the job going live on Hire Adda',
  labelNames: ['source'] as const,
  buckets: [300, 900, 1800, 3600, 4500, 7200, 14400, 28800, 86400, 172800],
});

export const ingestRemoveLag = new client.Histogram({
  name: 'job_ingest_remove_lag_seconds',
  help: 'From the last sighting of a job to its closure after it left the source',
  labelNames: ['source'] as const,
  buckets: [300, 900, 1800, 3600, 4500, 7200, 14400, 28800, 86400, 172800],
});

export const ingestSuspectRuns = new client.Counter({
  name: 'job_ingest_suspect_runs_total',
  help: 'Runs held as suspect (mass drop or mass change), by source',
  labelNames: ['source'] as const,
});

export const ingestBacklog = new client.Gauge({
  name: 'job_ingest_backlog',
  help: 'Warehouse records waiting on a person, by queue (quarantine, staged, held, company review)',
  labelNames: ['queue'] as const,
});

export const ingestEngineState = new client.Gauge({
  name: 'job_ingest_engine_state',
  help: '1 for the engine state in force (RUNNING, PAUSED, STOPPED, DISABLED)',
  labelNames: ['state'] as const,
});

export const ingestGlobalOutage = new client.Gauge({
  name: 'job_ingest_global_outage',
  help: '1 while several sources went silent at the same time (presumed Hire Adda side)',
});

export const ingestDeadLinkRate = new client.Gauge({
  name: 'job_ingest_dead_link_rate',
  help: 'Share of sampled live jobs whose apply link was dead (last daily sample), by source',
  labelNames: ['source'] as const,
});

export const ingestSlaAtRisk = new client.Gauge({
  name: 'job_ingest_sla_at_risk',
  help: 'Open opt-out requests and job reports within 25% of their deadline, by kind',
  labelNames: ['kind'] as const,
});

export const ingestAdminNotifications = new client.Counter({
  name: 'job_ingest_admin_notifications_total',
  help: 'Notifications the engine sent to super-admins, by channel',
  labelNames: ['channel'] as const,
});

export const outboundClicksTotal = new client.Counter({
  name: 'job_outbound_clicks_total',
  help: 'Clicks on "Apply" for external jobs through /go/job, by source and outcome',
  labelNames: ['source', 'outcome'] as const,
});

export const livenessChecksTotal = new client.Counter({
  name: 'job_liveness_checks_total',
  help: 'Liveness checks of external apply links, by result',
  labelNames: ['result'] as const,
});

export const jobReportsTotal = new client.Counter({
  name: 'job_reports_total',
  help: '"Report this job" submissions, by reason',
  labelNames: ['reason'] as const,
});
