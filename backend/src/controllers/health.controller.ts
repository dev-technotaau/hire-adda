import type { Request, Response } from 'express';
import { Role } from '@prisma/client';
import prisma from '../config/prisma';
import { redis } from '../config/redis';
import elasticClient from '../config/elasticsearch';
import { fromCluster } from '../middleware/cluster-only';
import { getConsumerGroupMembers, getConsumerLag } from '../utils/kafka-lag-monitor';
import {
  isBrowserRequest,
  renderHealthPage,
  renderLivenessPage,
  renderReadinessPage,
} from '../utils/pretty-page';

const startedAt = new Date().toISOString();

/**
 * Longest a readiness probe waits for Kafka. It's informational, so it must never cost the probe:
 * with the brokers down kafkajs retries for 8 to 11 seconds (measured, Nov 2026), and Kubernetes
 * gives up on the probe after 5, which would take every backend pod out of service.
 */
const KAFKA_CHECK_LIMIT_MS = 2_000;

/** The reading if it comes in time. A late one still lands in the monitor's cache. */
function withinLimit<T>(reading: Promise<T>, limitMs: number): Promise<T | null> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), limitMs);
  });
  return Promise.race([reading, limit]).finally(() => clearTimeout(timer));
}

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
 * Redis health, as the probes should read it.
 *
 * `REDIS_ENABLED=false` is a supported, documented configuration (.env.example)
 * and config/redis.ts answers it with a mock client whose `status` is the string
 * `'disabled'`. Both probes compared against `'ready'` only, so that supported
 * configuration made /health and /health/ready return 503 forever — an
 * orchestrator would never route traffic to a perfectly functional instance.
 * Disabled-on-purpose is not the same as down.
 */
function redisHealth(): 'up' | 'disabled' | 'down' {
  try {
    // The mock client reports the literal 'disabled', which is outside ioredis's
    // RedisStatus union — hence the widening cast.
    const status = redis.status as string;
    if (status === 'disabled') return 'disabled';
    return status === 'ready' ? 'up' : 'down';
  } catch {
    return 'down';
  }
}

/**
 * Full health check — database, Redis + system metrics
 * GET /health
 */
export const checkHealth = async (req: Request, res: Response) => {
  const checks: Record<string, string> = {
    database: 'down',
    redis: 'down',
    elasticsearch: 'down',
  };

  // Check Database
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    checks.database = 'up';
  } catch {
    // Database is down
  }

  checks.redis = redisHealth();

  // Check Elasticsearch
  try {
    const health = await elasticClient.cluster.health();
    if (health.status !== 'red') {
      checks.elasticsearch = 'up';
    }
  } catch {
    // Elasticsearch is down
  }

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
  let dbReady = false;
  let redisReady = false;

  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    dbReady = true;
  } catch {
    // DB not ready
  }

  const redisState = redisHealth();
  redisReady = redisState !== 'down';

  // Check Kafka consumer lag (non-blocking, informational)
  let kafkaInfo: {
    connected: boolean;
    consuming: boolean;
    lag: Record<string, number> | null;
    totalLag: number;
    healthy: boolean;
  } = {
    connected: false,
    consuming: false,
    lag: null,
    totalLag: -1,
    healthy: false,
  };
  try {
    const lag = await withinLimit(getConsumerLag(), KAFKA_CHECK_LIMIT_MS);
    if (lag) {
      const totalLag = Object.values(lag).reduce((sum, val) => sum + val, 0);
      // Lag alone read as healthy with the consumer off: no group, nothing to be behind on.
      const consuming = getConsumerGroupMembers() > 0;
      kafkaInfo = {
        connected: true,
        consuming,
        lag,
        totalLag,
        healthy: consuming && totalLag < 10000, // Healthy if consuming and lag < 10k messages
      };
    }
  } catch {
    // Kafka lag check is non-critical
  }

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
