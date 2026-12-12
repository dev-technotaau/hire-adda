import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('../sentry.server.config');

    // Initialize OpenTelemetry for server-side distributed tracing. With Sentry
    // initialized above, its tracer provider already exports over OTLP
    // (sentry.server.config.ts), and this SDK could not register its own.
    if (process.env.OTEL_ENABLED === 'true' && !Sentry.getClient()) {
      const { NodeSDK } = await import('@opentelemetry/sdk-node');
      const { OTLPTraceExporter } = await import('@opentelemetry/exporter-trace-otlp-http');
      const { getNodeAutoInstrumentations } =
        await import('@opentelemetry/auto-instrumentations-node');

      const sdk = new NodeSDK({
        serviceName: process.env.OTEL_SERVICE_NAME || 'hire-adda-frontend',
        traceExporter: new OTLPTraceExporter({
          url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces',
        }),
        instrumentations: [
          getNodeAutoInstrumentations({
            '@opentelemetry/instrumentation-fs': { enabled: false },
          }),
        ],
      });
      sdk.start();
    }

    // Request rates and latencies by kind and status, for dashboards and the
    // canary checks (lib/request-metrics.ts).
    const { startRequestMetrics } = await import('@/lib/request-metrics');
    startRequestMetrics();

    // Each pod asks itself for every sitemap file hourly, so a crawler never
    // gets a copy more than an hour old (lib/sitemap-refresh.ts, 5 Nov 2026).
    const { startSitemapRefresh } = await import('@/lib/sitemap-refresh');
    startSitemapRefresh();

    // What AI agents ask of the agent features goes to the API every 10
    // seconds, for the AI agents dashboard (lib/agent/traffic.ts, 11 Dec 2026).
    // The one timer starts here, never in a request.
    const { startAgentTraffic } = await import('@/lib/agent/traffic');
    startAgentTraffic();
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('../sentry.edge.config');
  }
}

export const onRequestError = Sentry.captureRequestError;
