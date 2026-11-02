import type { Request, Response, NextFunction } from 'express';
import {
  activeConnections,
  httpRequestDuration,
  httpRequestsTotal,
} from '../routes/metrics.routes';

// Kubelet probes and Prometheus's own scrapes would drown out real traffic, and an
// email's images wait on the sender's server, which says nothing about this API's speed.
const UNMEASURED =
  /^\/(?:health|metrics)(?:\/|$)|^\/api\/v1\/super-admin\/email\/(?:mailbox\/)?image\/?$/i;

/**
 * The route a request matched, as its pattern with the mount path
 * (/api/v1/jobs/:id), so ids don't each add a series.
 *
 * req.baseUrl can't supply the mount path: Express resets it while an error
 * unwinds to the app's error handler, which sends most 4xx/5xx responses. No
 * mount path here has params, so it is the URL minus the segments the route's
 * own pattern matched (lowercased, as routing ignores case).
 *
 * Requests no route answered (unknown paths, the WAF, rate limits) get their
 * mount path or "unmatched", never the URL a scanner sent.
 */
function routeLabel(req: Request): string {
  const pattern: unknown = req.route?.path;
  if (typeof pattern !== 'string') return req.baseUrl.toLowerCase() || 'unmatched';
  // Wildcard routes (the /api 404s) are only registered on the app itself.
  if (pattern.includes('*')) return req.baseUrl.toLowerCase() + pattern;
  const own = pattern.split('/').filter(Boolean);
  const url = req.originalUrl.split('?', 1)[0].split('/').filter(Boolean);
  const mount = url.slice(0, Math.max(0, url.length - own.length)).map((s) => s.toLowerCase());
  return `/${[...mount, ...own].join('/')}`;
}

/**
 * Prometheus request count, latency and in-flight gauge. Registered first in
 * app.ts, so responses from the WAF, the rate limiters and the webhooks, which
 * never reach later middleware, are measured too.
 */
export const httpMetrics = () => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (UNMEASURED.test(req.path)) {
      next();
      return;
    }
    activeConnections.inc();
    const end = httpRequestDuration.startTimer();
    // 'close' also fires when the client hangs up before the response ends
    // ('finish' doesn't, which leaked the in-flight gauge). Those requests are
    // recorded as 499, nginx's status for it.
    res.once('close', () => {
      activeConnections.dec();
      const labels = {
        method: req.method,
        route: routeLabel(req),
        status: res.writableFinished ? String(res.statusCode) : '499',
      };
      end(labels);
      httpRequestsTotal.inc(labels);
    });
    next();
  };
};

export default httpMetrics;
