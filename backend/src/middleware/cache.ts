import type { Request, Response, NextFunction } from 'express';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { tagVersions } from '../services/cache-tags';

interface CacheOptions {
  /** TTL in seconds (default: 300 = 5 minutes) */
  ttl?: number;
  /** Custom key generator (default: req.originalUrl) */
  keyGenerator?: (req: Request) => string;
  /** Only cache for authenticated users (includes user ID in key) */
  perUser?: boolean;
  /** Query param that bypasses cache when present (e.g. 'fresh') */
  bypassParam?: string;
  /**
   * Cache tags the response depends on (services/cache-tags.ts). Their
   * versions go into the key, so bumping a tag — the search sync does it for
   * every job or company it applies — makes the entry stale at once instead
   * of after `ttl`.
   */
  tags?: (req: Request) => string[];
}

/**
 * Redis-based response caching middleware for GET endpoints.
 * Caches JSON responses and serves them on subsequent requests.
 */
export const cache = (options: CacheOptions = {}) => {
  const { ttl = 300, keyGenerator, perUser = false, bypassParam, tags } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    // Only cache GET requests
    if (req.method !== 'GET') {
      next();
      return;
    }

    // Skip cache if redis is not available
    if (redis.status !== 'ready') {
      next();
      return;
    }

    // Skip cache if bypass query param is present (e.g. ?fresh=true)
    if (bypassParam && req.query[bypassParam] === 'true') {
      next();
      return;
    }

    const baseKey = keyGenerator ? keyGenerator(req) : req.originalUrl;
    const userId = perUser && (req as any).user?.id ? `:u:${(req as any).user.id}` : '';
    let versions = '';
    if (tags) {
      const current = await tagVersions(tags(req));
      // Versions unknown (Redis trouble): an unversioned entry could be stale.
      if (current === null) {
        next();
        return;
      }
      versions = `:${current}`;
    }
    const cacheKey = `cache:${baseKey}${userId}${versions}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        res.setHeader('X-Cache', 'HIT');
        res.setHeader('X-Cache-TTL', String(ttl));
        res.status(200).json(parsed);
        return;
      }
    } catch (error) {
      logger.warn(`Cache read error for ${cacheKey}:`, (error as Error).message);
    }

    // Intercept res.json to cache the response
    const originalJson = res.json.bind(res);
    res.json = (body: any) => {
      // Only cache successful responses
      if (res.statusCode >= 200 && res.statusCode < 300) {
        redis
          .set(cacheKey, JSON.stringify(body), 'EX', ttl)
          .catch((err: Error) => logger.warn(`Cache write error for ${cacheKey}:`, err.message));
      }
      res.setHeader('X-Cache', 'MISS');
      return originalJson(body);
    };

    next();
  };
};

export default cache;
