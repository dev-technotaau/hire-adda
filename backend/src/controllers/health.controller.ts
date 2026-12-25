import type { Request, Response } from 'express';
import { Role } from '@prisma/client';
import { fromCluster } from '../middleware/cluster-only';
import { databaseUp, kafkaHealth, redisHealth, searchUp } from '../services/system-health';
import {
  isBrowserRequest,
  renderHealthPage,
  renderLivenessPage,
  renderReadinessPage,
} from '../utils/pretty-page';

const startedAt = new Date().toISOString();

/**
 * Uptime, memory, the Node version and per-topic Kafka lag go only to callers
 * inside the cluster and to signed-in admins (the super-admin dashboard reads
 * the Kafka lag through the BFF). Everyone else gets the status and checks.
 */
function showDetails(req: Request): boolean {
  const role = req.user?.role;
  return fromCluster(req.ip) || role === Role.ADMIN || role === Role.SUPER_ADMIN;
}

/**
 * Send either JSON (probe / API client) or the pretty HTML page (browser),
 * preserving the original status code in both paths.
 */
function sendDualFormat(
  req: Request,
  res: Response,
  statusCode: number,
  jsonPayload: unknown,
  htmlRenderer: () => string
): void {
  if (isBrowserRequest(req)) {
    res.status(statusCode).type('html').send(htmlRenderer());
    return;
  }
  res.status(statusCode).json(jsonPayload);
}

/**
 * Full health check — database, Redis + system metrics
 * GET /health
 */
export const checkHealth = async (req: Request, res: Response) => {
  const checks: Record<string, string> = {
    database: (await databaseUp()) ? 'up' : 'down',
    redis: redisHealth(),
    elasticsearch: (await searchUp()) ? 'up' : 'down',
  };

  const allUp = !Object.values(checks).includes('down');
  const mem = process.memoryUsage();

  const payload = {
    status: (allUp ? 'healthy' : 'degraded') as 'healthy' | 'degraded',
    checks,
    ...(showDetails(req)
      ? {
          system: {
            uptime: Math.floor(process.uptime()),
            startedAt,
            memoryUsage: {
              rss: `${Math.round(mem.rss / 1024 / 1024)}MB`,
              heapUsed: `${Math.round(mem.heapUsed / 1024 / 1024)}MB`,
              heapTotal: `${Math.round(mem.heapTotal / 1024 / 1024)}MB`,
            },
            nodeVersion: process.version,
            pid: process.pid,
          },
        }
      : {}),
    timestamp: new Date().toISOString(),
  };

  sendDualFormat(req, res, allUp ? 200 : 503, payload, () => renderHealthPage(payload));
};

/**
 * Liveness probe — is the process alive and responding?
 * GET /health/live
 *
 * This is the one to point a platform health check at: it reflects the process,
 * not its dependencies, so a transient database blip restarts nothing. Use
 * /health/ready for load-balancer routing and /health for a human look.
 */
export const checkLiveness = (req: Request, res: Response) => {
  const payload = { status: 'alive', timestamp: new Date().toISOString() };
  sendDualFormat(req, res, 200, payload, () => renderLivenessPage(payload));
};

/**
 * Readiness probe — can we serve traffic? (DB + Redis must be up)
 * GET /health/ready
 */
export const checkReadiness = async (req: Request, res: Response) => {
  const dbReady = await databaseUp();
  const redisState = redisHealth();
  const redisReady = redisState !== 'down';
  // The events consumer's lag: informational, and never waited for long
  const kafkaInfo = await kafkaHealth();

  const ready = dbReady && redisReady;

  const payload = {
    status: (ready ? 'ready' : 'not_ready') as 'ready' | 'not_ready',
    checks: {
      database: dbReady ? 'up' : 'down',
      redis: redisState,
      kafka: showDetails(req)
        ? kafkaInfo
        : {
            connected: kafkaInfo.connected,
            consuming: kafkaInfo.consuming,
            healthy: kafkaInfo.healthy,
          },
    },
    timestamp: new Date().toISOString(),
  };

  sendDualFormat(req, res, ready ? 200 : 503, payload, () => renderReadinessPage(payload));
};
