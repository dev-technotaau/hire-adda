import type { Job, Worker } from 'bullmq';
import client from 'prom-client';

/**
 * BullMQ job outcomes, counted by the workers as they happen. The queue gauges
 * in routes/metrics.routes.ts only show what a queue holds (and removeOnFail
 * trims the failed set), so failures and stalls between two samples were
 * invisible. Attached by the worker leader (jobs/worker-leader.ts) and the
 * ingest worker (ingest-worker.ts); alerts in
 * infra/k8s/monitoring/alerting-rules/app-alerts.yaml.
 */
export const bullmqJobsTotal = new client.Counter({
  name: 'bullmq_jobs_total',
  help: 'BullMQ jobs finished by this process, by queue and outcome (completed, failed, stalled)',
  labelNames: ['queue', 'status'] as const,
});

export const bullmqJobDuration = new client.Histogram({
  name: 'bullmq_job_duration_seconds',
  help: 'Time from a BullMQ job starting to it completing or failing',
  labelNames: ['queue', 'status'] as const,
  buckets: [0.05, 0.25, 1, 5, 15, 60, 300, 900, 3600],
});

const instrumented = new WeakSet<Worker>();

function finished(queue: string, status: 'completed' | 'failed', job: Job | undefined): void {
  bullmqJobsTotal.inc({ queue, status });
  if (job?.processedOn && job.finishedOn) {
    bullmqJobDuration.observe({ queue, status }, (job.finishedOn - job.processedOn) / 1000);
  }
}

/** Count the outcomes of these workers' jobs (idempotent per worker). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function instrumentWorkers(workers: Worker<any>[]): void {
  for (const worker of workers) {
    if (instrumented.has(worker)) continue;
    instrumented.add(worker);
    const queue = worker.name;
    worker.on('completed', (job) => finished(queue, 'completed', job));
    worker.on('failed', (job) => finished(queue, 'failed', job));
    worker.on('stalled', () => bullmqJobsTotal.inc({ queue, status: 'stalled' }));
  }
}
