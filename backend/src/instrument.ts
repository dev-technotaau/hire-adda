// Sentry must be initialized before any other imports
import * as Sentry from '@sentry/node';
import dotenv from 'dotenv';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
// Imports nothing itself, so it loads nothing Sentry has to trace
import { isDatabaseUnavailable } from './utils/db-unavailable';

// Load .env before reading SENTRY_DSN (instrument.ts runs before the app's dotenv.config)
dotenv.config();

const SENTRY_DSN = process.env.SENTRY_DSN;

// Sentry owns this process's OpenTelemetry tracer provider, so the spans bound
// for Tempo and Honeycomb (through the OTel collector) leave through one of its
// span processors. The NodeSDK in config/telemetry.ts can't register a provider
// once Sentry has, and until Oct 2026 none of the API's spans left the process.
// service.name comes from OTEL_SERVICE_NAME; only the traces Sentry samples
// (tracesSampleRate) are exported, the same ones whose ids the logs carry.
const openTelemetrySpanProcessors =
  process.env.OTEL_ENABLED === 'true'
    ? [
        new BatchSpanProcessor(
          new OTLPTraceExporter({
            url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces',
          })
        ),
      ]
    : [];

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    // SENTRY_ENVIRONMENT tells apart deployments that share a NODE_ENV (staging
    // and production both run 'production'); SENTRY_RELEASE ties an issue to
    // the build that raised it
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE || undefined,

    // Export the sampled spans over OTLP too (see above)
    openTelemetrySpanProcessors,

    // Performance monitoring
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

    // Set sampling rate for profiling
    profilesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

    // Capture unhandled promise rejections
    integrations: [
      Sentry.httpIntegration({ breadcrumbs: true }),
      Sentry.expressIntegration({
        // A database that can't be reached for a while (Postgres restarting) is
        // answered 503 and reported as one grouped warning a minute
        // (middleware/error.ts), not as an unhandled error per route and query.
        // Everything else as Sentry's default: a 5xx, or no status at all.
        shouldHandleError(error) {
          if (isDatabaseUnavailable(error)) return false;
          const status = Number(
            error.status || error.statusCode || error.status_code || error.output?.statusCode
          );
          return (status || 500) >= 500;
        },
      }),
      Sentry.prismaIntegration(),
    ],

    // Filter out sensitive data
    beforeSend(event) {
      // Meta's webhook handshake carries its verify token in the query string
      // (`?hub.verify_token=…`): an error on that route must not keep it
      // (from the WhatsApp Cloud Module)
      const scrub = (text: string) => text.replace(/(hub\.verify_token=)[^&#]*/gi, '$1[REDACTED]');
      if (event.request) {
        if (event.request.url) event.request.url = scrub(event.request.url);
        const q = event.request.query_string;
        if (typeof q === 'string') event.request.query_string = scrub(q);
        else if (Array.isArray(q)) {
          event.request.query_string = q.map(([k, v]): [string, string] => [
            k,
            k === 'hub.verify_token' ? '[REDACTED]' : v,
          ]);
        } else if (q && typeof q === 'object' && 'hub.verify_token' in q) {
          event.request.query_string = { ...q, 'hub.verify_token': '[REDACTED]' };
        }
      }
      // Remove sensitive headers
      if (event.request?.headers) {
        delete event.request.headers['authorization'];
        delete event.request.headers['cookie'];
        delete event.request.headers['x-csrf-token'];
      }
      // Redact sensitive fields from request body
      if (event.request?.data && typeof event.request.data === 'object') {
        const sensitive = [
          'password',
          'newPassword',
          'currentPassword',
          'confirmPassword',
          'token',
          'secret',
          'mfaCode',
          'otp',
          'refreshToken',
        ];
        for (const key of sensitive) {
          if (key in (event.request.data as Record<string, unknown>)) {
            (event.request.data as Record<string, unknown>)[key] = '[REDACTED]';
          }
        }
      }
      return event;
    },
  });

  console.log('✅ Sentry initialized');
} else {
  console.warn('⚠️ Sentry DSN not configured - error tracking disabled');
}

export default Sentry;
