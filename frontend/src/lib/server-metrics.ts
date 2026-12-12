/**
 * The website server's Prometheus registry, one per process. /api/metrics
 * serves it; the request metrics (lib/request-metrics.ts, started from
 * instrumentation.ts) and the page cache's counters (lib/page-cache) join it.
 *
 * Kept on globalThis because Next.js evaluates route, proxy and
 * instrumentation code in separate bundles; prom-client itself is a server
 * external (next.config.ts), so every bundle gets the same module.
 */
import v8 from 'node:v8';
import client from 'prom-client';
import { agentMarkdownStats, agentSearchEvents } from '@/lib/agent/markdown-store';
import { agentTrafficState } from '@/lib/agent/traffic';
import { pageCacheStats } from '@/lib/page-cache/store';

const scope = globalThis as typeof globalThis & {
  __hireAddaMetrics?: client.Registry;
  __hireAddaRequestHistogram?: client.Histogram<'route_class' | 'status_class'>;
};

export function metricsRegistry(): client.Registry {
  if (!scope.__hireAddaMetrics) {
    const register = new client.Registry();
    client.collectDefaultMetrics({ register });
    new client.Gauge({
      name: 'nodejs_heap_size_limit_bytes',
      help: 'V8 heap size limit (heap_size_limit) in bytes',
      registers: [register],
      collect() {
        this.set(v8.getHeapStatistics().heap_size_limit);
      },
    });
    // The page cache's counters, read when Prometheus scrapes.
    new client.Gauge({
      name: 'frontend_page_cache_events',
      help: 'Page cache events since the process started (hit, miss, bypass, store, not_stored, fill_error, evict, expired, too_large)',
      labelNames: ['event'],
      registers: [register],
      collect() {
        for (const [event, count] of Object.entries(pageCacheStats().events))
          this.set({ event }, count);
      },
    });
    new client.Gauge({
      name: 'frontend_page_cache_bytes',
      help: 'Bytes of pages held by the page cache',
      registers: [register],
      collect() {
        this.set(pageCacheStats().bytes);
      },
    });
    new client.Gauge({
      name: 'frontend_page_cache_entries',
      help: 'Pages held by the page cache',
      registers: [register],
      collect() {
        this.set(pageCacheStats().entries);
      },
    });
    // Pages served to AI agents as Markdown, and their kept copies (lib/agent)
    new client.Gauge({
      name: 'frontend_agent_markdown_events',
      help: 'Pages asked for as Markdown since the process started (hit, miss, not_modified, store, not_stored, busy, fallback, evict, expired)',
      labelNames: ['event'],
      registers: [register],
      collect() {
        for (const [event, count] of Object.entries(agentMarkdownStats().events))
          this.set({ event }, count);
      },
    });
    new client.Gauge({
      name: 'frontend_agent_markdown_bytes',
      help: 'Bytes of pages kept as Markdown',
      registers: [register],
      collect() {
        this.set(agentMarkdownStats().bytes);
      },
    });
    // The AI agent events on their way to the API (lib/agent/traffic.ts, 11 Dec 2026)
    new client.Gauge({
      name: 'frontend_agent_traffic_events',
      help: 'AI agent events since the process started: recorded, sent to the API, dropped, failed batches, and waiting now (queued)',
      labelNames: ['state'],
      registers: [register],
      collect() {
        const { stats, queue } = agentTrafficState();
        for (const [state, value] of Object.entries(stats)) this.set({ state }, value);
        this.set({ state: 'queued' }, queue.length);
      },
    });
    new client.Gauge({
      name: 'frontend_agent_search_events',
      help: 'Questions to /.well-known/search since the process started (answered, nothing_found, partial, docs, bad_request, rate_limited, unavailable)',
      labelNames: ['event'],
      registers: [register],
      collect() {
        for (const [event, count] of Object.entries(agentSearchEvents()))
          this.set({ event }, count);
      },
    });
    scope.__hireAddaMetrics = register;
  }
  return scope.__hireAddaMetrics;
}

/**
 * Every response this server sends, by kind and status class. Canary checks
 * read it per pod (AnalysisTemplates in infra/k8s/apps/frontend), so they no
 * longer depend on the front door's own metrics.
 */
export function requestHistogram(): client.Histogram<'route_class' | 'status_class'> {
  if (!scope.__hireAddaRequestHistogram) {
    scope.__hireAddaRequestHistogram = new client.Histogram({
      name: 'frontend_http_request_duration_seconds',
      help: 'Time from request start to the last byte of the response, by route class and status class',
      labelNames: ['route_class', 'status_class'],
      buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
      registers: [metricsRegistry()],
    });
  }
  return scope.__hireAddaRequestHistogram;
}
