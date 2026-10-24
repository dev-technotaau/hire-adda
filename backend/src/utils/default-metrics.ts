import client from 'prom-client';

/**
 * Node's default metrics (memory, GC, event loop lag…), unprefixed, once per
 * process. The API registers them in its /metrics route module; the ingest
 * worker registers them for its own endpoint and also loads that module
 * (search-sync imports it). A second collectDefaultMetrics() throws "A metric
 * with the name … has already been registered", which crashed the worker.
 */
export function ensureDefaultMetrics(): void {
  if (client.register.getSingleMetric('process_cpu_user_seconds_total')) return;
  client.collectDefaultMetrics();
}
