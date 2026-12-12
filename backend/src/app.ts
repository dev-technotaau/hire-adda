// Sentry must be imported first before any other modules
// CI trigger: re-run after Sentry token rotation (2026-05-11)
// Build marker: WhatsApp release image rebuild (2026-06-29)
import './instrument';
import type { Application, Request, Response } from 'express';
import express, { Router } from 'express';
import * as Sentry from '@sentry/node';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import hpp from 'hpp';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './config/swagger';
import logger from './config/logger';
import healthRoutes from './routes/health.routes';
import metricsRoutes from './routes/metrics.routes';
import { httpMetrics } from './middleware/http-metrics';
import requestId from './middleware/request-id';
import { isBrowserRequest, renderRootPage, renderNotFoundPage } from './utils/pretty-page';
// Audit middleware applied per-route in admin.routes.ts

const app: Application = express();

// API v1 Router (for versioning)
const apiV1Router = Router();

// Trust proxy. Every hop in front of the app has a private address (Envoy
// Gateway, the front door, on the node's own network; the internal nginx; the
// frontend's BFF), so trust private addresses and take the first public one in
// X-Forwarded-For: the visitor, which Envoy sends alone, taken from
// Cloudflare's X-Forwarded-For only on connections from Cloudflare's ranges.
// (Trusting one hop meant the website's calls, which come through the BFF and
// the internal nginx, all showed the BFF pod's 10.42.x.x.)
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

import { env } from './config/env';
import {
  apiCatalogRedirect,
  partnerOpenApiDoc,
  robotsTxt,
  securityTxtRedirect,
} from './controllers/well-known.controller';
import { PARTNER_OPENAPI_PATH } from './utils/openapi';

import { accountSecretsGuard } from './middleware/account-secrets';
import { xssSanitize } from './middleware/xss-sanitize';
import { enforceContentType } from './middleware/content-type';
import { ddosProtection } from './middleware/ddos-protection';
import { waf } from './middleware/waf';
import { Role } from '@prisma/client';
import { protect } from './middleware/auth';
import { restrictTo } from './middleware/rbac';
import { handleCspReport } from './controllers/csp-report.controller';
import { auditContext } from './audit/context';
import { auditStaffReads } from './audit/reads';

// Prometheus request metrics. First, so responses from everything below (the
// WAF, rate limits, webhooks) are counted too.
app.use(httpMetrics());

// Security middleware
// The last check on every answer: no account's secrets. Before anything that
// changes or caches answers, so it sees them as they're sent
app.use(accountSecretsGuard());
app.use(requestId()); // Add request ID for tracing
// Who and where for every audit entry the request writes (audit/context.ts)
app.use(auditContext());
app.use(ddosProtection()); // DDoS protection (Redis-backed per-IP rate tracking)
app.use(waf()); // WAF rules (SQL injection, path traversal, exploit probes)

// Helmet with strict Content Security Policy (CSP) & HSTS
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-eval'", 'https://challenges.cloudflare.com'], // Allow Cloudflare Turnstile
        frameSrc: ["'self'", 'https://challenges.cloudflare.com'], // Allow Turnstile iframe
        frameAncestors: ["'none'"], // Modern CSP3 replacement for X-Frame-Options: DENY
        imgSrc: [
          "'self'",
          'data:',
          'https://res.cloudinary.com',
          'https://assets.hireadda.in', // R2 custom domain
          'https://hireadda.in', // wordmark logo loaded by /api/* HTML pretty-pages
        ],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: [],
        reportUri: ['/api/csp-report'],
        reportTo: ['csp-endpoint'],
      },
    },
    hsts: {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
      preload: true,
    },
  })
);

// Reporting API v1 endpoint header (modern browsers use this instead of report-uri)
app.use((_req: Request, res: Response, next) => {
  res.setHeader('Reporting-Endpoints', 'csp-endpoint="/api/csp-report"');
  next();
});

app.use(hpp()); // Prevent HTTP Parameter Pollution

// CORS configuration with preflight caching
app.use(
  cors({
    origin: (origin, callback) => {
      const allowedOrigins = env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN.split(',');

      // Allow requests with no origin (health checks, server-to-server, curl)
      if (!origin) {
        callback(null, true);
      } else if (allowedOrigins === '*') {
        callback(null, true);
      } else if (allowedOrigins.indexOf(origin) !== -1) {
        callback(null, true);
      } else {
        // Answer without CORS headers, so the browser keeps the response from
        // that page. An error here turned every such request into a 500.
        callback(null, false);
      }
    },
    credentials: true,
    maxAge: 86400, // Cache preflight responses for 24 hours
    exposedHeaders: [
      'X-Request-ID',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
      'Retry-After',
    ],
  })
);

// Rate limiting
import { apiLimiter, webhookLimiter } from './middleware/rate-limit';

// ----------------------------------------------------------
// WhatsApp (Meta) webhook — MUST be mounted BEFORE the global JSON parser (so
// the raw bytes survive X-Hub-Signature-256 HMAC verification) AND BEFORE the
// API rate limiter: Meta bursts delivery/read status callbacks during bulk
// campaigns; a 429 from the per-IP limiter would make Meta retry/back off and
// can get the webhook disabled. CSRF is bypassed (the signature is the auth).
// GET handles Meta's verification handshake.
// ----------------------------------------------------------
import {
  whatsappWebhookRawBody,
  whatsappWebhookErrorHandler,
} from './middleware/whatsapp-webhook-rawbody';
import {
  verifyWhatsappWebhook,
  handleWhatsappWebhook,
} from './controllers/whatsapp-webhook.controller';
import {
  encryptFlowResponse,
  handleFlowRequest,
  FlowTokenInvalidError,
} from './services/whatsapp-flow-data.service';
import {
  decryptFlowRequestWithRing,
  type DecryptedFlow,
} from './services/whatsapp-flow-keys.service';
import { verifyWhatsappSignature } from './services/whatsapp-webhook.service';
import {
  recordFlowEndpointRequest,
  type FlowEndpointOutcome,
} from './services/whatsapp-flow-endpoint-stats';
import { readFlowToken } from './services/whatsapp-flow-sources/token';
// Both carry `webhookLimiter`: a ceiling far above real Meta traffic that sheds
// a flood with a 200 rather than a 429 (middleware/rate-limit.ts). The GET
// verification handshake is called a handful of times in the lifetime of a
// deployment (Meta calls it when you subscribe), so it gets the same ceiling
// as the POST; it used to have none at all.
app.get('/api/v1/webhooks/whatsapp', webhookLimiter, verifyWhatsappWebhook);
// ----------------------------------------------------------
// WhatsApp Flows data-exchange endpoint.
//
// Called by Meta (not by a browser) for ENDPOINT-BACKED flows, so it sits with
// the other public, limiter-exempt Meta routes and carries no session. Meta
// signs each request with the app secret (X-Hub-Signature-256, as on the
// webhook), and the body is RSA-OAEP + AES-128-GCM that only the holder of the
// private key (the key ring in WhatsApp settings, or WA_FLOW_PRIVATE_KEY) can
// read or answer. Our public key is
// public, so the signature is what keeps anyone else from calling it; who the
// request is FOR comes from the signed flow token (whatsapp-flow-sources).
//
// Responses are base64 ciphertext with a text/plain content type - Meta rejects
// a JSON-wrapped reply. Failures use the codes Meta documents: 432 bad
// signature, 421 cannot decrypt, 427 flow token no longer valid.
// ----------------------------------------------------------
app.post(
  '/api/v1/webhooks/flows-data',
  webhookLimiter,
  // Its own body parser: mounted outside the global `express.json()` (it answers
  // `text/plain` and needs its own limit). A Flow exchange is a few hundred bytes
  // of ciphertext. The raw bytes are kept for the signature.
  express.json({
    limit: '256kb',
    verify: (req, _res, buf) => {
      (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
    },
  }),
  async (req: Request, res: Response) => {
    // Without an app secret there is nothing to check against (the webhook drops
    // everything then too); with one, an unsigned or wrongly signed call stops here.
    if (env.META_WHATSAPP_APP_SECRET) {
      const raw = (req as Request & { rawBody?: Buffer }).rawBody;
      if (!raw || !verifyWhatsappSignature(raw, req.get('x-hub-signature-256') ?? undefined)) {
        logger.warn('WhatsApp Flow data-exchange: signature missing or invalid');
        res.status(432).json({ error: 'Invalid signature' });
        return;
      }
    }
    // Shape-checked BEFORE decrypting, so a missing or malformed body is a 400
    // the caller can act on rather than an exception thrown from inside the
    // crypto path.
    const b = req.body as Record<string, unknown> | undefined;
    if (
      !b ||
      typeof b.encrypted_flow_data !== 'string' ||
      typeof b.encrypted_aes_key !== 'string' ||
      typeof b.initial_vector !== 'string'
    ) {
      res.status(400).json({ error: 'Malformed Flow request' });
      return;
    }
    let decrypted: DecryptedFlow;
    try {
      // Every live key on the ring (rotated in WhatsApp settings), then
      // WA_FLOW_PRIVATE_KEY: a form opened before a rotation still decrypts
      decrypted = await decryptFlowRequestWithRing(req.body);
    } catch (err) {
      logger.error('WhatsApp Flow data-exchange: could not decrypt', {
        err: err instanceof Error ? err.message : String(err),
      });
      // 421 is what Meta documents for "cannot decrypt" - it tells the client to
      // refresh the public key rather than showing the customer a dead end. A
      // FIXED string, not the exception text: this endpoint is public, and the
      // crypto layer's message can describe key material and internal paths.
      res.status(421).json({ error: 'Could not decrypt request' });
      return;
    }
    // Counted per ready-made form for the Flows page: Meta retired its own
    // endpoint metrics in April 2026. A health ping names no form.
    const started = Date.now();
    const countedFlowId =
      decrypted.request.action === 'ping'
        ? null
        : (readFlowToken(decrypted.request.flow_token, { ignoreAge: true })?.flowId ?? null);
    const count = (outcome: FlowEndpointOutcome) => {
      if (countedFlowId) {
        void recordFlowEndpointRequest(countedFlowId, outcome, Date.now() - started);
      }
    };
    try {
      const response = await handleFlowRequest(decrypted.request);
      count(decrypted.request.data?.error ? 'client_error' : 'ok');
      res
        .status(200)
        .type('text/plain')
        .send(encryptFlowResponse(response, decrypted.aesKey, decrypted.iv));
    } catch (err) {
      if (err instanceof FlowTokenInvalidError) {
        // The form expired, or names a flow or chat that is gone: WhatsApp shows
        // this message and disables the form, so the customer asks for a new one
        count('expired');
        logger.warn(err.message);
        res.status(427).json({ error_msg: 'This form has expired. Ask us to send it again.' });
        return;
      }
      count('error');
      logger.error('WhatsApp Flow data-exchange failed', {
        err: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Could not answer the form' });
    }
  }
);
app.post(
  '/api/v1/webhooks/whatsapp',
  webhookLimiter,
  whatsappWebhookRawBody(),
  handleWhatsappWebhook
);
// Route-scoped error handler, right after the webhook routes, so it — and not
// the global one — answers anything they throw. The global handler returns
// `err.statusCode`, which for the raw parser's `entity.too.large` is a 413: a
// retryable failure Meta would redeliver forever, counting towards disabling
// the subscription. Here the whole route keeps the controller's always-2xx
// contract, not just its body.
app.use('/api/v1/webhooks/whatsapp', whatsappWebhookErrorHandler);

// ----------------------------------------------------------
// Public WhatsApp tracked-link redirect — mounted BEFORE the API rate limiter
// (it lives outside `/api`, but kept here next to the other public,
// limiter-exempt routes; the ingress caps it per address). 302s to the target
// URL at once and records the click after; an unknown code answers 404 and a
// switched-off link 410, with a page for a person. No auth — these are the
// public links inside customer messages.
//
// `?r=` is the signed per-recipient token every outbound message stamps onto
// a tracked link (tokeniseOutboundLinks). Without it a click was an anonymous
// counter increment: no click→conversion funnel, no retargeting of clickers,
// and no per-variant CTR on an A/B test. A tampered value degrades to an
// anonymous click rather than attributing it to somebody else's contact record.
// Link previews, scanners and scripts are redirected and not counted.
// ----------------------------------------------------------
import { followShortLink } from './controllers/whatsapp-shortlink.controller';
app.get('/l/:code', followShortLink);

// ----------------------------------------------------------
// Public email tracking + unsubscribe endpoints — open pixel, click redirect,
// and RFC 8058 one-click unsubscribe. Mounted here (BEFORE CSRF + the API rate
// limiter) next to the other public webhook routes; covered by the ingress
// ModSecurity `/api/v1/webhooks/` exemption. No auth — these are the tracking
// URLs embedded in outbound campaign mail (HMAC-signed tokens are the guard).
// ----------------------------------------------------------
import emailTrackingRoutes from './routes/email-tracking.routes';
app.use('/api/v1/webhooks/email', emailTrackingRoutes);

// ----------------------------------------------------------
// Twilio SMS delivery receipts — mounted HERE, before the API rate limiter
// and the CSRF layer, because Twilio has no credential to present. The
// handler verifies the X-Twilio-Signature instead.
//
// Its own urlencoded parser: Twilio POSTs application/x-www-form-urlencoded
// and the global parser is mounted further down, so without this req.body
// would be empty and every receipt silently ignored.
// ----------------------------------------------------------
import { smsStatusCallback } from './controllers/sms-status.controller';
app.post(
  '/api/v1/webhooks/sms/status',
  express.urlencoded({ extended: false, limit: '16kb' }),
  smsStatusCallback
);

// ----------------------------------------------------------
// Partner push API for external jobs (external-jobs-free-routes-scope.md
// §6.2) — mounted BEFORE the global JSON parser (its batches outgrow the
// 10 KB limit), the per-IP API limiter and CSRF: partners carry a key, not a
// session. The router authenticates the key, checks the partner's IP
// allow-list and applies the partner's own rate limit.
// ----------------------------------------------------------
import partnerJobsRoutes from './routes/partner-jobs.routes';
// Its OpenAPI description needs no key, so it comes before the router, whose
// every route checks one (9 Dec 2026; the API catalog's service-desc)
app.get(PARTNER_OPENAPI_PATH, partnerOpenApiDoc);
app.use('/api/v1/partner', partnerJobsRoutes);

// ----------------------------------------------------------
// Integrations API (11 Nov 2026, services/webhooks): a company's systems read
// its jobs and applications with an API key, and fetch CVs through the signed
// links in webhook messages. Read-only; mounted, like the partner API, before
// the per-IP API limiter and CSRF: callers carry a key, not a session. The
// router authenticates the key and applies its own rate limits.
// ----------------------------------------------------------
import integrationsRoutes from './routes/integrations.routes';
app.use('/api/v1/integrations', integrationsRoutes);

// Apply rate limits
// authLimiter is applied inside auth.routes.ts via router.use(authLimiter)
app.use('/api', apiLimiter);

// ----------------------------------------------------------
// Razorpay webhook — MUST be mounted BEFORE the global JSON parser so
// the raw bytes survive HMAC verification. CSRF is bypassed (signature is
// the auth). Idempotent at the DB layer (RazorpayWebhookEvent.razorpayEventId).
// ----------------------------------------------------------
import { razorpayWebhookRawBody } from './middleware/razorpay-webhook-rawbody';
import { handleRazorpayWebhook } from './controllers/razorpay-webhook.controller';
app.post('/api/v1/webhooks/razorpay', razorpayWebhookRawBody(), handleRazorpayWebhook);

// WhatsApp outbound proxy (optional Chatwoot bridge) — own JSON parser, gated by
// the X-Bridge-Secret header. Lets a self-hosted Chatwoot send through us.
import { handleOutboundProxy } from './controllers/whatsapp-bridge.controller';
app.post(
  '/api/v1/whatsapp-proxy/:phoneNumberId/messages',
  express.json({ limit: '256kb' }),
  handleOutboundProxy
);

// Conversion postbacks from a client's website / CRM — own JSON parser, gated by
// X-Conversion-Key (middleware/conversion-api-key.ts), mounted here for the same
// reason as the bridge proxy above: an external system holds no staff session
// and no CSRF token, and both gates sit further down. Deduped on `externalId` so
// a retry cannot double-count. The path is the WhatsApp Cloud Module's documented one.
import { conversionIngestRouter } from './routes/super-admin-whatsapp.routes';
app.use('/api/v1/whatsapp/ingest', express.json({ limit: '64kb' }), conversionIngestRouter);

// Alertmanager's webhook (routes/alertmanager.routes.ts): one alert group can
// outgrow the 10 KB limit below, and a 413 is retried every 5 minutes. Only
// callers inside the cluster get the bigger parser. Anyone else, and everything
// after a parsed body, carries on down the chain as usual.
import { fromCluster } from './middleware/cluster-only';
const alertmanagerJson = express.json({ limit: '512kb' });
app.post('/api/v1/internal/alertmanager', (req, res, next) => {
  if (fromCluster(req.ip)) alertmanagerJson(req, res, next);
  else next();
});
// The website's batches of AI agent events (routes/agent-events.routes.ts, 11 Dec
// 2026): up to 200 events of a few hundred bytes (the website sends 100 at most).
// Only callers inside the cluster get the bigger parser, as for Alertmanager.
const agentEventsJson = express.json({ limit: '256kb' });
app.post('/api/v1/internal/agent-events', (req, res, next) => {
  if (fromCluster(req.ip)) agentEventsJson(req, res, next);
  else next();
});

// Rich text outgrows the 10 KB limit below: a job's four editor fields, its
// drafts and templates, an email template or reply. These paths get a bigger
// JSON parser (the global one then skips the parsed body); their routes keep
// the rich fields as allow-listed HTML (middleware/rich-text.ts).
app.use(
  [
    '/api/v1/jobs',
    '/api/v1/super-admin/jobs',
    '/api/v1/drafts',
    '/api/v1/employers/job-templates',
    '/api/v1/super-admin/plans',
    '/api/v1/super-admin/coupons',
  ],
  express.json({ limit: '256kb' })
);
// The megabyte parsers below are for staff with a session only: they run before
// authentication, and without one a request gets the 10 KB parser and a 401
// (middleware/large-json.ts).
import { largeJson } from './middleware/large-json';
/**
 * The email list imports send the whole file's rows in one body: up to 50,000
 * suppressions (~45 bytes each, ~2.3 MB) and 20,000 contacts with names and
 * tags. Past 1 MB, the parser below refused them (16 Nov 2026). Mounted first:
 * the first parser to run takes the body.
 */
app.use(
  [
    '/api/v1/super-admin/email/suppressions/import',
    '/api/v1/super-admin/email/contacts/import-rows',
  ],
  largeJson('16mb')
);
app.use('/api/v1/super-admin/email', largeJson('1mb'));

/**
 * WhatsApp bulk endpoints. `/contacts/import` validates up to 5000 contacts in
 * one body and `/contacts/bulk` and `/conversations/bulk` take id arrays: a
 * minimal contact entry is ~26 bytes, so 10 KB held a hundred or so once names
 * and tags were present, and the API advertised 5000 and answered a 413 that
 * looks nothing like a size problem. (From the WhatsApp Cloud Module.)
 * An import also keeps every extra column as a contact attribute, so 5,000 rows
 * of a sheet with a few more columns pass 2 MB: it gets 8 MB (16 Nov 2026).
 */
const waBulkJson = largeJson('2mb');
app.use('/api/v1/super-admin/whatsapp/contacts/import', largeJson('8mb'));
app.use('/api/v1/super-admin/whatsapp/contacts/bulk', waBulkJson);
app.use('/api/v1/super-admin/whatsapp/conversations/bulk', waBulkJson);
app.use('/api/v1/super-admin/whatsapp/suppressions', waBulkJson);
/**
 * Campaigns get a wider one. The body carries the whole uploaded audience, and
 * that audience can be PERSONALISED — `recipients: [{ phone, name, vars }]` — so
 * the advertised 20,000-row list is ~2 MB before the rest of the body. Held ABOVE
 * WA_UPLOAD_PAYLOAD_MAX_BYTES (schemas/whatsapp.schema.ts) so a list past that
 * budget is answered by the schema's quotable message instead of by the parser,
 * and mounted on the whole `/campaigns` subtree so sizing an audience (POST
 * /campaigns/preview-audience) cannot fail where creating it works.
 */
app.use('/api/v1/super-admin/whatsapp/campaigns', largeJson('8mb'));
/**
 * External jobs: lists far past 10 KB, each refused as "The request body is
 * larger than 10 KB" until 16 Nov 2026. Adding employers to fingerprint sends
 * up to 5,000 rows a request (ingest/admin/boards.ts seedCreateSchema: a name
 * up to 200 characters and a website up to 500, about 5.7 MB at most and
 * ~500 KB for a typical list); warehouse and live-job bulk actions take up to
 * 5,000 ids (~195 KB), board and notice bulk actions 500 (~20 KB), a rule test
 * 200 values and a source's manual jobs whole descriptions. The schemas cap
 * the counts; this only has to hold what they allow.
 */
app.use('/api/v1/super-admin/external-jobs', largeJson('8mb'));
// Every other path whose schemas allow more than 10 KB: user bulk actions,
// WhatsApp template groups, help desk, beacons… (config/body-limits.ts)
import { LARGER_JSON_BODIES } from './config/body-limits';
for (const { limit, paths, sessionOnly } of LARGER_JSON_BODIES) {
  app.use([...paths], sessionOnly ? largeJson(limit) : express.json({ limit }));
}

// Body parsing
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(cookieParser()); // Cookie parser must be before CSRF

// Content-Type enforcement (must run AFTER body parsing)
app.use(enforceContentType());

// XSS sanitization (must run AFTER body parsing so req.body exists)
app.use(xssSanitize());

// Compression
app.use(
  compression({
    // Never re-encode a response that advertises byte ranges. Content-Range
    // names offsets in the STORED object; gzipping the slice makes those
    // offsets describe bytes the browser never receives, so a seeking video
    // player decodes garbage. The WhatsApp media proxy's fallback type,
    // application/octet-stream, is compressible in mime-db, so every attachment
    // served without a precise mime was being gzipped on the way out.
    filter: (req, res) => {
      if (res.getHeader('Content-Range') || res.getHeader('Accept-Ranges') === 'bytes') {
        return false;
      }
      return compression.filter(req, res);
    },
  })
);

// Request timeout (30s for normal requests)
import { requestTimeout } from './middleware/timeout';
/**
 * WhatsApp routes whose duration is set by a file, not by us: sending an
 * attachment (multipart in, then a full multipart upload to Meta), staging a
 * template header sample, and streaming an attachment back out. On the flat 30s
 * the 408 fired while the Graph upload was still in flight, the operator retried,
 * and the first attempt went on to deliver: a double send. A much longer
 * deadline instead of none, so a stuck request is still reaped.
 */
const WA_MEDIA_PATH =
  /^\/api\/v1\/super-admin\/whatsapp\/(?:conversations\/[^/]+\/media|templates\/media-handle|media)(?:\/|$)/;
const WA_MEDIA_TIMEOUT_MS = 5 * 60 * 1000;
app.use(requestTimeout((req) => (WA_MEDIA_PATH.test(req.path) ? WA_MEDIA_TIMEOUT_MS : 30000)));

// Structured request logging with correlation ID and duration
app.use((req: Request, res: Response, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const logData = `${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms [${req.id}]`;
    if (res.statusCode >= 500) {
      logger.error(logData);
    } else if (
      res.statusCode === 401 &&
      (req.method === 'GET' || req.path === '/api/v1/auth/refresh-token')
    ) {
      // An access token that expired before the BFF refreshed it, or a session
      // that ended: routine. Failed sign-ins and refused writes stay warnings.
      logger.info(logData);
    } else if (res.statusCode === 404 && !req.path.startsWith('/api/')) {
      // Scanners trying paths the API doesn't have (/login, /wp-admin...)
      logger.debug(logData);
    } else if (res.statusCode >= 400) {
      logger.warn(logData);
    } else {
      logger.info(logData);
    }
  });
  next();
});

// HTTP request logging (morgan — development only)
if (env.NODE_ENV === 'development') {
  app.use(
    morgan('dev', {
      stream: { write: (message) => logger.debug(message.trim()) },
    })
  );
}

// Swagger API docs (protected in production)
const swaggerSetup = swaggerUi.setup(swaggerSpec, {
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'Hire Adda API Docs',
});
if (env.NODE_ENV === 'production') {
  app.use(
    '/api-docs',
    protect,
    restrictTo(Role.ADMIN, Role.SUPER_ADMIN),
    swaggerUi.serve,
    swaggerSetup
  );
} else {
  app.use('/api-docs', swaggerUi.serve, swaggerSetup);
}

// CSP violation reporting endpoint (before CSRF so browser reports aren't blocked)
app.post(
  '/api/csp-report',
  express.json({
    type: ['application/csp-report', 'application/json', 'application/reports+json'],
    limit: '32kb', // real reports are 1–2 KB each
  }),
  handleCspReport
);

// CSRF Protection (stateless HMAC-signed token — no cookies needed for cross-origin)
// We only protect API routes, health check and docs are excluded
import { generateCsrfToken, doubleCsrfProtection } from './config/csrf';

// CSRF Token Endpoint (Frontend calls this to get the token)
app.get('/api/csrf-token', (req: Request, res: Response) => {
  const csrfToken = generateCsrfToken(req, res);
  res.json({ csrfToken });
});

// Public config endpoints (Frontend fetches to stay in sync with backend env)
import {
  getOtpExpiryMinutes,
  getOtpLength,
  getOtpMaxResendAttempts,
  getOtpResendCooldown,
  getPasswordMinLength,
  getPasswordMaxLength,
  getPasswordRequireUppercase,
  getPasswordRequireLowercase,
  getPasswordRequireNumber,
  getPasswordRequireSpecial,
  getMaxLoginAttempts,
  getAccountLockDuration,
  getSessionTimeout,
  getPasswordResetExpiryHours,
  getPasswordResetMaxAttempts,
  getMaxSessionsPerUser,
  getSessionMaxAge,
  getAdminSessionTimeout,
  getAdminSessionMaxAge,
} from './config/env';

app.get('/api/config/otp', (_req: Request, res: Response) => {
  res.json({
    length: getOtpLength(),
    resendCooldown: getOtpResendCooldown(),
    expiry: getOtpExpiryMinutes() * 60,
    maxResendAttempts: getOtpMaxResendAttempts(),
  });
});

app.get('/api/config/security', (_req: Request, res: Response) => {
  res.json({
    password: {
      minLength: getPasswordMinLength(),
      maxLength: getPasswordMaxLength(),
      requireUppercase: getPasswordRequireUppercase(),
      requireLowercase: getPasswordRequireLowercase(),
      requireNumber: getPasswordRequireNumber(),
      requireSpecial: getPasswordRequireSpecial(),
    },
    account: {
      maxLoginAttempts: getMaxLoginAttempts(),
      lockDurationMinutes: getAccountLockDuration(),
      sessionTimeoutHours: getSessionTimeout(),
      sessionMaxAgeHours: getSessionMaxAge(),
      adminSessionTimeoutMinutes: getAdminSessionTimeout(),
      adminSessionMaxAgeHours: getAdminSessionMaxAge(),
      maxSessionsPerUser: getMaxSessionsPerUser(),
      passwordResetExpiryHours: getPasswordResetExpiryHours(),
      passwordResetMaxAttempts: getPasswordResetMaxAttempts(),
    },
  });
});

// Internal cluster-only routes — mounted BEFORE doubleCsrfProtection because
// AlertManager (and other in-cluster callers) can't carry a CSRF token. The
// router's clusterOnly() guard admits only in-cluster callers; a NetworkPolicy
// can't, since the ingress itself reaches backend:5000. api-ingress also
// answers the public /api/v1/internal/* with a 404.
import alertmanagerRoutesEarly from './routes/alertmanager.routes';
apiV1Router.use('/internal/alertmanager', alertmanagerRoutesEarly);
// The website's AI agent events (11 Dec 2026): its own server only (clusterOnly
// and the BFF server mark), so no CSRF token either
import agentEventsRoutesEarly from './routes/agent-events.routes';
apiV1Router.use('/internal/agent-events', agentEventsRoutesEarly);

// Protect all state-changing API routes
// Note: This applies to POST, PUT, DELETE, PATCH requests
apiV1Router.use(doubleCsrfProtection);

// Health check route
app.use('/health', healthRoutes);

// Prometheus metrics. Only callers inside the cluster get them (see
// metrics.routes.ts); api-ingress answers the public /metrics with a 404 too.
app.use('/metrics', metricsRoutes);

// Maintenance mode check (after health routes so probes still work)
import { maintenanceCheck } from './middleware/maintenance';
app.use('/api', maintenanceCheck());

// Passport initialization
import passport from './config/passport';
app.use(passport.initialize());

// API v1 routes (versioning)
// Mount all versioned API routes under /api/v1
import authRoutes from './routes/auth.routes';
import candidateRoutes from './routes/candidate.routes';
import employerRoutes from './routes/employer.routes';
import jobRoutes from './routes/job.routes';
import verificationRoutes from './routes/verification.routes';
import adminRoutes from './routes/admin.routes';
import notificationRoutes from './routes/notification.routes';
import navRoutes from './routes/nav.routes';
import deviceRoutes from './routes/device.routes';
import draftRoutes from './routes/draft.routes';
import sessionRoutes from './routes/session.routes';
import superAdminRoutes from './routes/super-admin.routes';
import adminPermissionRoutes from './routes/admin-permission.routes';
import savedCandidateRoutes from './routes/saved-candidate.routes';
import teamRoutes from './routes/team.routes';
import vendorRoutes from './routes/vendor.routes';
import vendorPublicRoutes from './routes/vendor-public.routes';
import savedSearchRoutes from './routes/saved-search.routes';
import searchRoutes from './routes/search.routes';
import candidateListRoutes from './routes/candidate-list.routes';
import reportRoutes from './routes/report.routes';
import featureFlagRoutes from './routes/feature-flag.routes';
import webauthnRoutes from './routes/webauthn.routes';
import webhookRoutes from './routes/webhook.routes';
import recommendationRoutes from './routes/recommendation.routes';
import analyticsRoutes from './routes/analytics.routes';
import contactRoutes from './routes/contact.routes';
import publicRoutes from './routes/public.routes';
import publicCommunityRoutes from './routes/public-community.routes';
import ticketRoutes from './routes/ticket.routes';
import hiringEnquiryRoutes from './routes/hiring-enquiry.routes';
import planRoutes, { superAdminPlanRouter } from './routes/plan.routes';
import orderRoutes from './routes/order.routes';
import refundRequestRoutes from './routes/refund-request.routes';
import subscriptionRoutes from './routes/subscription.routes';
import upgradeRoutes from './routes/upgrade.routes';
import { couponPublicRouter, couponSuperAdminRouter } from './routes/coupon.routes';
import { quoteUserRouter, quoteSuperAdminRouter } from './routes/quote.routes';
import { invoiceUserRouter, invoiceSuperAdminRouter } from './routes/invoice.routes';
import { entitlementUserRouter, entitlementSuperAdminRouter } from './routes/entitlement.routes';
import superAdminBillingRoutes from './routes/super-admin-billing.routes';
import superAdminTeamsRoutes from './routes/super-admin-teams.routes';
import superAdminVendorsRoutes from './routes/super-admin-vendors.routes';
import assistedHiringRoutes from './routes/assisted-hiring.routes';
import superAdminAssistedHiringRoutes from './routes/super-admin-assisted-hiring.routes';
import superAdminCuratedRoutes from './routes/super-admin-curated.routes';
import superAdminResumeWatermarkRoutes from './routes/super-admin-resume-watermark.routes';
import superAdminCareerStageRoutes from './routes/super-admin-career-stage.routes';
import superAdminCommunityRoutes from './routes/super-admin-community.routes';
import superAdminCandidateDataRoutes from './routes/super-admin-candidate-data.routes';
import superAdminResumeInsightsRoutes from './routes/super-admin-resume-insights.routes';
import superAdminSearchInsightsRoutes from './routes/super-admin-search-insights.routes';
import superAdminJobSharesRoutes from './routes/super-admin-job-shares.routes';
import superAdminConversionsRoutes from './routes/super-admin-conversions.routes';
import superAdminAgentTrafficRoutes from './routes/super-admin-agent-traffic.routes';
import superAdminSuggestionsRoutes from './routes/super-admin-suggestions.routes';
import superAdminWebhooksRoutes from './routes/super-admin-webhooks.routes';
import apiKeyRoutes from './routes/api-key.routes';
import widgetRoutes from './routes/widget.routes';
import companyFollowRoutes from './routes/company-follow.routes';
import superAdminFollowsRoutes from './routes/super-admin-follows.routes';
import companyReviewRoutes from './routes/company-review.routes';
import paymentMethodRoutes from './routes/payment-method.routes';
import billingAddressRoutes from './routes/billing-address.routes';
import mandateRoutes from './routes/mandate.routes';
import cvUnlockRoutes from './routes/cv-unlock.routes';
import auditRoutes from './routes/audit.routes';
// alertmanagerRoutes is mounted earlier (before CSRF middleware) — see above.

// Every staff view of personal data is logged (audit/reads.ts): before the
// routers, which authenticate inside; it reads who asked when the response ends
apiV1Router.use(auditStaffReads());

apiV1Router.use('/auth', authRoutes);
apiV1Router.use('/candidates', candidateRoutes);
apiV1Router.use('/employers', employerRoutes);
apiV1Router.use('/jobs', jobRoutes);
apiV1Router.use('/verifications', verificationRoutes);
// The audit page's API (routes/audit.routes.ts), ahead of the rest of /admin
apiV1Router.use('/admin/audit', auditRoutes);
apiV1Router.use('/admin', adminRoutes);
apiV1Router.use('/notifications', notificationRoutes);
// The dashboard sidebar's counters (services/nav-counters.service.ts)
apiV1Router.use('/nav', navRoutes);
apiV1Router.use('/devices', deviceRoutes);
apiV1Router.use('/drafts', draftRoutes);
apiV1Router.use('/sessions', sessionRoutes);
// Mounted BEFORE `/super-admin` so its `/admin-control/*` paths are claimed
// by the dedicated (triple-locked) router rather than falling through to the
// general super-admin router.
apiV1Router.use('/super-admin/admin-control', adminPermissionRoutes);
apiV1Router.use('/super-admin', superAdminRoutes);
apiV1Router.use('/saved-candidates', savedCandidateRoutes);
apiV1Router.use('/employer/team', teamRoutes);
// "Connect your ATS" (external-jobs-free-routes-scope.md §5.3).
import employerAtsRoutes from './routes/employer-ats.routes';
apiV1Router.use('/employer/ats-connections', employerAtsRoutes);
apiV1Router.use('/vendor', vendorRoutes);
apiV1Router.use('/vendors', vendorPublicRoutes);
apiV1Router.use('/candidate-lists', candidateListRoutes);
apiV1Router.use('/saved-searches', savedSearchRoutes);
apiV1Router.use('/search', searchRoutes);
apiV1Router.use('/reports', reportRoutes);
apiV1Router.use('/feature-flags', featureFlagRoutes);
apiV1Router.use('/webauthn', webauthnRoutes);
apiV1Router.use('/webhooks', webhookRoutes);
apiV1Router.use('/api-keys', apiKeyRoutes);
apiV1Router.use('/recommendations', recommendationRoutes);
apiV1Router.use('/analytics', analyticsRoutes);
apiV1Router.use('/contact', contactRoutes);
// Before the rest of /public, whose limit isn't for these (docs/community-feed/PLAN.md 7.7)
apiV1Router.use('/public/community', publicCommunityRoutes);
apiV1Router.use('/public', publicRoutes);
apiV1Router.use('/tickets', ticketRoutes);
apiV1Router.use('/hiring-enquiries', hiringEnquiryRoutes);
apiV1Router.use('/plans', planRoutes);
apiV1Router.use('/super-admin/plans', superAdminPlanRouter);
import superAdminWhatsappRoutes from './routes/super-admin-whatsapp.routes';
apiV1Router.use('/super-admin/whatsapp', superAdminWhatsappRoutes);
import superAdminEmailRoutes from './routes/super-admin-email.routes';
apiV1Router.use('/super-admin/email', superAdminEmailRoutes);
// The External Jobs console (external-jobs-free-routes-scope.md §3.10).
import superAdminExternalJobsRoutes from './routes/super-admin-external-jobs.routes';
apiV1Router.use('/super-admin/external-jobs', superAdminExternalJobsRoutes);
// Its public side: /go/job, "Report this job", /bot opt-out, notice links,
// and a candidate's "applied elsewhere" list.
import externalJobsPublicRoutes from './routes/external-jobs-public.routes';
apiV1Router.use('/external-jobs', externalJobsPublicRoutes);
// Company claims: the claimant's side (signed out) and the reviewers' console.
import companyClaimRoutes from './routes/company-claim.routes';
import superAdminCompanyClaimsRoutes from './routes/super-admin-company-claims.routes';
apiV1Router.use('/company-claims', companyClaimRoutes);
apiV1Router.use('/super-admin/company-claims', superAdminCompanyClaimsRoutes);
// Company integrity: duplicate and impersonation checks, reports, team joining,
// and the reviewers' console.
import companyIdentityRoutes from './routes/company-identity.routes';
import superAdminCompanyIntegrityRoutes from './routes/super-admin-company-integrity.routes';
apiV1Router.use('/company-identity', companyIdentityRoutes);
apiV1Router.use('/super-admin/company-integrity', superAdminCompanyIntegrityRoutes);
import whatsappOptinRoutes from './routes/whatsapp-optin.routes';
apiV1Router.use('/whatsapp-optin', whatsappOptinRoutes);
apiV1Router.use('/billing/orders', orderRoutes);
apiV1Router.use('/billing/refund-requests', refundRequestRoutes);
apiV1Router.use('/billing/subscriptions', subscriptionRoutes);
apiV1Router.use('/billing/upgrade', upgradeRoutes);
apiV1Router.use('/billing/coupons', couponPublicRouter);
apiV1Router.use('/billing/quotes', quoteUserRouter);
apiV1Router.use('/super-admin/coupons', couponSuperAdminRouter);
apiV1Router.use('/super-admin/quotes', quoteSuperAdminRouter);
apiV1Router.use('/billing/invoices', invoiceUserRouter);
apiV1Router.use('/super-admin/invoices', invoiceSuperAdminRouter);
apiV1Router.use('/billing', entitlementUserRouter); // mounts /me/entitlements
apiV1Router.use('/super-admin/entitlements', entitlementSuperAdminRouter);
apiV1Router.use('/super-admin/billing', superAdminBillingRoutes);
apiV1Router.use('/super-admin/teams', superAdminTeamsRoutes);
apiV1Router.use('/super-admin/vendors', superAdminVendorsRoutes);
apiV1Router.use('/assisted-hiring', assistedHiringRoutes);
apiV1Router.use('/super-admin/assisted-hiring', superAdminAssistedHiringRoutes);
apiV1Router.use('/super-admin/curated-listings', superAdminCuratedRoutes);
apiV1Router.use('/super-admin/resume-watermark', superAdminResumeWatermarkRoutes);
// Career content and the career-stage features' settings (STAGE-FEATURES.md §9.2)
apiV1Router.use('/super-admin/career-stage', superAdminCareerStageRoutes);
// The community feed in the panel (docs/community-feed/PLAN.md)
apiV1Router.use('/super-admin/community', superAdminCommunityRoutes);
apiV1Router.use('/super-admin/candidate-data', superAdminCandidateDataRoutes);
apiV1Router.use('/super-admin/resume-insights', superAdminResumeInsightsRoutes);
apiV1Router.use('/super-admin/search-insights', superAdminSearchInsightsRoutes);
apiV1Router.use('/super-admin/job-shares', superAdminJobSharesRoutes);
apiV1Router.use('/super-admin/conversions', superAdminConversionsRoutes);
// What AI agents ask of the website's agent features (11 Dec 2026; src/agent-traffic)
apiV1Router.use('/super-admin/ai-agents', superAdminAgentTrafficRoutes);
// The suggestion lists behind every typed field: review, merge, edit (11 Nov 2026)
apiV1Router.use('/super-admin/suggestions', superAdminSuggestionsRoutes);
apiV1Router.use('/super-admin/webhooks', superAdminWebhooksRoutes);
apiV1Router.use('/widgets', widgetRoutes);
// Company follow routes (mix of /companies/:slug/follow,
// /candidate/following/*, /employer/followers — kept in one file
// for cohesion, mounted at the API root).
apiV1Router.use('/', companyFollowRoutes);
apiV1Router.use('/super-admin/follows', superAdminFollowsRoutes);
// Company-review routes — covers /public/.../reviews, /candidate/reviews,
// /employer/reviews, /super-admin/reviews. One file, mixed prefixes.
apiV1Router.use('/', companyReviewRoutes);
apiV1Router.use('/billing/methods', paymentMethodRoutes);
apiV1Router.use('/billing/addresses', billingAddressRoutes);
apiV1Router.use('/billing/mandates', mandateRoutes);
apiV1Router.use('/billing/cv-unlock', cvUnlockRoutes);
// /internal/alertmanager is mounted earlier (above doubleCsrfProtection)

// API versioning headers
apiV1Router.use((_req, res, next) => {
  res.setHeader('API-Version', 'v1');
  res.setHeader('Deprecation', 'false');
  // When v2 is released, set: res.setHeader('Sunset', 'Sat, 01 Jan 2028 00:00:00 GMT');
  next();
});

app.use('/api/v1', apiV1Router);

// Our API catalog (RFC 9727, 8 Dec 2026) lives on the website: this host's
// address for it sends a client there (GET and HEAD)
app.get('/.well-known/api-catalog', apiCatalogRedirect);
// This host's security.txt is the website's, which names this address as one
// of its Canonical URIs (RFC 9116); and its robots.txt (9 Dec 2026)
app.get(['/.well-known/security.txt', '/security.txt'], securityTxtRedirect);
app.get('/robots.txt', robotsTxt);

// Root route — content-negotiated: browsers get a styled landing page,
// JSON clients (curl default, API consumers) keep the existing response.
app.get('/', (req: Request, res: Response) => {
  if (isBrowserRequest(req)) {
    res.type('html').send(renderRootPage());
    return;
  }
  res.json({
    message: 'Welcome to Hire Adda API',
    docs: '/api-docs',
  });
});

// Test Sentry route (dev only)
if (env.NODE_ENV !== 'production') {
  app.get('/debug-sentry', (_req: Request, _res: Response) => {
    throw new Error('Sentry test error!');
  });
}

// API versioning enforcement — reject unsupported versions
app.all('/api/v:version/*path', (req: Request, res: Response) => {
  const version = req.params.version;
  if (version !== '1') {
    res.status(400).json({
      success: false,
      error: {
        message: `API version v${version} is not supported. Use /api/v1/`,
        code: 'UNSUPPORTED_API_VERSION',
      },
    });
    return;
  }
  res
    .status(404)
    .json({ success: false, error: { message: 'API route not found', code: 'ROUTE_NOT_FOUND' } });
});

// 404 handler for undefined API routes
app.all('/api/*path', (_req: Request, res: Response) => {
  res
    .status(404)
    .json({ success: false, error: { message: 'API route not found', code: 'ROUTE_NOT_FOUND' } });
});

// Universal 404 for non-API paths. Browsers get the styled HTML 404 page;
// JSON/probe clients get a consistent JSON envelope matching the /api 404.
app.use((req: Request, res: Response) => {
  if (isBrowserRequest(req)) {
    res.status(404).type('html').send(renderNotFoundPage(req.originalUrl));
    return;
  }
  res.status(404).json({ success: false, error: { message: 'Not found', code: 'NOT_FOUND' } });
});

// Sentry error handler
Sentry.setupExpressErrorHandler(app);

// Global Error Handling Middleware
import { errorHandler } from './middleware/error';
app.use(errorHandler);

export default app;
