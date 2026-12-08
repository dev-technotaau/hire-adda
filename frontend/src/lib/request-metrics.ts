/**
 * Request metrics for this Next.js server, from Node's own HTTP server events
 * (diagnostics_channel), so every response counts: pages, RSC navigations, the
 * BFF, static files, whatever answered them.
 *
 * Started once per process from instrumentation.ts. Before 7 Dec 2026 the
 * website's request rates and latencies existed only in ingress-nginx's
 * metrics; canary checks now read these instead (docs/ingress-replacement,
 * step 8.1b), so they work the same behind any front door.
 */
import diagnosticsChannel from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { requestHistogram } from '@/lib/server-metrics';

export type RouteClass =
  | 'page'
  | 'rsc'
  | 'bff'
  | 'api'
  | 'static'
  | 'internal'
  | 'cache_fill'
  | 'markdown_render'
  | 'agent_search';

const STATIC_FILE =
  /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|txt|xml|json|webmanifest)$/i;

/** What kind of request this is, from its path and headers only. */
export function routeClass(url: string, headers: IncomingMessage['headers']): RouteClass {
  if (headers['x-page-cache-fill']) return 'cache_fill';
  // A page rendered by this process to answer an agent as Markdown (lib/agent/markdown-page.ts)
  if (headers['x-agent-markdown-render']) return 'markdown_render';
  const q = url.indexOf('?');
  const path = q === -1 ? url : url.slice(0, q);
  if (path === '/.well-known/search') return 'agent_search';
  if (path === '/api/metrics' || path === '/api/health' || path.startsWith('/api/health/'))
    return 'internal';
  if (
    path.startsWith('/_next/static/') ||
    path.startsWith('/_next/image') ||
    STATIC_FILE.test(path)
  )
    return 'static';
  if (headers.rsc === '1' || (q !== -1 && url.slice(q).includes('_rsc='))) return 'rsc';
  if (path.startsWith('/api/proxy/') || path === '/api/proxy' || path.startsWith('/api/auth/'))
    return 'bff';
  if (path.startsWith('/api/')) return 'api';
  return 'page';
}

export function statusClass(status: number): string {
  return status >= 100 && status < 600 ? `${Math.floor(status / 100)}xx` : 'other';
}

const scope = globalThis as typeof globalThis & { __hireAddaRequestMetricsStarted?: boolean };

export function startRequestMetrics(): void {
  if (scope.__hireAddaRequestMetricsStarted) return;
  scope.__hireAddaRequestMetricsStarted = true;

  const started = new WeakMap<IncomingMessage, bigint>();
  const histogram = requestHistogram();

  diagnosticsChannel.subscribe('http.server.request.start', (message) => {
    const { request } = message as { request: IncomingMessage };
    started.set(request, process.hrtime.bigint());
  });

  diagnosticsChannel.subscribe('http.server.response.finish', (message) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
    const begin = started.get(request);
    if (begin === undefined) return;
    started.delete(request);
    try {
      const seconds = Number(process.hrtime.bigint() - begin) / 1e9;
      histogram.observe(
        {
          route_class: routeClass(request.url ?? '/', request.headers),
          status_class: statusClass(response.statusCode),
        },
        seconds,
      );
    } catch {
      // Metrics must never break a response.
    }
  });
}
