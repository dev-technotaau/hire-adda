/**
 * The systems the site runs on, checked: for the health probes
 * (controllers/health.controller.ts), the staff dashboard and the System page.
 */
import prisma from '../config/prisma';
import { redis } from '../config/redis';
import elasticClient from '../config/elasticsearch';
import { getConsumerGroupMembers, getConsumerLag } from '../utils/kafka-lag-monitor';

export async function databaseUp(): Promise<boolean> {
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

/** Search answers, and no part of it is lost */
export async function searchUp(): Promise<boolean> {
  try {
    const health = await elasticClient.cluster.health();
    return health.status !== 'red';
  } catch {
    return false;
  }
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
export function redisHealth(): 'up' | 'disabled' | 'down' {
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
 * Longest a readiness probe waits for Kafka. It's informational, so it must never cost the probe:
 * with the brokers down kafkajs retries for 8 to 11 seconds (measured, Nov 2026), and Kubernetes
 * gives up on the probe after 5, which would take every backend pod out of service.
 */
const KAFKA_CHECK_LIMIT_MS = 2_000;

/** The reading if it comes in time. A late one still lands in the monitor's cache. */
export function withinLimit<T>(reading: Promise<T>, limitMs: number): Promise<T | null> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), limitMs);
  });
  return Promise.race([reading, limit]).finally(() => clearTimeout(timer));
}

export interface KafkaHealth {
  connected: boolean;
  consuming: boolean;
  lag: Record<string, number> | null;
  totalLag: number;
  healthy: boolean;
}

/** How far behind the events consumer is, if the brokers answer in time */
export async function kafkaHealth(): Promise<KafkaHealth> {
  try {
    const lag = await withinLimit(getConsumerLag(), KAFKA_CHECK_LIMIT_MS);
    if (lag) {
      const totalLag = Object.values(lag).reduce((sum, val) => sum + val, 0);
      // Lag alone read as healthy with the consumer off: no group, nothing to be behind on.
      const consuming = getConsumerGroupMembers() > 0;
      return {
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
  return { connected: false, consuming: false, lag: null, totalLag: -1, healthy: false };
}
