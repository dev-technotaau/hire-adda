import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { countSystemRun } from './system-activity';
import { headerText } from '../utils/header-text';

/**
 * Who and where an audit entry comes from (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every request runs inside an audit context (the middleware below, right
 * after the request id), and so do background jobs, webhooks and event
 * consumers (`runAs`). An entry written anywhere inside one, by the
 * `audit()` middleware or by a service several calls down, takes its actor,
 * role, session, request id, IP, user agent, location and source from here,
 * so no caller has to pass them along.
 *
 * The user is read when the entry is written, not when the request starts:
 * authentication runs later, inside each router.
 */

/** Who acted: a person, the platform itself, a provider's webhook, a partner's API key, or no one signed in. */
export type ActorType = 'USER' | 'SYSTEM' | 'WEBHOOK' | 'API' | 'ANONYMOUS';

interface AuditScope {
  req?: Request;
  requestId?: string;
  /** Set for jobs, webhooks, consumers and the partner API; a request's user otherwise */
  actorType?: ActorType;
  /** web, admin, api, webhook:<name>, job:<name>, consumer:<name> or system */
  source?: string;
}

const storage = new AsyncLocalStorage<AuditScope>();

/** The facts an entry takes from where it was written. */
export interface AuditFacts {
  actorId: string | null;
  actorType: ActorType;
  actorRole: string | null;
  requestId: string | null;
  sessionId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  country: string | null;
  city: string | null;
  source: string;
}

/**
 * The providers that call in. `/api/v1/webhooks` also holds the routes where
 * employers manage their own outgoing webhooks, and email's open, click and
 * unsubscribe links (`/webhooks/email`): those are people's actions.
 */
const PROVIDER_WEBHOOK =
  /^\/api\/v1\/(?:webhooks\/(whatsapp|razorpay|sms)|internal\/(alertmanager))(?:\/|$)/;

/** Where a request came in: the admin consoles, a provider's webhook, the partner API, or the site. */
function scopeOf(req: Request): Pick<AuditScope, 'actorType' | 'source'> {
  const path = req.originalUrl.split('?')[0];
  const webhook = PROVIDER_WEBHOOK.exec(path);
  if (webhook) return { actorType: 'WEBHOOK', source: `webhook:${webhook[1] ?? webhook[2]}` };
  // Callers with a key, not a session: the partner API, and the WhatsApp
  // conversion postbacks a website or CRM sends (routes/super-admin-whatsapp.routes.ts)
  if (path.startsWith('/api/v1/partner') || path.startsWith('/api/v1/whatsapp/ingest')) {
    return { actorType: 'API', source: 'api' };
  }
  if (/^\/api\/v1\/(super-admin|admin)(\/|$)/.test(path)) return { source: 'admin' };
  return { source: 'web' };
}

/** Run every request inside its audit context. Mount right after `requestId()`. */
export function auditContext() {
  return (req: Request, res: Response, next: NextFunction) => {
    const scope = scopeOf(req);
    // A provider's call is counted for the hourly summary (audit/system-activity.ts)
    if (scope.actorType === 'WEBHOOK' && scope.source) {
      const name = scope.source.slice('webhook:'.length);
      res.once('finish', () => countSystemRun('webhook', name, res.statusCode < 400));
    }
    storage.run({ req, requestId: req.id, ...scope }, next);
  };
}

/**
 * Run `fn` as the platform, a webhook or a consumer: entries written inside
 * it are that actor's (`job:<name>`, `webhook:<name>`, `consumer:<name>`).
 */
export function runAs<T>(
  actorType: Exclude<ActorType, 'USER' | 'ANONYMOUS'>,
  source: string,
  fn: () => T
): T {
  return storage.run({ actorType, source }, fn);
}

/** Run a background job's work as the system. */
export function runAsJob<T>(name: string, fn: () => T): T {
  return runAs('SYSTEM', `job:${name}`, fn);
}

/** The request being served, when there is one. */
export function currentRequest(): Request | undefined {
  return storage.getStore()?.req;
}

/**
 * What is running now, for naming the searches it sends (config/elasticsearch.ts): a request's
 * method and the route it matched ("GET /api/v1/jobs/search": the pattern, never the address, so
 * no ids or words typed), else a job's, consumer's or webhook's source ("job:job-alerts"), else
 * "system".
 */
export function currentCaller(): string {
  const scope = storage.getStore();
  const req = scope?.req;
  if (!req) return scope?.source ?? 'system';
  const path: unknown = req.route?.path;
  // Before a route has matched (a middleware), only the router it's in
  const pattern = typeof path === 'string' ? path : path ? String(path) : '/*';
  return `${req.method} ${req.baseUrl}${pattern === '/' && req.baseUrl ? '' : pattern}`;
}

const header = (req: Request | undefined, name: string): string | null => {
  const value = req?.get(name);
  return value && value.trim() ? value.trim() : null;
};

/**
 * Cloudflare's city header: UTF-8 that Node read as Latin-1 ("Jhānsi" came as
 * "JhÄnsi", utils/header-text), and it can arrive URL-encoded.
 */
function cityOf(req: Request | undefined): string | null {
  const raw = header(req, 'cf-ipcity');
  if (!raw) return null;
  const text = headerText(raw);
  try {
    return decodeURIComponent(text).slice(0, 100) || null;
  } catch {
    return text.slice(0, 100) || null;
  }
}

/** The facts for an entry written now. */
export function currentAuditFacts(): AuditFacts {
  const scope = storage.getStore();
  const req = scope?.req;
  const user = req?.user;
  const ip = req ? req.ip || req.socket?.remoteAddress || null : null;
  // 'XX' is Cloudflare's "unknown"; 'T1' (Tor) is kept: it is worth knowing
  const country = header(req, 'cf-ipcountry');
  return {
    actorId: user?.id ?? null,
    actorType: scope?.actorType ?? (user ? 'USER' : req ? 'ANONYMOUS' : 'SYSTEM'),
    actorRole: user?.role ?? null,
    requestId: scope?.requestId ?? req?.id ?? null,
    sessionId: user?.sessionId ?? null,
    ipAddress: Array.isArray(ip) ? ip[0] : ip,
    userAgent: header(req, 'user-agent')?.slice(0, 1000) ?? null,
    country: country && country !== 'XX' ? country.toUpperCase().slice(0, 2) : null,
    city: cityOf(req),
    source: scope?.source ?? 'system',
  };
}
