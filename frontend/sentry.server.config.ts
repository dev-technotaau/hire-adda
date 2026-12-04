// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";

// Sentry owns the server's OpenTelemetry tracer provider, so the spans bound
// for Tempo and Honeycomb (through the OTel collector) leave through one of its
// span processors; the NodeSDK in instrumentation.ts can't register a provider
// once Sentry has, so until Oct 2026 no server span left the pod. service.name
// comes from OTEL_SERVICE_NAME; only the traces Sentry samples are exported.
const openTelemetrySpanProcessors =
  process.env.OTEL_ENABLED === "true"
    ? [
        new BatchSpanProcessor(
          new OTLPTraceExporter({
            url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://localhost:4318/v1/traces",
          }),
        ),
      ]
    : [];

Sentry.init({
  dsn: "https://ddac50f607355da437c26072b71f9ab1@o4510877481304064.ingest.us.sentry.io/4510877498277888",

  // Off where the built site runs only to be checked: CI's structured-data
  // step sets SENTRY_DISABLED=1, as its pages there have no API to reach and
  // their errors went to the live project (HIRE-ADDA-WEB-14, 4 Dec 2026).
  // Nothing in production sets it.
  enabled: process.env.SENTRY_DISABLED !== '1',

  // Export the sampled spans over OTLP too (see above)
  openTelemetrySpanProcessors,

  // Sample 10% of traces in production, 100% in development
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1,

  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});
